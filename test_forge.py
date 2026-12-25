import secrets, os, base64, io
from concurrent.futures import ThreadPoolExecutor
from fastapi.testclient import TestClient
from PIL import Image
import pytest
import forge as f
from handlers import run


@pytest.fixture
def app(monkeypatch):
    # Private search path prevents test tick() from accessing normal job rows.
    schema = "test_" + secrets.token_hex(8)
    with f.db.begin() as c:
        c.exec_driver_sql("create schema " + schema)
    old = f.db
    engine = f.create_engine(
        os.environ["DATABASE_URL"], connect_args={"options": "-csearch_path=" + schema}
    )
    monkeypatch.setattr(f, "db", engine)
    monkeypatch.setattr(
        f,
        "limit",
        f.redis.Redis.from_url(os.environ["BROKER"].rsplit("/", 1)[0] + "/15"),
    )
    monkeypatch.setattr(
        f.execute,
        "apply_async",
        lambda args, **kw: f.execute.apply(args=args, throw=True),
    )
    try:
        with engine.begin() as c:
            for path in ("schema.sql", "advanced.sql", "hardening.sql"):
                c.exec_driver_sql(open(path).read())
        with TestClient(f.api) as client:
            assert client.get("/jobs").status_code == 401
            a = dict(email="local@test.invalid", password=secrets.token_hex(12))
            assert client.post("/register", json=a).is_success
            assert client.post("/login", json=a).is_success
            yield client
    finally:
        engine.dispose()
        with old.begin() as c:
            c.exec_driver_sql("drop schema " + schema + " cascade")


job = dict(name="test", kind="text", params={"text": "one two"})


def test_account(app):
    assert app.get("/health").is_success
    assert app.get("/me").json()["role"] == "member"
    assert app.post("/queues/default?paused=true").status_code == 403
    key = app.post("/keys?label=ci").json()["token"]
    auth = {"Authorization": "Bearer " + key}
    kid = app.get("/keys").json()[0]["id"]
    assert app.get("/jobs", headers=auth).is_success
    app.delete("/keys/" + kid)
    assert app.get("/jobs", headers=auth).status_code == 401
    app.post("/logout")
    assert app.get("/jobs").status_code == 401


def test_delivery(app):
    def submit(i):
        return app.post("/jobs", json=job | dict(key="once")).json()["id"]

    with ThreadPoolExecutor(5) as pool:
        ids = set(pool.map(submit, range(10)))
    assert len(ids) == 1
    j = ids.pop()
    assert (
        app.post("/jobs", json=job | dict(name="conflict", key="once")).status_code
        == 409
    )
    f.tick()
    f.execute.apply(args=[j], throw=True)
    r = app.get("/jobs/" + j).json()
    assert r["output"]["words"] == 2 and r["attempt"] == 1
    assert app.get("/stats").json()["completed"] == 1
    assert app.get("/metrics").is_success
    assert app.post("/jobs/" + j + "/cancel").status_code == 409
    assert app.post("/jobs", json=job | dict(kind="shell")).status_code == 422
    assert app.post("/jobs", json=job | dict(params={})).status_code == 422
    j = app.post("/jobs", json=job | dict(scheduled="2099-02-01T00:00:00Z")).json()[
        "id"
    ]
    assert app.post("/jobs/" + j + "/cancel").is_success


def test_stale_and_replay(app):
    j = app.post("/jobs", json=job | dict(retries=0)).json()["id"]
    with f.db.begin() as c:
        f.sql(c, "update jobs set state='running',started=0,attempt=1")
    f.tick()
    assert app.get("/jobs/" + j).json()["state"] == "dead_letter"
    assert app.post("/jobs/" + j + "/retry").is_success
    f.tick()
    assert app.get("/stats").json()["completed"] == 1


