"""Run against a disposable local Compose instance."""

import json
import secrets
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import httpx


def session():
    c = httpx.Client(base_url="http://127.0.0.1:8123", timeout=45, trust_env=False)
    a = dict(
        email=secrets.token_hex(8) + "@test.invalid", password=secrets.token_hex(16)
    )
    for path in ("register", "login"):
        c.post("/" + path, json=a).raise_for_status()
    return c


def benchmark(n):
    c = session()

    def send(i):
        return (
            c.post(
                "/jobs",
                json=dict(
                    name=f"Analysis {i}",
                    kind="text",
                    params={"text": "worker ready worker"},
                    key=str(i),
                ),
            )
            .raise_for_status()
            .json()["id"]
        )

    t = time.perf_counter()
    with ThreadPoolExecutor(8) as pool:
        ids = list(pool.map(send, range(n)))
    while time.perf_counter() - t < 240:
        stats = c.get("/stats").raise_for_status().json()
        if stats["completed"] + stats["failed"] == n:
            break
        time.sleep(0.1)
    elapsed = time.perf_counter() - t
    rows = sum(
        [
            c.get(f"/jobs?offset={i}").raise_for_status().json()
            for i in range(0, n, 100)
        ],
        [],
    )
    assert set(ids) == {r["id"] for r in rows}
    sample = c.get("/jobs/" + ids[0]).raise_for_status().json()
    assert sample["output"]["words"] == 3, sample
    delays = sorted((r["finished"] - r["created"]) * 1000 for r in rows)
    print(
        json.dumps(
            dict(
                n=n,
                seconds=elapsed,
                workers=sorted(set(r["worker"] for r in rows)),
                success=stats["completed"] / n,
                per_second=stats["completed"] / elapsed,
                mean_ms=statistics.mean(delays),
                wait_ms=stats["wait"] * 1000,
                **{f"p{x}_ms": delays[(n * x + 99) // 100 - 1] for x in (50, 95, 99)},
            )
        )
    )


if __name__ == "__main__":
    benchmark(int(sys.argv[1]))
