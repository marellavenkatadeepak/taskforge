import hashlib
import json
import logging
import os
import random
import secrets
import sys
import time
from typing import Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from billiard.exceptions import SoftTimeLimitExceeded
from celery import Celery, signals
from fastapi import Cookie, Depends, FastAPI, Header, HTTPException, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import create_engine, text

from handlers import run

db = create_engine(os.environ["DATABASE_URL"], pool_pre_ping=True)
cel = Celery("taskforge", broker=os.environ["BROKER"])
cel.conf.update(
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    broker_transport_options={"queue_order_strategy": "priority"},
    task_ignore_result=True,
)
api = FastAPI(title="TaskForge", root_path="")
now = time.time


def sql(c, query, **kw):
    return c.execute(text(query), kw).mappings()


def one(c, query, **kw):
    return sql(c, query, **kw).first()


def check(ok, msg="Missing resource", code=404):
    if not ok:
        raise HTTPException(code, msg)


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


class Account(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=190)
    password: str = Field(min_length=10, max_length=128)


def issue(c, user, label=None):
    raw = secrets.token_urlsafe(32)
    sql(
        c,
        "insert into tokens values(:d,:o,:l,:t)",
        d=digest(raw),
        o=user,
        l=label,
        t=now() + (7776000 if label else 86400),
    )
    return raw


@api.post("/register")
def register(a: Account):
    with db.begin() as c:
        u = one(
            c,
            "insert into users(email,password) values(:e,:p) on conflict do nothing returning id",
            e=a.email.lower(),
            p=PasswordHasher().hash(a.password),
        )
        check(u, "Already registered", 409)
    return {"ok": True}


@api.post("/login")
def login(a: Account, response: Response):
    with db.begin() as c:
        u = one(c, "select * from users where email=:e", e=a.email.lower())
        check(u, "Invalid credentials", 401)
        try:
            PasswordHasher().verify(u.password, a.password)
        except VerifyMismatchError:
            raise HTTPException(401, "Invalid credentials")
        key = issue(c, u.id)
        response.set_cookie(
            "session", key, httponly=True, samesite="strict", max_age=86400
        )
        return {"token": key}


def user(authorization: str = Header(""), session: str = Cookie("")):
    with db.begin() as c:
        u = one(
            c,
            "select id,email,role,digest from users join tokens on owner=id where digest=:d and expires>:t",
            d=digest(authorization.removeprefix("Bearer ") or session),
            t=now(),
        )
        check(u, "Sign in required", 401)
        return u


U = Depends(user)


@api.post("/logout")
def logout(response: Response, u=U):
    with db.begin() as c:
        sql(c, "delete from tokens where digest=:d", d=u.digest)
    response.delete_cookie("session")


@api.get("/health")
def health():
    with db.begin() as c:
        sql(c, "select 1")
    return {"ok": True}


