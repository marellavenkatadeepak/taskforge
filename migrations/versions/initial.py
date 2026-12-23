from alembic import op
from pathlib import Path

revision = "0001"
down_revision = None


def upgrade():
    for name in ("schema.sql", "advanced.sql"):
        op.get_bind().exec_driver_sql(Path(name).read_text())


def downgrade():
    raise RuntimeError("Restore a database snapshot to roll back initial schema")
