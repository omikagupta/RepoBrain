"""Persist workspace-scoped learning and source bookmarks."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0010_learning_progress"
down_revision = "0009_private_uploads"


def upgrade() -> None:
    op.create_table(
        "learning_progress",
        sa.Column(
            "workspace_id",
            sa.Uuid(),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "snapshot_id",
            sa.Uuid(),
            sa.ForeignKey("repository_snapshots.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("completed", JSONB(), nullable=False),
        sa.Column("lesson", sa.String(16), nullable=False),
        sa.Column("difficulty", sa.String(16), nullable=False),
    )
    op.create_index(
        "ix_learning_progress_snapshot_id", "learning_progress", ["snapshot_id"]
    )
    op.create_table(
        "source_bookmarks",
        sa.Column(
            "workspace_id",
            sa.Uuid(),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "source_file_id",
            sa.Uuid(),
            sa.ForeignKey("source_files.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("line", sa.Integer(), primary_key=True),
        sa.CheckConstraint("line > 0", name="ck_source_bookmark_line"),
    )
    op.create_index(
        "ix_source_bookmarks_source_file_id", "source_bookmarks", ["source_file_id"]
    )


def downgrade() -> None:
    raise RuntimeError("Learning progress migration is forward-only")
