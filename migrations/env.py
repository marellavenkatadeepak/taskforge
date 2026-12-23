import os
from alembic import context
from sqlalchemy import create_engine

with create_engine(os.environ["DATABASE_URL"]).begin() as c:
    context.configure(connection=c)
    context.run_migrations()
