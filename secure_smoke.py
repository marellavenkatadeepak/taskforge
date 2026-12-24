"""Isolated localhost staging probe, never target a production volume."""

import secrets, ssl, subprocess, sys, time
import httpx

cmd = ["docker", "compose", "--env-file", sys.argv[1], "-f", "compose.secure.yaml"]


def execute(service, *args, data=None):
    return subprocess.run(
        cmd + ["exec", "-T", service, *args],
        input=data,
        text=True,
        capture_output=True,
        check=True,
    ).stdout


root = execute("gateway", "cat", "/data/caddy/pki/authorities/local/root.crt")
tls = ssl.create_default_context(cadata=root)
email = "stage-" + secrets.token_hex(6) + "@local.invalid"
password = secrets.token_urlsafe(24)
payload = {"email": email, "password": password}
execute(
    "db",
    "psql",
    "-U",
    "forge",
    "-v",
    "ON_ERROR_STOP=1",
    data="insert into users(email,password) values('"
    + email
    + "','"
    + execute(
        "api",
        "python",
        "-c",
        "import sys,argon2;print(argon2.PasswordHasher().hash(sys.stdin.read()))",
        data=password,
    ).strip()
    + "');",
)
with httpx.Client(
    base_url="https://localhost:8443", verify=tls, trust_env=False, timeout=20
) as client:
    client.get("/").raise_for_status()
    assert client.get("/api/capabilities").json() == {"register": False, "lab": False}
    assert client.post("/api/register", json=payload).status_code in (403, 404)
    assert client.get("/api/metrics").status_code == 404
    login = client.post("/api/login", json=payload).raise_for_status()
    assert "token" not in login.json()
    assert all(
        k in login.headers["set-cookie"].lower()
        for k in ["secure", "httponly", "samesite=strict"]
    )
    assert (
        client.post("/api/jobs", json={"kind": "demo", "name": "denied"}).status_code
        == 422
    )
    j = (
        client.post(
            "/api/jobs",
            json={
                "kind": "text",
                "name": "staging",
                "params": {"text": "secure staging check"},
            },
        )
        .raise_for_status()
        .json()["id"]
    )
    for _ in range(60):
        result = client.get("/api/jobs/" + j).raise_for_status().json()
        if result["finished"]:
            break
        time.sleep(0.5)
    assert result["output"]["words"] == 3
    assert client.get("/api/audit").status_code == 403
    client.post("/api/logout", json={}).raise_for_status()
    assert client.get("/api/jobs").status_code == 401
    print(
        "HTTPS verified, restricted routes checked, real worker result verified, logout passed"
    )
