from pathlib import Path
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.get_bind().exec_driver_sql(Path("hardening.sql").read_text())


def downgrade():
    raise RuntimeError("Restore the pre-upgrade snapshot to preserve audit data.")
