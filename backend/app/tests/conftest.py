import os
import sys
from pathlib import Path
import tempfile

# Isolate test DB & local storage before importing app modules
_TEST_DIR = Path(tempfile.mkdtemp(prefix="firstpass_test_"))
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{(_TEST_DIR / 'test.db').as_posix()}"
os.environ["LOCAL_STORAGE_DIR"] = (_TEST_DIR / "storage").as_posix()
os.environ["LOCAL_DEV_MODE"] = "true"
os.environ["APP_ENV"] = "test"
os.environ["MCP_API_KEY_PEPPER"] = "test-pepper-123456"
os.environ["LOCAL_JWT_SECRET"] = "test-jwt-secret-123456"

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from app.database import Base, engine
from app.main import app


@pytest_asyncio.fixture(scope="session", autouse=True)
async def setup_test_database():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
    await engine.dispose()


@pytest_asyncio.fixture
async def client() -> AsyncClient:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://127.0.0.1:8000") as ac:
        yield ac
