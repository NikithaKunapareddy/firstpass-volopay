import hashlib
import hmac
import time
import urllib.parse
from pathlib import Path
from typing import Protocol

import httpx
from fastapi import HTTPException, status

from app.config import get_settings


class StorageBackend(Protocol):
    async def upload_bytes(self, storage_path: str, data: bytes, content_type: str) -> None: ...
    async def delete_object(self, storage_path: str) -> None: ...
    async def create_signed_url(self, storage_path: str, expires_in: int = 300) -> str: ...
    async def read_bytes(self, storage_path: str) -> bytes: ...


class LocalStorageBackend:
    def __init__(self, base_dir: str, backend_url: str, signing_secret: str) -> None:
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)
        self.backend_url = backend_url.rstrip("/")
        self.signing_secret = signing_secret

    def _safe_path(self, storage_path: str) -> Path:
        clean = storage_path.lstrip("/").replace("\\", "/")
        target = (self.base_dir / clean).resolve()
        if not target.is_relative_to(self.base_dir):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage path")
        return target

    async def upload_bytes(self, storage_path: str, data: bytes, content_type: str) -> None:
        target = self._safe_path(storage_path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)

    async def delete_object(self, storage_path: str) -> None:
        target = self._safe_path(storage_path)
        if target.exists():
            target.unlink()

    async def read_bytes(self, storage_path: str) -> bytes:
        target = self._safe_path(storage_path)
        if not target.exists():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found")
        return target.read_bytes()

    def sign_download_token(self, storage_path: str, expires_at: int) -> str:
        msg = f"{storage_path}:{expires_at}".encode("utf-8")
        return hmac.new(self.signing_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()

    def verify_download_token(self, storage_path: str, expires_at: int, sig: str) -> bool:
        if int(time.time()) > expires_at:
            return False
        expected = self.sign_download_token(storage_path, expires_at)
        return hmac.compare_digest(expected, sig)

    async def create_signed_url(self, storage_path: str, expires_in: int = 300) -> str:
        expires_at = int(time.time()) + expires_in
        sig = self.sign_download_token(storage_path, expires_at)
        qs = urllib.parse.urlencode({"path": storage_path, "expires": expires_at, "sig": sig})
        return f"{self.backend_url}/api/v1/documents/local-download?{qs}"


class SupabaseStorageBackend:
    def __init__(self, supabase_url: str, service_role_key: str, bucket: str) -> None:
        self.supabase_url = supabase_url.rstrip("/")
        self.service_role_key = service_role_key
        self.bucket = bucket

    def _headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "apikey": self.service_role_key,
            "Authorization": f"Bearer {self.service_role_key}",
        }
        if extra:
            headers.update(extra)
        return headers

    async def upload_bytes(self, storage_path: str, data: bytes, content_type: str) -> None:
        clean = storage_path.lstrip("/")
        url = f"{self.supabase_url}/storage/v1/object/{self.bucket}/{clean}"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                url,
                headers=self._headers({"Content-Type": content_type, "x-upsert": "true"}),
                content=data,
            )
        if resp.status_code not in (200, 201):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Supabase Storage upload failed ({resp.status_code})",
            )

    async def delete_object(self, storage_path: str) -> None:
        clean = storage_path.lstrip("/")
        url = f"{self.supabase_url}/storage/v1/object/{self.bucket}"
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.request(
                "DELETE",
                url,
                headers=self._headers({"Content-Type": "application/json"}),
                json={"prefixes": [clean]},
            )
        if resp.status_code not in (200, 204, 404):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Supabase Storage delete failed ({resp.status_code})",
            )

    async def read_bytes(self, storage_path: str) -> bytes:
        clean = storage_path.lstrip("/")
        url = f"{self.supabase_url}/storage/v1/object/authenticated/{self.bucket}/{clean}"
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(url, headers=self._headers())
        if resp.status_code != 200:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stored file not found")
        return resp.content

    async def create_signed_url(self, storage_path: str, expires_in: int = 300) -> str:
        clean = storage_path.lstrip("/")
        url = f"{self.supabase_url}/storage/v1/object/sign/{self.bucket}/{clean}"
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                url,
                headers=self._headers({"Content-Type": "application/json"}),
                json={"expiresIn": expires_in},
            )
        if resp.status_code != 200:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to generate signed download URL",
            )
        data = resp.json()
        signed_path = data.get("signedURL") or data.get("signedUrl") or ""
        if signed_path.startswith("http"):
            return signed_path
        if signed_path.startswith("/storage/v1"):
            return f"{self.supabase_url}{signed_path}"
        return f"{self.supabase_url}/storage/v1{signed_path}"


def get_storage_backend() -> StorageBackend:
    settings = get_settings()
    if settings.is_supabase_configured:
        return SupabaseStorageBackend(
            supabase_url=settings.SUPABASE_URL,
            service_role_key=settings.supabase_admin_key,
            bucket=settings.STORAGE_BUCKET,
        )
    return LocalStorageBackend(
        base_dir=settings.LOCAL_STORAGE_DIR,
        backend_url=settings.BACKEND_URL,
        signing_secret=settings.LOCAL_JWT_SECRET,
    )
