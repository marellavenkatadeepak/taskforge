"""Owner-only maintenance. Report by default. Apply only after a database snapshot."""

import argparse, time
from sqlalchemy import text


def clean(c, apply=False, days=90):
    if days < 7:
        raise ValueError("Minimum retention is seven days")
    start = time.time()
    p = dict(t=start, cut=start - days * 86400, h=start - 7 * 86400)

    def affect(table, where):
        query = f"delete from {table}" if apply else f"select count(*) from {table}"
        r = c.execute(text(query + " where " + where), p)
        return r.rowcount if apply else r.scalar_one()

    counts = {
        "tokens": affect("tokens", "expires<:t"),
        "heartbeats": affect("heartbeats", "ts<:h"),
        "audit": affect("audit_log", "ts<:cut"),
    }
    # Keep unfinished graphs intact. Only prune completed graphs with no recent job.
    p["flows"] = list(
        c.scalars(
            text("""select id from flows f where state<>'running' and checked<:cut
      and not exists(select 1 from flow_nodes n join jobs j on j.id=n.job where n.flow=f.id and (finished is null or finished>=:cut)) limit 500 for update skip locked"""),
            p,
        )
    )
    for name in ("flow_edges", "flow_nodes", "flows"):
        counts[name] = affect(
            name, ("id" if name == "flows" else "flow") + "=any(:flows)"
        )
    p["jobs"] = list(
        c.scalars(
            text("""select id from jobs j where finished<:cut and not exists
      (select 1 from flow_nodes where job=j.id and not(flow=any(:flows))) order by finished limit 1000 for update skip locked"""),
            p,
        )
    )
    for table in ["schedule_runs", "results", "events", "attempts", "outbox", "jobs"]:
        counts[table] = affect(
            table, ("id" if table == "jobs" else "job") + "=any(:jobs)"
        )
    return counts


if __name__ == "__main__":
    import os
    from sqlalchemy import create_engine

    arg = argparse.ArgumentParser()
    arg.add_argument("--apply", action="store_true")
    arg.add_argument("--days", type=int, default=90)
    args = arg.parse_args()
    with create_engine(os.environ["DATABASE_URL"]).begin() as c:
        print("Applied" if args.apply else "Preview", clean(c, args.apply, args.days))
