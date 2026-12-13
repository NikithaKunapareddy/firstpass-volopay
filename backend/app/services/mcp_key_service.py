import uuid
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import McpApiKey
from app.security.auth import AuthContext, generate_mcp_api_key, hash_mcp_api_key
from app.services.activity_service import record_activity


async def list_mcp_keys(db: AsyncSession, workspace_id: uuid.UUID) -> list[McpApiKey]:
    stmt = (
        select(McpApiKey)
        .where(McpApiKey.workspace_id == workspace_id)
        .order_by(desc(McpApiKey.created_at))
    )
    return list((await db.execute(stmt)).scalars().all())


async def create_mcp_key(
    db: AsyncSession,
    auth: AuthContext,
    *,
    name: str,
    scopes: list[str],
    expires_in_days: int | None = None,
) -> tuple[McpApiKey, str]:
    auth.require_admin_role()
    clean_scopes = sorted({s.strip().lower() for s in scopes if s.strip().lower() in {"read", "write"}})
    if not clean_scopes:
        clean_scopes = ["read", "write"]

    raw_key, key_prefix, key_hash = generate_mcp_api_key()
    expires_at = (
        datetime.now(timezone.utc) + timedelta(days=expires_in_days)
        if expires_in_days
        else None
    )

    record = McpApiKey(
        workspace_id=auth.workspace_id,
        name=name.strip(),
        key_prefix=key_prefix,
        key_hash=key_hash,
        scopes=",".join(clean_scopes),
        expires_at=expires_at,
        created_by=auth.user_id,
    )
    db.add(record)
    await db.flush()

    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="MCP_KEY",
        entity_id=record.id,
        action="MCP_KEY_CREATED",
        description=f"Generated MCP API key '{record.name}' ({record.key_prefix}...).",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
    )
    await db.commit()
    await db.refresh(record)
    return record, raw_key


async def revoke_mcp_key(
    db: AsyncSession,
    auth: AuthContext,
    key_id: uuid.UUID,
) -> McpApiKey:
    auth.require_admin_role()
    stmt = select(McpApiKey).where(
        McpApiKey.workspace_id == auth.workspace_id,
        McpApiKey.id == key_id,
    )
    record = (await db.execute(stmt)).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="MCP API key not found")

    if record.revoked_at is None:
        record.revoked_at = datetime.now(timezone.utc)
        await record_activity(
            db,
            workspace_id=auth.workspace_id,
            entity_type="MCP_KEY",
            entity_id=record.id,
            action="MCP_KEY_REVOKED",
            description=f"Revoked MCP API key '{record.name}'.",
            actor_user_id=auth.user_id,
            actor_label=auth.actor_label,
        )
        await db.commit()
        await db.refresh(record)
    return record


async def authenticate_mcp_key(
    db: AsyncSession,
    raw_key: str,
) -> AuthContext | None:
    if not raw_key or not raw_key.strip():
        return None
    key_hash = hash_mcp_api_key(raw_key.strip())
    stmt = select(McpApiKey).where(McpApiKey.key_hash == key_hash)
    record = (await db.execute(stmt)).scalar_one_or_none()
    if record is None:
        return None
    if record.revoked_at is not None:
        return None
    now = datetime.now(timezone.utc)
    if record.expires_at is not None:
        exp = record.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < now:
            return None

    record.last_used_at = now
    await db.commit()

    scopes = {s.strip().lower() for s in record.scopes.split(",") if s.strip()}
    # MCP keys carry FINANCE_OPERATOR role by default for structured operations;
    # critical waivers require human REVIEWER/ADMIN/OWNER unless explicitly granted.
    return AuthContext(
        workspace_id=record.workspace_id,
        user_id=record.created_by,
        role="FINANCE_OPERATOR",
        actor_label=f"Claude MCP ({record.name})",
        auth_method="mcp_key",
        scopes=scopes,
    )
