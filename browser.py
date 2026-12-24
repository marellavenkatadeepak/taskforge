"""Run against the isolated local Compose demo. Creates one disposable account."""

import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.getenv("CHANNEL"))
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    output = Path(os.environ.get("CAPTURE_DIR", "."))
    output.mkdir(parents=True, exist_ok=True)
    page.set_default_timeout(30000)
    expect.set_options(timeout=30000)

    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    def visit(name):
        page.locator("aside").get_by_role("button", name=name, exact=True).click()
        expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()

    def capture(filename):
        page.wait_for_timeout(450)
        page.screenshot(path=output / filename, full_page=True, animations="disabled")

    page.goto("http://127.0.0.1:3123")
    button("Redis").click()
    expect(page.get_by_text("Celery sends the job ID", exact=False)).to_be_visible()
    button("Try demo").click()
    page.get_by_text("Recent jobs").first.wait_for()
    expect(page.locator("tbody .completed")).to_have_count(6)
    capture("dashboard.png")
    button("New job").click()
    page.get_by_placeholder("Job name").fill("Browser verification")
    button("Submit job").click()
    button("Browser verification").click()
    expect(page.get_by_role("dialog", name="Job details")).to_be_visible()
    expect(page.locator(".timeline .completed")).to_be_visible()
    page.keyboard.press("Escape")
    page.get_by_label("Search all jobs").fill("Browser verification")
    page.get_by_label("Filter by state").select_option("completed")
    page.get_by_label("Sort by").select_option("Priority")
    expect(page.locator("tbody tr")).to_have_count(1)
    expect(button("Browser verification")).to_be_visible()
    visit("Workers")
    expect(page.get_by_text("Heartbeat history")).to_be_visible()
    visit("Queues")
    visit("Workflows")
    expect(page.get_by_label("Edit step")).to_have_value("2")
    button("Run workflow").click()
    expect(page.locator(".run").first.locator("progress")).to_have_attribute(
        "value", "2"
    )
    page.locator(".run").first.locator("button.completed").last.click()
    expect(
        page.get_by_role("dialog").get_by_text('"total": 78', exact=False)
    ).to_be_visible()
    page.keyboard.press("Escape")
    visit("Scheduler")
    button("Create schedule").click()
    button("Preview next five").click()
    expect(page.get_by_text("Local time ·", exact=False)).to_be_visible()
    page.keyboard.press("Escape")
    visit("Analytics")
    expect(page.get_by_text("Capacity signals")).to_be_visible()
    visit("Topology")
    expect(page.locator(".transitions button").first).to_be_visible()
    visit("Settings")
    notify = page.get_by_role(
        "checkbox", name="Show in-app completion and failure alerts"
    )
    notify.click()
    expect(notify).to_be_checked()
    page.get_by_role("combobox", name="Theme", exact=True).select_option("light")
    expect(page.locator(".shell")).to_have_class("light shell")
    page.reload()
    expect(page.locator(".shell")).to_have_class("light shell")
    visit("Settings")
    expect(notify).to_be_checked()
    page.get_by_role("combobox", name="Theme", exact=True).select_option("dark")
    expect(page.locator(".shell")).to_have_class("shell")
    if button("Failure lab").count():
        visit("Failure lab")
        button("Fail once").click()
        page.get_by_role("button", name="Lab · Retry ↗").click()
        expect(page.locator(".timeline .retrying")).to_be_visible()
        expect(page.locator(".timeline .completed")).to_be_visible()
        page.keyboard.press("Escape")
    visit("Overview")
    page.set_viewport_size({"width": 390, "height": 844})
    capture("mobile.png")
    assert page.evaluate("document.documentElement.scrollWidth<=390")
    for name in ("Topology", "Workflows", "Settings"):
        visit(name)
        assert page.evaluate("document.documentElement.scrollWidth<=390"), name
    browser.close()
    assert not errors, errors
    print("TaskForge browser checks passed")

