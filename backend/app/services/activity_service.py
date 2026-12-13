import uuid
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit import ActivityEvent


async def record_activity(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    description: str,
    actor_user_id: uuid.UUID | None = None,
    actor_label: str | None = None,
    metadata: dict | None = None,
) -> ActivityEvent:
    event = ActivityEvent(
        workspace_id=workspace_id,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_user_id=actor_user_id,
        actor_label=actor_label,
        action=action,
        description=description,
        metadata_json=metadata,
    )
    db.add(event)
    await db.flush()
    return event


async def list_activity_events(
    db: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    entity_type: str | None = None,
    entity_id: uuid.UUID | None = None,
    limit: int = 100,
) -> list[ActivityEvent]:
    stmt = select(ActivityEvent).where(ActivityEvent.workspace_id == workspace_id)
    if entity_type:
        stmt = stmt.where(ActivityEvent.entity_type == entity_type)
    if entity_id:
        stmt = stmt.where(ActivityEvent.entity_id == entity_id)
    stmt = stmt.order_by(desc(ActivityEvent.created_at)).limit(limit)
    res = await db.execute(stmt)
    return list(res.scalars().all())
