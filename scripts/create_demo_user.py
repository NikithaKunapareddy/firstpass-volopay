"""Provision the FirstPass demo user and workspace (supports both local dev and Supabase Auth)."""
import asyncio
import sys
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

import httpx
from sqlalchemy import select

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.models.workspace import LocalUser, Workspace, WorkspaceMember
from app.security.auth import hash_password


async def provision_demo_user() -> tuple[uuid.UUID, uuid.UUID]:
    settings = get_settings()
    email = settings.DEMO_USER_EMAIL.strip().lower()
    password = settings.DEMO_USER_PASSWORD
    ws_name = settings.DEMO_WORKSPACE_NAME

    async with AsyncSessionLocal() as db:
        ws = (
            await db.execute(select(Workspace).where(Workspace.name == ws_name).limit(1))
        ).scalar_one_or_none()
        if ws is None:
            ws = Workspace(
                name=ws_name,
                legal_name="Northstar Components Pvt. Ltd.",
                gstin="29AABCN1234F1Z5",
                country="India",
                default_currency="INR",
            )
            db.add(ws)
            await db.flush()

        user_id: uuid.UUID | None = None

        if settings.is_supabase_configured:
            admin_url = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1/admin/users"
            headers = {
                "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
                "Authorization": f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}",
                "Content-Type": "application/json",
            }
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    admin_url,
                    headers=headers,
                    json={
                        "email": email,
                        "password": password,
                        "email_confirm": True,
                        "user_metadata": {"full_name": "Ananya Sharma (Demo)"},
                    },
                )
                if resp.status_code in (200, 201):
                    user_id = uuid.UUID(resp.json()["id"])
                else:
                    # Look up existing user via admin list endpoint
                    list_resp = await client.get(admin_url, headers=headers)
                    if list_resp.status_code == 200:
                        for u in list_resp.json().get("users", []):
                            if (u.get("email") or "").lower() == email:
                                user_id = uuid.UUID(u["id"])
                                break
                    if user_id is None:
                        raise RuntimeError(f"Failed to provision Supabase demo user: {resp.text}")

        if settings.LOCAL_DEV_MODE:
            local_user = (
                await db.execute(select(LocalUser).where(LocalUser.email == email))
            ).scalar_one_or_none()
            if local_user is None:
                local_user = LocalUser(
                    id=user_id or uuid.uuid4(),
                    email=email,
                    full_name="Ananya Sharma (Demo)",
                    password_hash=hash_password(password),
                )
                db.add(local_user)
                await db.flush()
            else:
                local_user.password_hash = hash_password(password)
            if user_id is None:
                user_id = local_user.id

        assert user_id is not None
        member = (
            await db.execute(
                select(WorkspaceMember).where(
                    WorkspaceMember.workspace_id == ws.id,
                    WorkspaceMember.user_id == user_id,
                )
            )
        ).scalar_one_or_none()
        if member is None:
            db.add(
                WorkspaceMember(
                    workspace_id=ws.id,
                    user_id=user_id,
                    email=email,
                    full_name="Ananya Sharma (Demo)",
                    role="OWNER",
                )
            )

        await db.commit()
        print(f"Provisioned demo workspace '{ws.name}' ({ws.id}) and user '{email}' ({user_id}).")
        return ws.id, user_id


if __name__ == "__main__":
    asyncio.run(provision_demo_user())
