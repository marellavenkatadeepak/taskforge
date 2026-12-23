import time

from bench import session


def smoke():
    c = session()

    def post(path, **data):
        return c.post("/" + path, json=data).raise_for_status().json()

    def wait(path, ready):
        for _ in range(90):
            row = c.get("/" + path).raise_for_status().json()
            if ready(row):
                return row
            time.sleep(0.5)
        raise RuntimeError(row)

    a = dict(name="retry", kind="demo", params={"fail": 1})
    j = post("jobs", **a, key="unique")["id"]
    assert j == post("jobs", **a, key="unique")["id"]
    assert session().get("/jobs/" + j).status_code == 404
    fail = post("jobs", **a, retries=0)["id"]
    timeout = post(
        "jobs", kind="demo", name="Timeout", params={"seconds": 5}, timeout=1, retries=0
    )["id"]
    scheduled = post("jobs", **a, scheduled="2099-01-01T00:00:00Z")["id"]
    post("jobs/" + scheduled + "/cancel")
    assert c.get("/jobs/" + scheduled).json()["state"] == "cancelled"

    def node(i, *deps):
        return dict(
            id=i,
            needs=deps,
            job=dict(name=i, kind="text", params={"text": "hello world"}),
        )

    post(
        "flows", nodes=[node("a"), node("b", "a"), node("c", "a"), node("d", "b", "c")]
    )
    assert c.post("/flows", json={"nodes": [node("x", "x")]}).status_code == 422
    print(wait("flows", lambda x: x[0]["state"] == "completed"))
    assert wait("jobs/" + j, lambda x: x["state"] == "completed")["attempt"] == 2
    for job in (fail, timeout):
        print(wait("jobs/" + job, lambda x: x["state"] == "dead_letter")["error"])
    print("Smoke passed")


if __name__ == "__main__":
    smoke()
