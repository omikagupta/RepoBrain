"""Allow workspace-owned snapshots identified by a source digest."""

import sqlalchemy as sa
from alembic import op

revision = "0009_private_uploads"
down_revision = "0008_project_lifecycle"


def upgrade() -> None:
    op.add_column(
        "repository_snapshots", sa.Column("upload_skipped_entries", sa.Integer())
    )
    op.add_column(
        "repository_snapshots",
        sa.Column(
            "upload_workspace_id",
            sa.Uuid(),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
        ),
    )
    op.create_index(
        "ix_repository_snapshots_upload_workspace_id",
        "repository_snapshots",
        ["upload_workspace_id"],
    )
    op.drop_constraint("ck_snapshots_commit_sha", "repository_snapshots", type_="check")
    op.alter_column(
        "repository_snapshots",
        "commit_sha",
        type_=sa.String(64),
        existing_type=sa.String(40),
        existing_nullable=False,
    )
    op.create_check_constraint(
        "ck_snapshots_commit_sha",
        "repository_snapshots",
        "(upload_workspace_id IS NULL AND commit_sha ~ '^[0-9a-f]{40}$') OR "
        "(upload_workspace_id IS NOT NULL AND commit_sha ~ '^[0-9a-f]{64}$')",
    )
    op.execute("""
        CREATE OR REPLACE FUNCTION repobrain_update_snapshot() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.repository_id IS DISTINCT FROM OLD.repository_id
               OR NEW.commit_sha IS DISTINCT FROM OLD.commit_sha
               OR NEW.upload_workspace_id IS DISTINCT FROM OLD.upload_workspace_id THEN
                RAISE EXCEPTION 'snapshot repository and commit are immutable'
                    USING ERRCODE = '23514';
            END IF;
            NEW.updated_at := statement_timestamp();
            RETURN NEW;
        END;
        $$;
    """)


def downgrade() -> None:
    raise RuntimeError("Private upload migration is forward-only")
