"""Persist bounded conversations scoped to an authorized workspace and snapshot."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0011_chat_sessions"
down_revision = "0010_learning_progress"


def upgrade() -> None:
    op.create_table(
        "chat_sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.Uuid(),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "snapshot_id",
            sa.Uuid(),
            sa.ForeignKey("repository_snapshots.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(100)),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("turns", JSONB(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_chat_sessions_workspace_snapshot",
        "chat_sessions",
        ["workspace_id", "snapshot_id"],
    )
    op.create_index("ix_chat_sessions_snapshot_id", "chat_sessions", ["snapshot_id"])


def downgrade() -> None:
    raise RuntimeError("Chat session migration is forward-only")