def test_flows(app):
    a = dict(id="a", job=dict(name="fail", kind="demo", params={"fail": 1}, retries=0))
    b = dict(id="b", job=job, needs=["a"])
    assert (
        app.post("/flows", json=dict(nodes=[a | dict(needs=["b"]), b])).status_code
        == 422
    )
    fid = app.post("/flows", json=dict(nodes=[a, b])).json()["id"]
    assert app.post("/flows/" + fid + "/cancel").is_success
    app.post(
        "/flows", json=dict(nodes=[a, b, b | dict(id="c", when="failure")])
    ).raise_for_status()
    for _ in range(3):
        f.tick()
    flow = app.get("/flows").json()[0]
    assert [n["state"] for n in flow["nodes"]] == [
        "dead_letter",
        "skipped",
        "completed",
    ]


def test_cron(app):
    s = dict(cron="*/2 * * * *", zone="Asia/Kolkata")
    assert len(app.get("/schedules/preview", params=s).json()["due"]) == 5
    assert app.get("/schedules/preview?cron=bad").status_code == 422
    path = "/schedules/" + app.post("/schedules", json=s | dict(job=job)).json()["id"]
    assert app.put(path, json=s | dict(job=job)).is_success
    assert app.post(path).json()["paused"]
    assert not app.post(path).json()["paused"]
    with f.db.begin() as c:
        f.sql(c, "update schedules set due=0")
    f.tick()
    f.tick()
    assert app.get("/schedules").json()[0]["runs"] == 1
    assert app.get(path + "/history").json()[0]["state"] == "completed"


def test_handlers():
    buf = io.BytesIO()
    Image.new("RGB", (140, 60)).save(buf, "PNG")
    p = dict(
        text="a,b\n1,2",
        file=base64.b64encode(buf.getvalue()),
        values=[1, 2, 3],
        data={"a": 3},
    )
    for k in [
        "json",
        "batch",
        "aggregate",
        "csv",
        "report",
        "checksum",
        "pdf",
        "thumbnail",
    ]:
        assert run(k, p, 1)
    with pytest.raises(ValueError):
        run("csv", dict(text="a,b\n1"), 1)
    with pytest.raises(ValueError):
        run("unknown", {}, 1)


def test_preferences_audit_and_limits(app, monkeypatch):
    assert app.get("/capabilities").json()["register"]
    p = {"notify": True, "theme": "light"}
    assert app.put("/preferences", json=p).json() == p
    assert app.get("/me").json()["preferences"] == p
    assert app.get("/audit").status_code == 403
    key = app.post("/keys?label=qa").json()["token"]
    assert (
        app.post(
            "/keys?label=nested", headers={"Authorization": "Bearer " + key}
        ).status_code
        == 403
    )
    with f.db.begin() as c:
        f.sql(c, "update users set role='admin'")
    assert app.post("/queues/default?paused=true").is_success
    assert app.post("/queues/default?paused=false").is_success
    assert app.get("/audit").json()[0]["action"] == "queue.resume"
    monkeypatch.setenv("MAX_PENDING", "1")
    a = app.post("/jobs", json=job | dict(key="one")).json()
    assert app.post("/jobs", json=job | dict(key="one")).json()["id"] == a["id"]
    assert app.post("/jobs", json=job).status_code == 429
    monkeypatch.setattr(f.ops, "production", True)
    assert (
        app.post(
            "/jobs", json=job, headers={"Origin": "https://invalid.example"}
        ).status_code
        == 403
    )
    monkeypatch.setattr(f.ops, "registration", False)
    assert (
        app.post(
            "/register",
            json={"email": "foo@bar.invalid", "password": "test-only-password"},
        ).status_code
        == 403
    )


