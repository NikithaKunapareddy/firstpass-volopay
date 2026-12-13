"""enterprise_features

Revision ID: 0003_enterprise
Revises: 0002_rls
Create Date: 2026-12-12 12:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0003_enterprise"
down_revision: Union[str, Sequence[str], None] = "0002_rls"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "buyer_rule_versions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("buyer_id", sa.Uuid(), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column(
            "previous_snapshot",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=True,
        ),
        sa.Column(
            "new_snapshot",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "changed_fields",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("changed_by", sa.Uuid(), nullable=True),
        sa.Column("changed_by_label", sa.String(length=120), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["buyer_id"], ["buyer_profiles.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_buyer_rule_versions_workspace_id", "buyer_rule_versions", ["workspace_id"])
    op.create_index("ix_buyer_rule_versions_buyer_id", "buyer_rule_versions", ["buyer_id"])

    op.create_table(
        "readiness_certificates",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("invoice_id", sa.Uuid(), nullable=False),
        sa.Column("validation_run_id", sa.Uuid(), nullable=False),
        sa.Column("certificate_code", sa.String(length=64), nullable=False),
        sa.Column("overall_readiness", sa.String(length=40), nullable=False),
        sa.Column("rule_config_version", sa.Integer(), nullable=False),
        sa.Column("passed_checks", sa.Integer(), nullable=False),
        sa.Column("failed_checks", sa.Integer(), nullable=False),
        sa.Column("warning_checks", sa.Integer(), nullable=False),
        sa.Column(
            "documents_verified",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column("issued_by", sa.Uuid(), nullable=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["invoice_id"], ["invoice_cases.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["validation_run_id"], ["validation_runs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_readiness_certificates_workspace_id", "readiness_certificates", ["workspace_id"])
    op.create_index("ix_readiness_certificates_invoice_id", "readiness_certificates", ["invoice_id"])


def downgrade() -> None:
    op.drop_index("ix_readiness_certificates_invoice_id", table_name="readiness_certificates")
    op.drop_index("ix_readiness_certificates_workspace_id", table_name="readiness_certificates")
    op.drop_table("readiness_certificates")
    op.drop_index("ix_buyer_rule_versions_buyer_id", table_name="buyer_rule_versions")
    op.drop_index("ix_buyer_rule_versions_workspace_id", table_name="buyer_rule_versions")
    op.drop_table("buyer_rule_versions")
