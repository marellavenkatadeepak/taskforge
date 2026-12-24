from playwright.sync_api import sync_playwright
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import threading, sys

"""Assemble only public assets and exercise the browser sandbox."""
from pathlib import Path
import os, shutil, subprocess, tempfile

if len(sys.argv) == 1:
    with tempfile.TemporaryDirectory(dir=".") as staging:
        out = Path(staging)
        for name in ("index.html", "worker.js", "sandbox.js", "icon.svg"):
            shutil.copyfile(Path("site") / name, out / name)
        for name in ("dashboard.png", "mobile.png"):
            shutil.copyfile(name, out / name)
        sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        (out / "revision.txt").write_text(sha + "\n", encoding="ascii")
        out.rename("dist")

server = ThreadingHTTPServer(
    ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory="dist")
)
threading.Thread(target=server.serve_forever, daemon=True).start()
url = sys.argv[1] if len(sys.argv) > 1 else f"http://127.0.0.1:{server.server_port}/"
with sync_playwright() as p:
    b = p.chromium.launch(channel=os.getenv("CHANNEL"))
    for width in [390, 1440]:
        page = b.new_page(viewport={"width": width, "height": 900})
        page.set_default_timeout(9000)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        assert page.goto(url, wait_until="networkidle").status == 200
        page.locator("#input").fill("worker test worker demo")
        page.locator("#run button").click()
        page.get_by_text("4 words · 3 distinct", exact=False).wait_for()
        assert "Worker 3" in page.locator("#result").inner_text()

        page.locator("#kind").select_option("sum")
        page.locator("#pool").select_option("5")
        page.locator("#input").fill("1, 2, 3, 4, 5")
        page.locator("#run button").click()
        page.get_by_text("Sum 15 · Mean 3", exact=False).wait_for()
        assert "Worker 5" in page.locator("#result").inner_text()
        page.locator("#input").fill("bad input")
        page.locator("#run button").click()
        assert "finite numbers" in page.locator("#result").inner_text()
        assert "79.93" in page.locator("#cards").inner_text()
        page.get_by_role("button", name="1 worker").click()
        assert "53.46" in page.locator("#cards").inner_text()
        page.get_by_role("button", name="Outbox").click()
        assert "scheduler" in page.locator("#detail").inner_text()
        page.get_by_role("button", name="Mobile").click()
        page.wait_for_function("document.querySelector('#shot').naturalWidth===390")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert not errors, errors
        print(width, "pass", url)
    b.close()
server.shutdown()
