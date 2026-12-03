"""Add independent organization flags to saved conversations."""

import sqlalchemy as sa
from alembic import op

revision = "0012_session_organization"
down_revision = "0011_chat_sessions"


def upgrade() -> None:
    for name in ("pinned", "archived"):
        op.add_column(
            "chat_sessions",
            sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false()),
        )


def downgrade() -> None:
    raise RuntimeError("Session organization migration is forward-only")