class Job(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    description: str = Field("", max_length=500)
    kind: Literal[
        "text",
        "demo",
        "csv",
        "aggregate",
        "report",
        "pdf",
        "json",
        "batch",
        "checksum",
        "thumbnail",
    ]
    params: dict = {}
    priority: int = Field(5, ge=0, le=9)
    queue: Literal["default", "fast", "batch"] = "default"
    scheduled: AwareDatetime | None = None
    retries: int = Field(2, ge=0, le=5)
    timeout: int = Field(30, ge=1, le=120)
    tags: list[str] = Field([], max_length=12)
    key: str | None = Field(None, min_length=1, max_length=128)

    @model_validator(mode="after")
    def valid(self):
        if len(json.dumps(self.params, allow_nan=False)) > 200000 or any(
            len(t) > 50 for t in self.tags
        ):
            raise ValueError("Payload or tag too large")
        field = {
            "aggregate": "values",
            "batch": "values",
            "checksum": "file",
            "thumbnail": "file",
            "json": "data",
            "demo": None,
        }.get(self.kind, "text")
        if field and field not in self.params:
            raise ValueError(f"Missing {field}")
        if field in ("text", "file") and not isinstance(self.params[field], str):
            raise ValueError("Expected a string")
        if field == "values" and (
            not isinstance(self.params[field], list)
            or not self.params[field]
            or not all(
                type(x) in (int, float) and abs(x) < 1e15 for x in self.params[field]
            )
        ):
            raise ValueError("Expected a nonempty numeric array")
        return self


def event(c, j, state, detail=None):
    print(json.dumps(dict(job=j, transition=state, ts=now())), flush=True)
    sql(
        c,
        "insert into events(job,ts,state,detail) values(:j,:t,:s,:d)",
        j=j,
        t=now(),
        s=state,
        d=detail,
    )


def create(c, o, a):
    j = secrets.token_hex(12)
    due = a.scheduled.timestamp() if a.scheduled else now()
    state = "scheduled" if due > now() else "created"
    row = one(
        c,
        "insert into jobs(id,owner,spec,state,queue,priority,idem,created,due) values(:j,:o,cast(:p as jsonb),:s,:q,:r,:k,:t,:d) on conflict(owner,idem) do nothing returning *",
        j=j,
        o=o,
        p=a.model_dump_json(),
        s=state,
        q=a.queue,
        r=a.priority,
        k=a.key,
        t=now(),
        d=due,
    )
    if not row:
        row = one(c, "select * from jobs where owner=:o and idem=:k", o=o, k=a.key)
        check(
            row.spec == a.model_dump(mode="json"),
            "Idempotency key reused with different input",
            409,
        )
        return row
    event(c, j, "created")
    if state != "created":
        event(c, j, state)
    return row


@api.post("/jobs")
def submit(a: Job, u=U):
    with db.begin() as c:
        return create(c, u.id, a)


@api.get("/jobs")
def jobs(u=U, offset: int = 0):
    with db.begin() as c:
        return sql(
            c,
            "select id,state,queue,priority,created,started,finished,worker,attempt,error,spec->>'name' as name,spec->>'kind' as kind from jobs where owner=:o order by created desc limit 100 offset :n",
            o=u.id,
            n=max(offset, 0),
        ).all()


@api.get("/jobs/{j}")
def detail(j: str, u=U):
    with db.begin() as c:
        row = one(
            c,
            "select jobs.*,output from jobs left join results on job=id where id=:j and owner=:o",
            j=j,
            o=u.id,
        )
        check(row)
        return dict(
            **row,
            events=sql(c, "select * from events where job=:j order by id", j=j).all(),
            attempts=sql(
                c, "select * from attempts where job=:j order by n", j=j
            ).all(),
        )


@signals.worker_process_init.connect
def reset(**_):
    db.dispose(close=False)


@signals.worker_ready.connect
@signals.heartbeat_sent.connect
def beat(sender, **_):
    name = getattr(sender, "hostname", None) or sender.eventer.hostname
    with db.begin() as c:
        sql(
            c,
            "insert into workers values(:n,:t,:t) on conflict(name) do update set last_seen=:t",
            n=name,
            t=now(),
        )


def finish(c, row, err=None, output=None):
    j = row.id
    state = "completed"
    due = now()
    if err:
        event(c, j, "timed_out" if err == "Timeout" else "failed", err)
        state = "retrying" if row.attempt <= row.spec["retries"] else "dead_letter"
        due += 2 ** min(5, row.attempt - 1) + random.random()
    else:
        sql(
            c,
            "insert into results values(:j,cast(:p as jsonb))",
            j=j,
            p=json.dumps(output, allow_nan=False),
        )
    sql(
        c,
        "update attempts set finished=:t,error=:e where job=:j and n=:n",
        t=now(),
        e=err,
        j=j,
        n=row.attempt,
    )
    sql(
        c,
        "update jobs set state=:s,error=:e,finished=:t,due=:d where id=:j",
        j=j,
        s=state,
        e=err,
        t=None if state == "retrying" else now(),
        d=due,
    )
    event(c, j, state, err)


@cel.task(name="execute", bind=True)
def execute(self, j):
    with db.begin() as c:
        sql(
            c,
            "insert into workers values(:w,:t,:t) on conflict do nothing",
            w=self.request.hostname,
            t=now(),
        )
        row = one(
            c,
            """update jobs set state='running',attempt=attempt+1,started=:t,worker=:w where id=:j and state='queued' and queue in (select name from queues where not paused) returning *""",
            j=j,
            t=now(),
            w=self.request.hostname,
        )
        if not row:
            return
        sql(c, "delete from outbox where job=:j", j=j)
        sql(
            c,
            "insert into attempts(job,n,worker,started) values(:j,:n,:w,:t)",
            j=j,
            n=row.attempt,
            w=row.worker,
            t=row.started,
        )
        event(c, j, "running", row.worker)
    err = output = None
    try:
        output = run(row.spec["kind"], row.spec["params"], row.attempt)
        if now() - row.started > row.spec["timeout"]:
            err = "Timeout"
    except SoftTimeLimitExceeded:
        err = "Timeout"
    except Exception as exc:
        err = type(exc).__name__ + ": invalid input or controlled failure"
    with db.begin() as c:
        if one(
            c,
            "select id from jobs where id=:j and state='running' and attempt=:n for update",
            j=j,
            n=row.attempt,
        ):
            finish(c, row, err, output)


def tick():
    with db.begin() as c:
        advance(c)
        for r in sql(
            c,
            """select * from jobs where state='running' and (started+cast(spec->>'timeout' as int)+5<:t or worker in (select name from workers where last_seen<:cut)) for update skip locked""",
            t=now(),
            cut=now() - 20,
        ).all():
            finish(
                c,
                r,
                "Timeout"
                if now() > r.started + r.spec["timeout"]
                else "Lost heartbeat",
            )
        for r in sql(
            c,
            """update jobs set state='queued',queued=:t where id in (select id from jobs where state in ('created','scheduled','retrying') and due<=:t order by priority desc,due limit 200 for update skip locked) returning id""",
            t=now(),
        ).all():
            event(c, r.id, "queued")
            sql(c, "insert into outbox values(:j,:t)", j=r.id, t=now())
        batch = sql(
            c,
            """select j.id,j.queue,cast(spec->>'timeout' as int) as timeout from outbox b join jobs j on b.job=j.id join queues q on q.name=j.queue where not paused and b.available<=:t order by priority desc,queued limit 100 for update of b skip locked""",
            t=now(),
        ).all()
        if batch:
            sql(
                c,
                "update outbox set available=:t where job=any(:ids)",
                ids=[r.id for r in batch],
                t=now() + 60,
            )
    for r in batch:
        execute.apply_async(
            args=[r.id],
            queue=r.queue,
            soft_time_limit=r.timeout,
            time_limit=r.timeout + 3,
        )
    return len(batch)


@api.post("/jobs/{j}/{action}")
def action(j: str, action: Literal["retry", "cancel"], u=U):
    with db.begin() as c:
        row = one(
            c, "select * from jobs where id=:j and owner=:o for update", j=j, o=u.id
        )
        check(row)
        if action == "retry":
            check(
                row.state == "dead_letter", "Only exhausted jobs can be replayed", 409
            )
            return create(c, u.id, Job(**(row.spec | {"key": None, "scheduled": None})))
        check(
            row.state not in ("dead_letter", "completed", "cancelled"),
            "Already terminal",
            409,
        )
        sql(
            c, "update jobs set state='cancelled',finished=:t where id=:j", t=now(), j=j
        )
        sql(c, "delete from outbox where job=:j", j=j)
        sql(
            c,
            "update attempts set finished=:t,error='Cancelled' where job=:j and finished is null",
            t=now(),
            j=j,
        )
        event(c, j, "cancelled")
        return {"ok": True}


import asyncio

import redis
from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

limit = redis.Redis.from_url(
    os.environ["BROKER"], socket_connect_timeout=0.4, socket_timeout=0.5
)


@api.middleware("http")
async def limits(request: Request, call_next):
    if request.url.path != "/health":
        if int(request.headers.get("content-length", "0")) > 300000:
            return JSONResponse({"detail": "Too large"}, 413)
        auth = request.url.path in ["/login", "/register"]
        bucket = f"rate:{request.client.host}:{auth}:{int(now() / 60)}"
        try:
            count = await asyncio.to_thread(
                lambda: limit.pipeline().incr(bucket).expire(bucket, 65).execute()[0]
            )
            if count > (30 if auth else 5000):
                return JSONResponse({"detail": "Slow down"}, 429)
        except redis.RedisError:
            if auth:
                return JSONResponse({"detail": "Sign in temporarily offline"}, 503)
    return await call_next(request)


@api.get("/me")
def me(u=U):
    return dict(email=u.email, role=u.role)


@api.get("/keys")
def keys(u=U):
    with db.begin() as c:
        return sql(
            c,
            "select left(digest,16) as id,label,expires from tokens where owner=:o and label is not null and expires>:t",
            o=u.id,
            t=now(),
        ).all()


@api.post("/keys")
def key(label: str, u=U):
    check(0 < len(label) <= 60, "Invalid key name", 422)
    with db.begin() as c:
        return {"token": issue(c, u.id, label)}


@api.delete("/keys/{kid}")
def revoke(kid: str, u=U):
    with db.begin() as c:
        sql(
            c,
            "delete from tokens where owner=:o and left(digest,16)=:k and label is not null",
            o=u.id,
            k=kid,
        )


@api.post("/queues/{name}")
def pause(name: str, paused: bool, u=U):
    check(u.role == "admin", "Operator permission required", 403)
    with db.begin() as c:
        check(
            one(
                c,
                "update queues set paused=:p where name=:n returning name",
                p=paused,
                n=name,
            )
        )


@api.get("/stats")
def stats(u=U):
    with db.begin() as c:
        base = dict(o=u.id, t=now())
        totals = one(
            c,
            """select count(*) as total,count(*) filter(where state='queued') as queued,count(*) filter(where state='running') as running,
        count(*) filter(where state='completed') as completed,count(*) filter(where state='dead_letter') as failed,
        count(*) filter(where attempt>1) as retried,
        avg(finished-started) filter(where state='completed') as mean,percentile_cont(.95) within group(order by finished-started) filter(where state='completed') as p95,
        avg(started-queued) as wait,count(*) filter(where state='completed' and finished>:t-60) as rpm from jobs where owner=:o""",
            **base,
        )
        nodes = sql(
            c,
            """select w.name,w.last_seen,w.started,w.last_seen>:t-20 as online,count(*) filter(where state='running') as busy,count(*) filter(where state='completed') as done,count(*) filter(where state='dead_letter') as failed from workers w left join jobs j on j.worker=w.name and j.owner=:o group by w.name order by w.name""",
            **base,
        ).all()
        queues = sql(
            c,
            """select q.name,q.paused,count(*) filter(where state='queued') as waiting,count(*) filter(where state='running') as active,count(*) filter(where state='completed' and finished>:t-60) as rpm from queues q left join jobs j on j.queue=q.name and j.owner=:o group by q.name order by q.name""",
            **base,
        ).all()
        trend = sql(
            c,
            """select floor(finished/60) as minute,count(*) filter(where state='completed') as done,count(*) filter(where state='dead_letter') as failed from jobs where owner=:o and finished>:t-3600 group by 1 order by 1""",
            **base,
        ).all()
        return dict(**totals, workers=nodes, queues=queues, trend=trend)


@api.get("/stream")
async def stream(u=U):
    def read(last):
        with db.begin() as c:
            if not one(
                c,
                "select digest from tokens where digest=:d and expires>:t",
                d=u.digest,
                t=now(),
            ):
                return None
            return sql(
                c,
                "select e.id,job,e.state from events e join jobs j on j.id=e.job where j.owner=:o and e.id>:l order by e.id desc limit 20",
                o=u.id,
                l=last,
            ).all()

    async def follow():
        last = 0
        while True:
            rows = await asyncio.to_thread(read, last)
            if rows is None:
                return
            if rows:
                last = rows[0].id
                yield "data: " + json.dumps([dict(r) for r in reversed(rows)]) + "\n\n"
            else:
                yield ": ping\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(follow(), media_type="text/event-stream")


from advanced import install

advance = install(api, lambda: db, U, Job, create, sql, one, check, event)


@api.get("/metrics", include_in_schema=False)
def metrics():
    from prometheus_client import CollectorRegistry, Gauge, generate_latest

    reg = CollectorRegistry()
    g = Gauge("forge_jobs", "Current jobs by state", ["state"], registry=reg)
    with db.begin() as c:
        for r in sql(c, "select state,count(*) as n from jobs group by state"):
            g.labels(r.state).set(r.n)
        Gauge("forge_workers", "Active workers", registry=reg).set(
            one(
                c, "select count(*) as n from workers where last_seen>:t", t=now() - 20
            ).n
        )
    return Response(generate_latest(reg), media_type="text/plain")


if __name__ == "__main__":
    if sys.argv[1] == "init":
        from alembic.command import upgrade
        from alembic.config import Config

        config = Config()
        config.set_main_option("script_location", "migrations")
        upgrade(config, "head")
    else:
        while True:
            try:
                if tick() < 100:
                    time.sleep(0.25)
            except Exception:
                logging.exception("Scheduler failure")
                time.sleep(2)

