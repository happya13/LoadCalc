"""Exercise the shared workbench in a fresh, local Chromium profile."""
import os

from playwright.sync_api import expect, sync_playwright


def check(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(10000)
    url = os.getenv("LOADCALC_URL", "http://127.0.0.1:4173/")
    requests = []
    page.on("request", lambda request: requests.append(request.url))
    page.goto(url, wait_until="domcontentloaded", timeout=30000)
    assert all(path.startswith(url) for path in requests), requests

    def view(name):
        page.locator(f'[data-view="{name}"]').first.click()

    def action(name):
        page.locator(f'[data-action="{name}"]').first.click()

    page.fill("#f-name", "江北泵站 <1>")
    expect(page.locator(".project-strip h2")).to_have_text("江北泵站 <1>")
    page.fill("#f-targetLoad", "60")
    expect(page.locator("#planning-value")).to_contain_text("234.69")
    page.fill("#f-voltage", "")
    for target in ("guide", "library"):
        view(target)
        assert page.locator("#conditions-form").count() == 0
        view("project")
        assert page.input_value("#f-voltage") == ""
        assert page.input_value("#f-name") == "江北泵站 <1>"
    view("report")
    expect(page.locator("#page-error")).to_be_visible()
    page.fill("#f-voltage", "380")
    view("report")
    assert "✓" not in page.inner_text(".workflow")
    view("sequence")
    page.select_option("[data-move-load=l3]", "1")
    expect(page.locator("#toast")).to_contain_text("启动峰值")
    page.evaluate("window.scrollTo(0, 420)")
    before = page.evaluate("scrollY")
    assert before > 0
    # Click the visible sticky header without automation scrolling its parent.
    box = page.locator(".brand-header [data-view=guide]").bounding_box()
    page.mouse.click(box["x"] + 8, box["y"] + 8)
    page.locator(".tool-context button").click()
    assert abs(page.evaluate("scrollY") - before) <= 1
    view("loads")
    page.fill("#load-search", "消防")
    view("network")
    view("project")
    expect(page.locator("#load-search")).to_have_value("消防")
    assert page.evaluate("document.activeElement.id") == "page"
    page.go_back()
    expect(page.locator(".net-config")).to_be_visible()
    page.go_forward()
    expect(page.locator("#load-search")).to_have_value("消防")
    action("add-load")
    direct = page.inner_text("#method-preview")
    assert page.input_value("#f-start") == "direct" and "115.09" in direct
    action("close-modal")
    action("templates")
    page.locator('[data-action="builtin-template"][data-type="motor"]').click()
    assert page.input_value("#f-start") == "direct" and page.inner_text("#method-preview") == direct
    page.click('#load-form [type=submit]')
    expect(page.locator('#toast')).to_contain_text("应用")
    expect(page.locator('.save-state')).to_contain_text("草稿已备份")
    action("save")
    expect(page.locator('.save-state')).to_contain_text("已保存")
    page.locator('.project-files > summary').click()
    with page.expect_download() as downloaded:
        action("export")
    assert downloaded.value.suggested_filename.endswith(".json")
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale="zh-CN"))
            print("Workbench workflow passed.")
        finally:
            browser.close()
