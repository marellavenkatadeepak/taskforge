"""Recurring dispatch and dependency gates share the job scheduler transaction."""

import operations as ops
import json
from datetime import datetime
from graphlib import CycleError, TopologicalSorter
from secrets import token_hex
from time import time
from typing import Literal
from zoneinfo import ZoneInfo

from croniter import croniter
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field


def occurrences(cron, zone, start, count=1):
    """Five-field wall-clock schedules. Persist only absolute run instants."""
    try:
        if len(cron) > 120 or len(zone) > 80 or len(cron.split()) != 5:
            raise ValueError
        # Randomized cron fields make previews and subsequent dispatch diverge.
        if any(c not in "0123456789,-*/ " for c in cron):
            raise ValueError
        local = datetime.fromtimestamp(start, ZoneInfo(zone))
        it = croniter(cron, local, max_years_between_matches=10)
        dates = [it.get_next(datetime).timestamp() for _ in range(count)]
        if any(b <= a for a, b in zip([start] + dates, dates)):
            raise ValueError
        return dates
    except (ValueError, KeyError, OverflowError, TypeError, OSError) as exc:
        raise HTTPException(
            422, "Use five numeric cron fields and an IANA time zone"
        ) from exc


def install(api, db, U, Job, create, sql, one, check, event):
    class Template(BaseModel):
        model_config = ConfigDict(extra="forbid")
        job: Job

    class Schedule(Template):
        cron: str
        zone: str = "UTC"

    class Binding(BaseModel):
        node: str = Field(min_length=1, max_length=64)
        field: str = Field(default="", max_length=80)

    class Node(Template):
        bindings: dict[str, Binding] = Field(default_factory=dict, max_length=10)
        id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
        needs: list[str] = Field(default_factory=list, max_length=49)
        when: Literal["success", "failure", "always"] = "success"

    class Flow(BaseModel):
        nodes: list[Node] = Field(min_length=1, max_length=50)

    def template(job):
        check(
            not job.key and not job.scheduled,
            "Templates cannot override run time or idempotency key",
            422,
        )
        return job.model_dump_json()

    @api.get("/schedules/preview")
    def preview(cron: str, zone: str = "UTC", u=U):
        return {"due": occurrences(cron, zone, time(), 5)}

    @api.get("/schedules")
    def schedules(u=U):
        with db().begin() as c:
            return sql(
                c,
                """select s.*, (select count(*) from schedule_runs r
                where r.schedule=s.id) as runs from schedules s where owner=:o
                order by due,id""",
                o=u.id,
            ).all()

    @api.get("/schedules/{sid}/history")
    def history(sid: str, u=U):
        with db().begin() as c:
            return sql(
                c,
                """select r.due,r.job,j.state from schedule_runs r
                join jobs j on j.id=r.job where r.schedule=:s and j.owner=:o
                order by r.due desc limit 100""",
                s=sid,
                o=u.id,
            ).all()

    def save(a, owner, sid=None):
        due = occurrences(a.cron, a.zone, time())[0]
        q = """insert into schedules(id,owner,spec,cron,zone,due)
            values(:i,:o,cast(:p as jsonb),:r,:z,:d) returning *"""
        if sid is not None:
            q = """update schedules set spec=cast(:p as jsonb),cron=:r,zone=:z,due=:d
                where id=:i and owner=:o returning *"""
        with db().begin() as c:
            if sid is None:
                ops.capacity(c, owner, "schedules")
            row = one(
                c,
                q,
                i=sid or token_hex(12),
                o=owner,
                p=template(a.job),
                r=a.cron,
                z=a.zone,
                d=due,
            )
            check(row)
            ops.audit(c, owner, "schedule.edit" if sid else "schedule.create", row.id)
            return row

    @api.post("/schedules")
    def add(a: Schedule, u=U):
        return save(a, u.id)

    @api.put("/schedules/{sid}")
    def edit(sid: str, a: Schedule, u=U):
        return save(a, u.id, sid)

    @api.post("/schedules/{sid}")
    def toggle(sid: str, u=U):
        with db().begin() as c:
            row = one(
                c,
                "select * from schedules where id=:i and owner=:o for update",
                i=sid,
                o=u.id,
            )
            check(row)
            ops.audit(c, u.id, "schedule.toggle", sid)
            due = occurrences(row.cron, row.zone, time())[0] if row.paused else row.due
            return one(
                c,
                "update schedules set paused=not paused,due=:d where id=:i returning *",
                i=sid,
                d=due,
            )

    def nodes(c, fid):
        return sql(
            c,
            """select n.id,n.spec,n.bindings,n.error,n.condition,n.job,coalesce(j.state,n.state) as state,
            array(select parent from flow_edges where flow=n.flow and child=n.id) as needs
            from flow_nodes n left join jobs j on j.id=n.job
            where n.flow=:f order by n.ordinal""",
            f=fid,
        ).all()

    @api.get("/flows")
    def flows(u=U):
        with db().begin() as c:
            rows = sql(
                c,
                """select id,state from flows where owner=:o
                order by created desc limit 50""",
                o=u.id,
            ).all()
            return [
                dict(
                    **r,
                    nodes=[
                        dict(
                            id=n.id,
                            state=n.state,
                            job=n.job,
                            needs=n.needs,
                            when=n.condition,
                            bindings=n.bindings,
                            error=n.error,
                        )
                        for n in nodes(c, r.id)
                    ],
                )
                for r in rows
            ]

    def progress(c, fid, owner):
        states = {}
        terminal = {"completed", "dead_letter", "cancelled", "skipped"}
        for n in nodes(c, fid):
            states[n.id] = n.state
            if n.state != "waiting":
                continue
            deps = [states[parent] for parent in n.needs]
            if not all(s in terminal for s in deps):
                continue
            eligible = (
                n.condition == "always"
                or (n.condition == "success" and all(s == "completed" for s in deps))
                or (
                    n.condition == "failure"
                    and any(s in {"dead_letter", "cancelled"} for s in deps)
                )
            )
            job = None
            error = None
            if eligible:
                try:
                    params = dict(n.spec["params"])
                    for param, binding in n.bindings.items():
                        result = one(
                            c,
                            "select output from flow_nodes join results using(job) where flow=:f and id=:i",
                            f=fid,
                            i=binding["node"],
                        )
                        if result is None:
                            raise ValueError("No upstream output")
                        params[param] = (
                            result.output[binding["field"]]
                            if binding["field"]
                            else result.output
                        )
                    job = create(c, owner, Job(**(n.spec | {"params": params})))
                except (IndexError, KeyError, ValueError, TypeError):
                    error = "Dependency output is missing or incompatible with the job input"
            states[n.id] = job.state if job else ("dead_letter" if error else "skipped")
            sql(
                c,
                "update flow_nodes set job=:j,state=:s,error=:err where flow=:f and id=:i",
                err=error,
                j=job.id if job else None,
                s=states[n.id],
                f=fid,
                i=n.id,
            )
        state = "running"
        if all(s in terminal for s in states.values()):
            state = (
                "failed"
                if any(s in {"dead_letter", "cancelled"} for s in states.values())
                else "completed"
            )
        sql(
            c,
            "update flows set state=:s,checked=:t where id=:f",
            s=state,
            t=time(),
            f=fid,
        )
        return {"id": fid, "state": state}

    @api.post("/flows")
    def start(a: Flow, u=U):
        index = {n.id: n for n in a.nodes}
        check(len(index) == len(a.nodes), "Node IDs must be unique", 422)
        for n in a.nodes:
            check(
                len(set(n.needs)) == len(n.needs) and set(n.needs) <= index.keys(),
                "Dependencies must be unique, existing nodes",
                422,
            )
            for param, b in n.bindings.items():
                check(
                    b.node in n.needs and param in n.job.params,
                    "Bindings require a direct parent and a declared target parameter",
                    422,
                )
            check(
                n.needs or n.when != "failure", "Failure nodes need a dependency", 422
            )
        try:
            order = list(
                TopologicalSorter({n.id: n.needs for n in a.nodes}).static_order()
            )
        except CycleError as exc:
            raise HTTPException(422, "Workflow contains a cycle") from exc
        fid = token_hex(12)
        with db().begin() as c:
            ops.capacity(c, u.id, "flows")
            ops.audit(c, u.id, "flow.create", fid)
            sql(
                c,
                "insert into flows(id,owner,created) values(:f,:o,:t)",
                f=fid,
                o=u.id,
                t=time(),
            )
            for ordinal, key in enumerate(order):
                n = index[key]
                sql(
                    c,
                    """insert into flow_nodes(flow,id,ordinal,spec,condition,bindings)
                    values(:f,:i,:n,cast(:p as jsonb),:w,cast(:b as jsonb))""",
                    b=json.dumps(n.model_dump()["bindings"]),
                    f=fid,
                    i=key,
                    n=ordinal,
                    p=template(n.job),
                    w=n.when,
                )
                for parent in n.needs:
                    sql(
                        c,
                        "insert into flow_edges values(:f,:i,:p)",
                        f=fid,
                        i=key,
                        p=parent,
                    )
            return progress(c, fid, u.id)

    @api.post("/flows/{fid}/cancel")
    def cancel(fid: str, u=U):
        with db().begin() as c:
            row = one(
                c,
                "select state from flows where id=:f and owner=:o for update",
                f=fid,
                o=u.id,
            )
            check(row)
            check(row.state == "running", "Workflow already terminal", 409)
            ops.audit(c, u.id, "flow.cancel", fid)
            sql(c, "update flows set state='cancelled' where id=:f", f=fid)
            sql(
                c,
                "update flow_nodes set state='cancelled' where flow=:f and state='waiting'",
                f=fid,
            )
            for job in sql(
                c,
                """update jobs set state='cancelled',finished=:t where owner=:o
                and id in (select job from flow_nodes where flow=:f)
                and state not in ('completed','dead_letter','cancelled') returning id""",
                o=u.id,
                f=fid,
                t=time(),
            ).all():
                sql(c, "delete from outbox where job=:j", j=job.id)
                sql(
                    c,
                    """update attempts set finished=:t,error='Cancelled'
                    where job=:j and finished is null""",
                    j=job.id,
                    t=time(),
                )
                event(c, job.id, "cancelled")
            return {"id": fid, "state": "cancelled"}

    def advance(c):
        # One catch-up run per overdue schedule. Skip the remaining missed slots.
        now = time()
        for s in sql(
            c,
            """select * from schedules where not paused and due<=:t
                     order by due limit 50 for update skip locked""",
            t=now,
        ).all():
            try:
                due = occurrences(s.cron, s.zone, now)[0]
                job = create(c, s.owner, Job(**s.spec))
            except (ValueError, HTTPException) as exc:
                if isinstance(exc, ValueError) or exc.status_code == 422:
                    sql(c, "update schedules set paused=true where id=:i", i=s.id)
                    ops.audit(c, s.owner, "schedule.invalid", s.id)
                    continue
                if exc.status_code == 429:
                    sql(
                        c, "update schedules set due=:t where id=:i", t=now + 30, i=s.id
                    )
                    continue
                raise
            sql(
                c,
                "insert into schedule_runs values(:s,:d,:j)",
                s=s.id,
                d=s.due,
                j=job.id,
            )
            sql(c, "update schedules set due=:d where id=:s", d=due, s=s.id)
        for f in sql(
            c,
            """select id,owner from flows where state='running'
                     order by checked limit 50 for update skip locked""",
        ).all():
            try:
                with c.begin_nested():
                    progress(c, f.id, f.owner)
            except HTTPException as exc:
                if exc.status_code != 429:
                    raise
                sql(c, "update flows set checked=:t where id=:f", t=now, f=f.id)

    return advance
