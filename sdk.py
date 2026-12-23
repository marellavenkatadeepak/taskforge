"""Small synchronous TaskForge API client."""

import httpx, time


class TaskForge:
    def __init__(self, url="http://127.0.0.1:8123", key=None):
        self.http = httpx.Client(
            base_url=url,
            timeout=20,
            headers={"Authorization": f"Bearer {key}"} if key else {},
        )

    def call(self, path, data=None):
        return (
            self.http.request("POST" if data is not None else "GET", path, json=data)
            .raise_for_status()
            .json()
        )

    def login(self, email, password):
        self.call("/login", dict(email=email, password=password))

    def submit(self, **job):
        return self.call("/jobs", job)["id"]

    def status(self, j):
        return self.call("/jobs/" + j)

    def cancel(self, j):
        return self.call("/jobs/" + j + "/cancel", {})

    def result(self, j, timeout=60):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            r = self.status(j)
            if r["state"] == "completed":
                return r["output"]
            if r["finished"]:
                raise RuntimeError(r["error"] or r["state"])
            time.sleep(0.5)
        raise TimeoutError(j)

    def schedule(self, cron, job, zone="UTC"):
        return self.call("/schedules", dict(cron=cron, job=job, zone=zone))

    def close(self):
        self.http.close()
