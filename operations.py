"""Operational controls shared by the API, worker and scheduler."""

import os, time
from pathlib import Path
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict
from typing import Literal
from sqlalchemy import text

production = os.getenv("FORGE_ENV") == "production"
origin = os.getenv("PUBLIC_ORIGIN", "").rstrip("/")
if production and (
    not origin.startswith("https://")
    or os.getenv("LAB") == "1"
    or "localdev@" in os.environ["DATABASE_URL"]
):
    raise RuntimeError(
        "Production requires HTTPS, a private database credential and a disabled lab"
    )
lab = not production and os.getenv("LAB", "1") == "1"
registration = not production


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: Literal["dark", "light"]
    notify: bool


def audit(c, actor, action, target=None):
    c.execute(
        text(
            "insert into audit_log(actor,action,target,ts) values(:actor,:action,:target,:ts)"
        ),
        dict(actor=actor, action=action, target=target, ts=time.time()),
    )


def capacity(c, owner, resource):
    # Serialize admissions per account. PostgreSQL releases this lock at transaction end.
    c.execute(text("select pg_advisory_xact_lock(9127,:o)"), {"o": owner})
    table, condition, limit = {
        "jobs": ("jobs", "finished is null", int(os.getenv("MAX_PENDING", "2000"))),
        "flows": ("flows", "state='running'", 25),
        "schedules": ("schedules", "true", 50),
        "keys": (
            "tokens",
            "label is not null and expires>extract(epoch from now())",
            25,
        ),
    }[resource]
    if (
        c.scalar(
            text(f"select count(*) from {table} where owner=:o and {condition}"),
            {"o": owner},
        )
        >= limit
    ):
        raise HTTPException(429, f"Account limit reached for {resource}")


_previous = None


def sample():
    """Container CPU normalized to one core and total resident process memory."""
    global _previous
    cpu = memory = None
    try:
        usage = int(
            Path("/sys/fs/cgroup/cpu.stat")
            .read_text()
            .split("usage_usec ")[1]
            .split()[0]
        )
        t = time.monotonic()
        if _previous and t > _previous[0]:
            cpu = round((usage - _previous[1]) / (t - _previous[0]) / 10000, 2)
        _previous = t, usage
    except (OSError, IndexError, ValueError):
        pass
    try:
        size = 0
        for p in Path("/proc").glob("[0-9]*/status"):
            try:
                for line in p.read_text().splitlines():
                    if line.startswith("VmRSS:"):
                        size += int(line.split()[1])
            except OSError:
                pass
        memory = round(size / 1024, 2) if size else None
    except OSError:
        pass
    return memory, cpu


def insights(c, owner, t):
    p = {"o": owner, "t": t}
    histogram = (
        c.execute(
            text("""select case when finished-started<0.1 then '<100 ms'
    when finished-started<0.5 then '100–499 ms' when finished-started<1 then '500–999 ms'
    when finished-started<5 then '1–5 s' else '5+ s' end as bucket,count(*) as count
    from jobs where owner=:o and state='completed' group by 1 order by min(finished-started)"""),
            p,
        )
        .mappings()
        .all()
    )
    stats = (
        c.execute(
            text("""select
      percentile_cont(.95) within group(order by finished-started) filter(where state='completed' and finished<:t-3600) baseline_p95,
      avg(cast(state='dead_letter' as int)) filter(where finished>=:t-3600 and state in ('completed','dead_letter')) recent_failure_rate,
      avg(cast(state='dead_letter' as int)) filter(where finished between :t-7200 and :t-3600 and state in ('completed','dead_letter')) previous_failure_rate,
      count(*) filter(where state='queued')*300.0/nullif(count(*) filter(where state='completed' and finished>=:t-300),0) eta_seconds
      from jobs where owner=:o"""),
            p,
        )
        .mappings()
        .one()
    )
    return dict(
        histogram=histogram,
        **{k: float(v) if v is not None else None for k, v in stats.items()},
    )
