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
            for path in ("schema.sql", "advanced.sql"):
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
