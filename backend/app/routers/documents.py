import mimetypes
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies import get_current_auth
from app.schemas.invoice import DocumentResponse
from app.security.auth import AuthContext
from app.services import document_service
from app.storage.service import LocalStorageBackend, get_storage_backend

router = APIRouter(tags=["documents"])


@router.get("/api/v1/documents", response_model=list[DocumentResponse])
async def list_all_documents(
    invoice_id: uuid.UUID | None = None,
    buyer_id: uuid.UUID | None = None,
    document_type: str | None = None,
    search: str | None = None,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.list_workspace_documents(
        db,
        auth.workspace_id,
        invoice_id=invoice_id,
        buyer_id=buyer_id,
        document_type=document_type,
        search=search,
    )


@router.post("/api/v1/invoices/{invoice_id}/documents", response_model=DocumentResponse, status_code=201)
async def upload_document(
    invoice_id: uuid.UUID,
    document_type: str = Form(...),
    file: UploadFile = File(...),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.upload_invoice_document(
        db, auth, invoice_id, document_type=document_type, upload=file
    )


@router.get("/api/v1/invoices/{invoice_id}/documents", response_model=list[DocumentResponse])
async def list_invoice_documents(
    invoice_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.list_workspace_documents(
        db, auth.workspace_id, invoice_id=invoice_id
    )


@router.delete("/api/v1/documents/{document_id}")
async def delete_document(
    document_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.delete_invoice_document(db, auth, document_id)


@router.get("/api/v1/documents/{document_id}/download-url")
async def get_document_download_url(
    document_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.get_document_download_url(db, auth, document_id)


@router.get("/api/v1/documents/local-download")
async def local_signed_download(
    path: str = Query(...),
    expires: int = Query(...),
    sig: str = Query(...),
):
    storage = get_storage_backend()
    if not isinstance(storage, LocalStorageBackend):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not available in cloud storage mode")
    if not storage.verify_download_token(path, expires, sig):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Download URL expired or invalid")
    data = await storage.read_bytes(path)
    mime_type, _ = mimetypes.guess_type(path)
    filename = path.split("/")[-1].replace('"', "").replace("\r", "").replace("\n", "")
    return Response(
        content=data,
        media_type=mime_type or "application/octet-stream",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@router.get("/api/v1/documents/{document_id}/content")
async def get_document_content(
    document_id: uuid.UUID,
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    doc = await document_service.get_document(db, auth.workspace_id, document_id)
    data = await document_service.read_verified_document(doc)
    return Response(
        content=data,
        media_type=doc.mime_type,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/api/v1/documents/{document_id}/content", response_model=DocumentResponse)
async def replace_document(
    document_id: uuid.UUID,
    file: UploadFile = File(...),
    auth: AuthContext = Depends(get_current_auth),
    db: AsyncSession = Depends(get_db),
):
    return await document_service.replace_invoice_document(db, auth, document_id, file)
