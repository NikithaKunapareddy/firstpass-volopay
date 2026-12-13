from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.database import get_db
from app.dependencies import get_current_auth
from app.models.workspace import LocalUser, Workspace, WorkspaceMember
from app.schemas.auth import (
    LoginRequest,
    LoginResponse,
    RegisterRequest,
    UserProfileResponse,
    WorkspaceMemberResponse,
    WorkspaceResponse,
    WorkspaceUpdateRequest,
)
from app.security.auth import AuthContext, create_local_access_token, hash_password, verify_password
from app.services.activity_service import record_activity

router = APIRouter(tags=["auth", "workspace"])


@router.post("/api/v1/auth/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    email = payload.email.strip().lower()

    if settings.LOCAL_DEV_MODE:
        user = (
            await db.execute(select(LocalUser).where(LocalUser.email == email))
        ).scalar_one_or_none()
        if user and verify_password(payload.password, user.password_hash):
            member = (
                await db.execute(
                    select(WorkspaceMember).where(WorkspaceMember.user_id == user.id).limit(1)
                )
            ).scalar_one_or_none()
            if member is None:
                raise HTTPException(status_code=403, detail="User is not assigned to a workspace.")
            ws = (
                await db.execute(select(Workspace).where(Workspace.id == member.workspace_id))
            ).scalar_one()
            token = create_local_access_token(
                user_id=user.id,
                email=user.email,
                workspace_id=ws.id,
                role=member.role,
            )
            return LoginResponse(
                access_token=token,
                user=UserProfileResponse(
                    user_id=user.id,
                    email=user.email,
                    full_name=user.full_name,
                    workspace_id=ws.id,
                    workspace_name=ws.name,
                    role=member.role,
                    auth_mode="local",
                ),
            )

    if settings.is_supabase_configured and settings.supabase_public_key:
        import httpx

        url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/token?grant_type=password"
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                url,
                headers={"apikey": settings.supabase_public_key, "Content-Type": "application/json"},
                json={"email": email, "password": payload.password},
            )
        if resp.status_code == 200:
            data = resp.json()
            supa_user = data["user"]
            import uuid

            uid = uuid.UUID(supa_user["id"])
            member = (
                await db.execute(select(WorkspaceMember).where(WorkspaceMember.user_id == uid).limit(1))
            ).scalar_one_or_none()
            if member is None:
                raise HTTPException(status_code=403, detail="User is not assigned to a workspace.")
            ws = (
                await db.execute(select(Workspace).where(Workspace.id == member.workspace_id))
            ).scalar_one()
            return LoginResponse(
                access_token=data["access_token"],
                user=UserProfileResponse(
                    user_id=uid,
                    email=supa_user.get("email", email),
                    full_name=member.full_name or email,
                    workspace_id=ws.id,
                    workspace_name=ws.name,
                    role=member.role,
                    auth_mode="supabase",
                ),
            )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid email or password.",
    )


@router.post("/api/v1/auth/register", response_model=LoginResponse, status_code=201)
async def register(payload: RegisterRequest, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    email = payload.email.strip().lower()

    if settings.LOCAL_DEV_MODE:
        existing = (
            await db.execute(select(LocalUser).where(LocalUser.email == email))
        ).scalar_one_or_none()
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account with this email already exists. Please sign in.",
            )
        ws = Workspace(
            name=payload.workspace_name.strip(),
            country="India",
            default_currency="INR",
        )
        db.add(ws)
        await db.flush()

        user = LocalUser(
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
        )
        db.add(user)
        await db.flush()

        db.add(
            WorkspaceMember(
                workspace_id=ws.id,
                user_id=user.id,
                email=email,
                full_name=user.full_name,
                role="OWNER",
            )
        )
        await db.commit()

        token = create_local_access_token(
            user_id=user.id,
            email=email,
            workspace_id=ws.id,
            role="OWNER",
        )
        return LoginResponse(
            access_token=token,
            user=UserProfileResponse(
                user_id=user.id,
                email=email,
                full_name=user.full_name,
                workspace_id=ws.id,
                workspace_name=ws.name,
                role="OWNER",
                auth_mode="local",
            ),
        )

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Self-registration is disabled in this environment; use Supabase Auth.",
    )


@router.get("/api/v1/auth/me", response_model=UserProfileResponse)
async def get_me(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    ws = (await db.execute(select(Workspace).where(Workspace.id == auth.workspace_id))).scalar_one()
    return UserProfileResponse(
        user_id=auth.user_id,  # type: ignore[arg-type]
        email=auth.email or "",
        full_name=auth.actor_label,
        workspace_id=ws.id,
        workspace_name=ws.name,
        role=auth.role,
        auth_mode=auth.auth_method,
    )


@router.get("/api/v1/workspaces", response_model=list[WorkspaceResponse])
async def list_user_workspaces(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return list((await db.scalars(
        select(Workspace)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == auth.user_id)
        .order_by(Workspace.name, Workspace.id)
    )).all())


@router.get("/api/v1/workspace", response_model=WorkspaceResponse)
async def get_workspace(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return (await db.execute(select(Workspace).where(Workspace.id == auth.workspace_id))).scalar_one()


@router.patch("/api/v1/workspace", response_model=WorkspaceResponse)
async def update_workspace(
    payload: WorkspaceUpdateRequest,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    auth.require_admin_role()
    ws = (await db.execute(select(Workspace).where(Workspace.id == auth.workspace_id))).scalar_one()
    updates = payload.model_dump(exclude_unset=True)
    for field, val in updates.items():
        if field == "name":
            cleaned = (val or "").strip()
            if not cleaned:
                raise HTTPException(status_code=422, detail="Workspace name cannot be empty.")
            ws.name = cleaned
        elif field == "country":
            cleaned = (val or "").strip()
            if not cleaned:
                raise HTTPException(status_code=422, detail="Country cannot be empty.")
            ws.country = cleaned
        elif field == "default_currency":
            cleaned = (val or "").strip().upper()
            if len(cleaned) != 3 or not cleaned.isalpha():
                raise HTTPException(status_code=422, detail="Default currency must be a 3-letter code.")
            ws.default_currency = cleaned
        elif field == "gstin":
            ws.gstin = val.strip().upper() or None if isinstance(val, str) else None
        elif field == "legal_name":
            ws.legal_name = val.strip() or None if isinstance(val, str) else None
        else:
            setattr(ws, field, val)
    await record_activity(
        db,
        workspace_id=auth.workspace_id,
        entity_type="WORKSPACE",
        entity_id=ws.id,
        action="WORKSPACE_UPDATED",
        description=f"Updated workspace settings for '{ws.name}'.",
        actor_user_id=auth.user_id,
        actor_label=auth.actor_label,
        metadata={"updated_fields": sorted(updates.keys())},
    )
    await db.commit()
    await db.refresh(ws)
    return ws


@router.get("/api/v1/workspace/members", response_model=list[WorkspaceMemberResponse])
async def list_workspace_members(
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(WorkspaceMember).where(WorkspaceMember.workspace_id == auth.workspace_id)
    return list((await db.execute(stmt)).scalars().all())
