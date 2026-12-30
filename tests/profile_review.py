"""Review independent cycle inputs in a fresh browser against the local site."""
import json
import os

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action


def check(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get("LOADCALC_URL", "http://127.0.0.1:4173/"))

    def view(name):
        page.locator(f'[data-view="{name}"]').first.click()

    def submit():
        page.click("#sim-form [type=submit]")
        expect(page.locator("#modal")).to_be_hidden()
        page.wait_for_selector(".sim-metrics")

    def export_profile():
        with page.expect_download() as file:
            click_action(page, "export")
        data = json.loads(file.value.path().read_text(encoding="utf8"))
        if page.locator("details.project-files[open]").count():
            page.click("details.project-files summary")
        return data["project"]["timeSeries"]["profiles"][0]

    def edit_recharge(kw):
        view("loads")
        page.click('[data-action="edit-load"][data-id="l5"]')
        page.fill("#f-rechargeKw", str(kw))
        page.click("#load-form [type=submit]")
        expect(page.locator("#modal")).to_be_hidden()
        page.click(".cycle-alert")
        page.wait_for_selector("#sim-meter table")
        expect(page.locator("#sim-meter")).to_contain_text("meter.csv")

    view("simulation")
    expect(page.locator("#sim-page .sim-basis")).to_contain_text("恒定推算")
    expect(page.locator(".sim-loads")).to_contain_text("跟随稳态")
    edit = page.locator('[data-action="sim-edit"][data-id="l5"]')
    pending = page.locator("#sim-page .sim-review")
    edit.click()
    expect(page.locator("#sim-form .sim-basis")).to_contain_text("按稳态贡献预填")
    page.fill('#sim-form [name="offset"]', "10")
    page.click('[data-action="sim-add"]')
    page.locator('#sim-form [name="name"]').last.fill("实测待机")
    page.locator('#sim-form [name="kw"]').last.fill("1.25")
    submit()
    original = export_profile()
    assert original["states"][0]["kw"] == 25.26315789
    page.locator("#sim-file").set_input_files({
        "name": "meter.csv", "mimeType": "text/csv", "buffer": b"start_s,kw\n0,120\n900,125\n"
    })
    page.wait_for_selector("#sim-meter table")

    # Keep accepts the new comparison basis without changing any measured state.
    edit_recharge(10)
    expect(pending).to_contain_text("25.263158 → 35.263158")
    page.click('[data-action="sim-jump-review"]')
    expect(pending).to_be_focused()
    page.click('[data-action="sim-keep"]')
    expect(pending).to_have_count(0)
    expect(page.locator('[data-action="sim-jump-review"]')).to_have_count(0)
    assert export_profile() == original

    # A reset edits only a draft. Cancellation cannot acknowledge the change.
    edit_recharge(12)
    expect(pending).to_contain_text("35.263158 → 37.263158")
    edit.click()
    page.click('[data-action="sim-steady"][data-index="0"]')
    expect(page.locator('#sim-form [name="kw"]').first).to_have_value("37.26315789")
    page.click('#modal [data-action="close-modal"]')
    expect(pending).to_have_count(1)
    assert export_profile() == original
    edit.click()
    page.click('[data-action="sim-steady"][data-index="0"]')
    submit()
    page.wait_for_selector("#sim-meter table")
    expect(page.locator("#sim-meter")).to_contain_text("meter.csv")
    expect(pending).to_have_count(0)
    original["states"][0]["kw"] = 37.26315789
    assert export_profile() == original

    # Two explicit sources remain selectable even if Kp and Kq are different.
    view("network")
    page.click('[data-action="net-node"][data-id="root"]')
    page.fill("#net-kp", "50")
    page.click("#net-form [type=submit]")
    page.click(".cycle-alert")
    page.click('[data-action="sim-edit"][data-id="l1"]')
    expect(page.locator('#sim-form [name="kw"]')).to_have_value("12")
    page.click('[data-action="sim-local"]')
    expect(page.locator('#sim-form [name="kw"]')).to_have_value("24")
    expect(page.locator('#sim-form [name="pf"]')).to_have_value("0.95")
    page.set_viewport_size({"width": 320, "height": 800})
    assert page.evaluate("document.querySelector('#modal').scrollWidth <= document.querySelector('#modal').clientWidth")
    page.click('#modal [data-action="close-modal"]')
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    # Out-of-range displacement PF must not be silently clamped to 0.1.
    view("network")
    page.click('[data-action="net-node"][data-id="root"]')
    page.fill("#net-kp", "1")
    page.click("#net-form [type=submit]")
    page.click(".cycle-alert")
    page.click('[data-action="sim-edit"][data-id="l1"]')
    expect(page.locator("#sim-form .sim-warning")).to_be_visible()
    expect(page.locator('#sim-form [name="pf"]')).to_have_value("")
    expect(page.locator('[data-action="sim-steady"]')).to_have_count(0)
    page.click('[data-action="sim-local"]')
    expect(page.locator('#sim-form [name="pf"]')).to_have_value("0.95")
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale="zh-CN"))
            print("Independent cycle review passed.")
        finally:
            browser.close()
