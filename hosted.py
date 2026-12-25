"""Run TaskForge on a single, small Docker web instance."""

import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit


def main():
    if os.getenv("FORGE_COMPACT") != "1":
        os.execvp("uvicorn", ["uvicorn", "forge:api", "--host", "0.0.0.0"])
    origin = os.environ.get("RENDER_EXTERNAL_URL") or os.environ["PUBLIC_ORIGIN"]
    uri = Path("/etc/secrets/taskforge-db").read_text().strip()
    if urlsplit(uri).username != "forge_runtime" or "sslmode=verify-full" not in uri:
        raise ValueError("Expected a restricted TLS connection")
    os.environ.update(
        DATABASE_URL=uri,
        FORGE_ENV="production",
        LAB="0",
        PUBLIC_ORIGIN=origin,
        MAX_PENDING="30",
        BROKER="redis://127.0.0.1:6379/0",
    )
    children = []

    def start(*args):
        children.append(subprocess.Popen(args, start_new_session=True))

    def stop(*args):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    try:
        start(
            "redis-server",
            "--bind",
            "127.0.0.1",
            "--save",
            "",
            "--appendonly",
            "no",
            "--maxmemory",
            "24mb",
            "--maxmemory-policy",
            "noeviction",
            "--dir",
            "/tmp",
        )
        import redis

        client = redis.Redis(socket_connect_timeout=1, socket_timeout=1)
        for _ in range(40):
            try:
                if client.ping():
                    break
            except redis.RedisError:
                time.sleep(0.1)
        else:
            raise RuntimeError("Local broker did not start")
        start(
            "celery",
            "-A",
            "forge:cel",
            "worker",
            "-Q",
            "fast,default,batch",
            "-c",
            "1",
            "--without-gossip",
            "--without-mingle",
            "--max-tasks-per-child=100",
            "--loglevel=WARNING",
        )
        start(sys.executable, "forge.py", "tick")
        start(
            "uvicorn",
            "forge:api",
            "--host",
            "0.0.0.0",
            "--port",
            os.getenv("PORT", "10000"),
            "--no-proxy-headers",
            "--no-access-log",
        )
        while all(p.poll() is None for p in children):
            time.sleep(1)
        raise RuntimeError("A required service exited")
    finally:
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        for p in reversed(children):
            if p.poll() is None:
                p.terminate()
                try:
                    p.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    os.killpg(p.pid, signal.SIGKILL)


if __name__ == "__main__":
    main()
