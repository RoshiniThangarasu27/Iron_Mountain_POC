"""eob field review

Revision ID: 0005_eob_field_review
Revises: 0004_claim_matching
Create Date: 2026-12-01
"""

from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0005_eob_field_review"
down_revision: Union[str, None] = "0004_claim_matching"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "eob_reviews",
        sa.Column(
            "document_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("documents.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("extraction_task_id", sa.String(255), nullable=False),
        sa.Column("corrections", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("verified", postgresql.JSONB(), nullable=False, server_default="[]"),
        sa.Column("approved", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("eob_reviews")
