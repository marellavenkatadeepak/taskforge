"""Opt-in local worker failure experiment. Only run in a disposable Compose project."""

import os, subprocess, time
from bench import session


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def drill():
    if (
        os.getenv("LAB") != "1"
        or os.getenv("DOCKER_HOST")
        or docker("context", "show") not in ("desktop-linux", "default")
    ):
        raise RuntimeError("Use local Docker Desktop with LAB=1, no DOCKER_HOST")
    c = session()
    ids = docker("compose", "-p", "taskforge", "ps", "-q", "worker").splitlines()
    if len(ids) < 2:
        raise RuntimeError("Need two or more workers")
    hosts = {
        "celery@" + docker("inspect", "-f", "{{.Config.Hostname}}", i): i for i in ids
    }
    j = (
        c.post(
            "/jobs",
            json=dict(
                name="Recovery drill",
                kind="demo",
                params={"seconds": 8},
                timeout=30,
                retries=2,
            ),
        )
        .raise_for_status()
        .json()["id"]
    )

    def status():
        return c.get("/jobs/" + j).raise_for_status().json()

    for _ in range(80):
        r = status()
        if r["state"] == "running":
            break
        time.sleep(0.1)
    target = hosts[r["worker"]]
    start = time.monotonic()
    try:
        docker("kill", target)
        while time.monotonic() - start < 75:
            r = status()
            if r["finished"]:
                break
            time.sleep(0.25)
        print(
            r["state"], r["attempt"], round(time.monotonic() - start, 2), r["attempts"]
        )
        assert r["state"] == "completed" and r["attempt"] == 2
    finally:
        docker("start", target)


if __name__ == "__main__":
    drill()
