"""Run only in the disposable taskforge-reconnect project with Docker Desktop."""

import os, subprocess, time, secrets
import httpx
from concurrent.futures import ThreadPoolExecutor


def compose(*args):
    return subprocess.run(
        [
            "docker",
            "compose",
            "-p",
            "taskforge-reconnect",
            "-f",
            "compose.yaml",
            "-f",
            "reconnect.yaml",
            *args,
        ],
        check=True,
    )


def experiment():
    if (
        os.environ.get("LAB") != "1"
        or os.getenv("DOCKER_HOST")
        or subprocess.check_output(["docker", "context", "show"], text=True).strip()
        not in ("default", "desktop-linux")
    ):
        raise RuntimeError("Requires an isolated local Docker context and LAB=1")
    compose("up", "-d", "--wait", "--no-build", "api", "worker", "scheduler")
    c = httpx.Client(base_url="http://127.0.0.1:18123", timeout=20, trust_env=False)
    a = {
        "email": secrets.token_hex(10) + "@test.invalid",
        "password": secrets.token_hex(18),
    }
    for path in ("register", "login"):
        c.post("/" + path, json=a).raise_for_status()

    def send(i):
        return (
            c.post(
                "/jobs",
                json={
                    "kind": "text",
                    "name": f"outage-{i}",
                    "params": {"text": "broker outage test"},
                    "key": str(i),
                },
            )
            .raise_for_status()
            .json()["id"]
        )

    ids = []
    try:
        with ThreadPoolExecutor(6) as pool:
            ids.extend(pool.map(send, range(30)))
            compose("stop", "broker")
            ids.extend(pool.map(send, range(30, 80)))
            offline = c.get("/stats").raise_for_status().json()
            assert offline["total"] == 80 and offline["completed"] <= 30
            print("Offline accepted", offline["total"] - 30, flush=True)
    finally:
        compose("start", "broker")
    start = time.monotonic()
    ids.extend(map(send, range(80, 100)))
    for _ in range(240):
        s = c.get("/stats").raise_for_status().json()
        if s["completed"] == 100:
            break
        time.sleep(0.5)
    assert s["completed"] == 100 and len(set(ids)) == 100, s
    rows = c.get("/jobs").raise_for_status().json()
    assert {j["id"] for j in rows} == set(ids)
    assert c.get("/jobs/" + ids[60]).json()["output"]["words"] == 3
    print(
        "Completed",
        s["completed"],
        "dead letters",
        s["failed"],
        "seconds after broker start",
        round(time.monotonic() - start, 2),
        "attempts",
        sum(r["attempt"] for r in rows),
    )


if __name__ == "__main__":
    experiment()
