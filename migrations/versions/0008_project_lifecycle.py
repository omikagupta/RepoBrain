"""Add workspace-owned projects and a durable preparation queue."""

import sqlalchemy as sa
from alembic import op

revision = "0008_project_lifecycle"
down_revision = "0007_hosted_cache"


def upgrade() -> None:
    op.create_table(
        "projects",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.Uuid(),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(140), nullable=False),
        sa.Column("repository", sa.String(140), nullable=False),
        sa.Column("requested_ref", sa.String(200), nullable=False),
        sa.Column(
            "snapshot_id",
            sa.Uuid(),
            sa.ForeignKey("repository_snapshots.id", ondelete="SET NULL"),
        ),
        sa.UniqueConstraint("workspace_id", "repository", "requested_ref"),
    )
    op.create_index("ix_projects_workspace_id", "projects", ["workspace_id"])
    op.create_table(
        "project_jobs",
        sa.Column(
            "project_id",
            sa.Uuid(),
            sa.ForeignKey("projects.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("token", sa.Uuid()),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("error", sa.String(200)),
        sa.CheckConstraint(
            "state IN ('queued', 'ingesting', 'analyzing', 'indexing', "
            "'completed', 'failed', 'cancelled')",
            name="ck_project_job_state",
        ),
    )
    op.create_index(
        "ix_project_jobs_admission",
        "project_jobs",
        ["state", "lease_until", "updated_at"],
    )


def downgrade() -> None:
    raise RuntimeError("Project lifecycle migration is forward-only")