def test_bound_graph(app):
    a = dict(
        id="a",
        job=dict(kind="batch", name="group", params={"values": list(range(1, 13))}),
    )
    b = dict(
        id="b",
        job=dict(kind="aggregate", name="summary", params={"values": [0]}),
        needs=["a"],
        bindings={"values": {"node": "a", "field": ""}},
    )
    assert (
        app.post("/flows", json={"nodes": [a, b | dict(needs=[])]}).status_code == 422
    )
    assert app.post("/flows", json={"nodes": [a, b]}).is_success
    for _ in range(3):
        f.tick()
    flow = app.get("/flows").json()[0]
    assert flow["state"] == "completed"
    result = app.get("/jobs/" + flow["nodes"][1]["job"]).json()["output"]
    assert result == dict(total=78, mean=39, count=2)
    b["bindings"]["values"]["field"] = "absent"
    app.post("/flows", json={"nodes": [a, b]}).raise_for_status()
    for _ in range(3):
        f.tick()
    failed = app.get("/flows").json()[0]
    assert failed["state"] == "failed" and failed["nodes"][1]["error"]


def test_retention_and_telemetry(app):
    from retention import clean

    class Sender:
        hostname = "test-worker"

    f.beat(Sender())
    f.beat(Sender())
    assert len(app.get("/workers/history").json()) == 2
    for i in range(3):
        app.post(
            "/jobs", json=job | dict(priority=i, name="query " + str(i))
        ).raise_for_status()
    assert app.get("/jobs?q=QUERY&sort=priority&offset=1").json()[0]["priority"] == 1
    assert not app.get("/jobs?state=completed").json()
    f.tick()
    assert sum(r["count"] for r in app.get("/stats").json()["histogram"]) == 3
    with f.db.begin() as c:
        f.sql(c, "update jobs set finished=1")
        f.sql(c, "update heartbeats set ts=ts-900000")
        assert clean(c)["jobs"] == 3
        assert clean(c, True)["heartbeats"] == 2
        assert clean(c)["jobs"] == 0
        with pytest.raises(ValueError):
            clean(c, days=1)


def test_publish_error_releases_reservation(app, monkeypatch):
    j = app.post("/jobs", json=job).json()["id"]

    def offline(**kwargs):
        raise ConnectionError("test outage")

    monkeypatch.setattr(f.execute, "apply_async", offline)
    with pytest.raises(ConnectionError):
        f.tick()
    with f.db.begin() as c:
        assert (
            f.one(c, "select available from outbox where job=:j", j=j).available
            < f.now() + 3
        )
    assert app.get("/jobs/" + j).json()["state"] == "queued"


def test_export_and_disabled_template(app, monkeypatch):
    import json

    data = {"cron": "*/2 * * * *", "job": {"kind": "demo", "name": "demo"}}
    app.post("/schedules", json=data).raise_for_status()
    with f.db.begin() as c:
        f.sql(c, "update schedules set due=0")
    monkeypatch.setattr(f.ops, "lab", False)
    app.post("/jobs", json=job).raise_for_status()
    f.tick()
    assert app.get("/schedules").json()[0]["paused"]
    rows = [json.loads(line) for line in app.get("/export").text.splitlines()]
    assert len(rows) == 1 and rows[0]["state"] == "completed"
    assert "params" not in rows[0]


def test_readiness(app, monkeypatch):
    assert app.get("/ready").status_code == 503
    with f.db.begin() as c:
        f.sql(c, "insert into dispatch_clock values(1,:t)", t=f.now())
        f.sql(c, "insert into workers values('worker',:t,:t)", t=f.now())
    assert app.get("/ready").json()["ok"] is True
    with f.db.begin() as c:
        f.sql(c, "update workers set last_seen=0")
    assert app.get("/ready").status_code == 503
    with f.db.begin() as c:
        f.sql(c, "update workers set last_seen=:t", t=f.now())
        f.sql(c, "update dispatch_clock set ts=0")
    assert app.get("/ready").status_code == 503
    with f.db.begin() as c:
        f.sql(c, "update dispatch_clock set ts=:t", t=f.now())
    monkeypatch.setattr(f.limit, "ping", lambda: False)
    assert app.get("/ready").status_code == 503
