import uuid
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.models.workspace import Workspace, WorkspaceMember
from app.security.auth import (
    AuthContext,
    decode_local_access_token,
    verify_supabase_token,
)

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    x_workspace_id: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> AuthContext:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )
    token = credentials.credentials
    settings = get_settings()

    # Try local JWT first when local dev mode is enabled
    user_id: uuid.UUID | None = None
    email: str | None = None
    auth_method = "supabase"
    token_workspace_id: uuid.UUID | None = None

    if settings.LOCAL_DEV_MODE:
        try:
            payload = decode_local_access_token(token)
            user_id = uuid.UUID(payload["sub"])
            email = payload.get("email")
            if payload.get("workspace_id"):
                token_workspace_id = uuid.UUID(payload["workspace_id"])
            auth_method = "local_jwt"
        except HTTPException:
            if not settings.is_supabase_configured:
                raise

    if user_id is None:
        supa_user = await verify_supabase_token(token)
        raw_id = supa_user.get("id")
        if not raw_id:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid user token.")
        user_id = uuid.UUID(str(raw_id))
        email = supa_user.get("email")
        auth_method = "supabase"

    # Resolve workspace membership from DB (authoritative role & workspace check)
    stmt = select(WorkspaceMember).where(WorkspaceMember.user_id == user_id)
    if x_workspace_id:
        try:
            requested_ws = uuid.UUID(x_workspace_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid X-Workspace-Id header") from exc
        stmt = stmt.where(WorkspaceMember.workspace_id == requested_ws)
    elif token_workspace_id:
        stmt = stmt.where(WorkspaceMember.workspace_id == token_workspace_id)

    member = (await db.execute(stmt.limit(1))).scalar_one_or_none()
    if member is None:
        # Check if user belongs to any workspace at all when no header matched
        if x_workspace_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to the requested workspace.",
            )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User is not a member of any FirstPass workspace.",
        )

    ws = (await db.execute(select(Workspace).where(Workspace.id == member.workspace_id))).scalar_one()
    return AuthContext(
        workspace_id=ws.id,
        user_id=user_id,
        role=member.role,
        email=email or member.email,
        actor_label=member.full_name or email or "Workspace User",
        auth_method=auth_method,
        scopes={"read", "write"},
    )
