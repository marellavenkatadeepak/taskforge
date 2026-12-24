"""Run with migration credentials inside the one-shot migration container."""

import os, re, sys, getpass
from sqlalchemy import create_engine, text
from argon2 import PasswordHasher


def provision(c):
    password = os.environ["RUNTIME_SECRET"]
    if not re.fullmatch("[A-Za-z0-9_-]{32,128}", password):
        raise RuntimeError(
            "Use a random URL-safe application credential of 32–128 characters"
        )
    if not c.scalar(text("select 1 from pg_roles where rolname='forge_runtime'")):
        c.exec_driver_sql("create role forge_runtime login")
    c.exec_driver_sql("alter role forge_runtime password '" + password + "'")
    c.exec_driver_sql("""
    revoke create on schema public from public;
    grant usage on schema public to forge_runtime;
    grant select,insert,update,delete on all tables in schema public to forge_runtime;
    grant usage,select on all sequences in schema public to forge_runtime;
    revoke all on alembic_version from forge_runtime;
    revoke update,delete on audit_log,heartbeats from forge_runtime;
    revoke insert,update,delete on users from forge_runtime;
    grant update(preferences) on users to forge_runtime;
    """)


def account(c, email, role):
    password = getpass.getpass("New account password: ")
    if (
        role not in ("member", "admin")
        or not 14 <= len(password) <= 128
        or "@" not in email
    ):
        raise ValueError("Use a valid email, member or admin and 14–128 characters")
    c.execute(
        text("insert into users(email,password,role) values(:e,:p,:r)"),
        dict(e=email.lower(), p=PasswordHasher().hash(password), r=role),
    )


if __name__ == "__main__":
    with create_engine(os.environ["DATABASE_URL"], hide_parameters=True).begin() as c:
        if len(sys.argv) == 1:
            provision(c)
        else:
            account(c, *sys.argv[1:])
