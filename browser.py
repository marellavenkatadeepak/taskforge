import os

from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(channel=os.getenv("CHANNEL"))
    page = browser.new_page(viewport={"width": 1440, "height": 960})
    page.on("pageerror", lambda e: print(str(e)))
    page.goto("http://127.0.0.1:3123")
    page.get_by_text("Try demo").click()
    page.get_by_text("Recent jobs").first.wait_for()
    page.wait_for_timeout(5000)
    page.screenshot(path="dashboard.png", full_page=True)
    page.get_by_text("New job").first.click()
    page.get_by_placeholder("Job name").fill("Browser verification")
    page.get_by_text("Submit job").click()
    page.get_by_text("Browser verification").first.click()
    page.get_by_text("Job details").first.wait_for()
    page.keyboard.press("Escape")
    for name in [
        "Workers",
        "Queues",
        "Workflows",
        "Scheduler",
        "Analytics",
        "Topology",
        "Settings",
        "Overview",
    ]:
        page.get_by_role("button", name=name, exact=True).first.click()
        page.wait_for_timeout(300)
        page.get_by_role("heading", name=name, exact=True).first.wait_for()
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(500)
    page.screenshot(path="mobile.png", full_page=True)
    assert page.evaluate("document.documentElement.scrollWidth<=390")
    browser.close()
