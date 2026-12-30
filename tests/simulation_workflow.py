"""Run against the complete or standalone site in a clean browser profile."""
import csv
import io
import json
import os
from workbench_actions import click_action

from playwright.sync_api import sync_playwright


def check(page):
    failures = []
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get("LOADCALC_URL", "http://127.0.0.1:4173/"), wait_until="domcontentloaded")

    def click(action):
        click_action(page, action)

    def simulation():
        page.locator('[data-view="simulation"]').first.click()
        page.wait_for_selector(".sim-metrics")
        assert not page.locator("#sim-page > .sim-tail").count()

    def download(action):
        with page.expect_download() as dl:
            click(action)
        return dl.value.path().read_text(encoding="utf-8-sig")

    def export_project():
        data = json.loads(download("export"))
        assert data["version"] == data["project"]["version"] == 1
        return data

    def meter(text):
        page.locator("#sim-file").set_input_files({
            "name": "meter.csv", "mimeType": "text/csv", "buffer": text.encode()
        })

    def submit():
        page.click("#sim-form [type=submit]")
        assert not page.is_visible("#modal"), page.inner_text("#modal-error")
        page.wait_for_selector(".sim-metrics")

    simulation()
    assert not page.locator('[data-action="sim-clear"]').count()
    click("sim-settings")
    assert "清除实测读数" not in page.inner_text("#sim-form")
    click("close-modal")
    assert "timeSeries" not in export_project()["project"]
    click("time-example")
    click("confirm")
    page.wait_for_selector(".sim-metrics")
    assert "796.22" in page.inner_text("#sim-summary")
    assert "131.32" in page.inner_text("#sim-summary")
    assert page.input_value(".sim-range") == "2"
    page.locator(".sim-range").press("Home")
    assert "00:00:00" in page.inner_text(".sim-readout")
    click("sim-example-readings")
    page.wait_for_selector("#sim-meter table")
    assert page.locator(".sim-key.sim-reading").bounding_box()["height"] >= 14
    assert "4.8 %" in page.inner_text("#sim-meter")
    assert "1.24 %" in page.inner_text("#sim-meter")
    click("sim-settings")
    assert "清除实测读数" in page.inner_text("#sim-form")
    click("close-modal")
    rows = list(csv.DictReader(io.StringIO(download("sim-export"))))
    assert len(rows) == 32 and rows[21]["split"] == "training" and rows[22]["split"] == "validation"
    assert rows[0]["adjusted_kw"] and rows[0]["measured_kw"]
    assert download("sim-template").splitlines()[:3] == ["start_s,kw", "0,", "900,"]
    # Returning to a cached simulation must not restore a discarded comparison.
    page.locator('[data-view="network"]').first.click()
    page.select_option("#f-activeCase", "maintenance")
    page.select_option("#f-activeCase", "production")
    simulation()
    assert not page.inner_text("#sim-meter")
    assert page.locator('[data-action="sim-export"]').is_enabled()
    click("sim-example-readings")
    page.wait_for_selector("#sim-meter table")
    meter("start_s,kw\n0,34\n901,25")
    page.wait_for_selector("#sim-file-error:not([hidden])")
    assert "第 3 行" in page.inner_text("#sim-file-error")
    assert "1.24 %" in page.inner_text("#sim-meter")
    meter("start_s,kw\n1800,133\n0,25")
    page.wait_for_function("document.querySelector('#sim-meter').innerText.includes('meter.csv')")
    assert "6.25 %" in page.inner_text("#sim-meter")
    assert "校准试算" not in page.inner_text("#sim-meter")
    assert "meter.csv" not in download("export")
    page.select_option("#f-activeCase", "maintenance")
    page.wait_for_selector(".sim-metrics")
    assert "126.4" in page.inner_text("#sim-summary")
    assert not page.inner_text("#sim-meter")
    page.select_option("#f-activeCase", "production")
    page.wait_for_selector(".sim-metrics")
    page.click('[data-action="sim-edit"][data-id="lighting"]')
    page.fill('#sim-form [name="offset"]', "30")
    page.fill('#sim-form [name="seconds"]', "900")
    click("sim-add")
    page.locator('#sim-form [name="name"]').last.fill("停机 & <test>")
    page.click("#modal [data-lang=en]")
    assert page.locator('#sim-form [name="name"]').last.input_value() == "停机 & <test>"
    click("sim-up")
    submit()
    assert page.locator(".sim-loads test").count() == 0
    assert "停机 & <test>" in page.inner_text(".sim-loads")
    click("sim-settings")
    page.fill('#sim-form [name="interval"]', "99999")
    page.click('#sim-form [type="submit"]')
    assert page.is_visible("#modal-error")
    page.fill('#sim-form [name="interval"]', "600")
    submit()
    assert page.locator(".sim-range").get_attribute("max") == "47"
    saved = export_project()
    profile = saved["project"]["timeSeries"]["profiles"][-1]
    assert profile["id"] == "lighting" and profile["offset"] == 30
    assert profile["states"][0]["kw"] == 0
    click("save")
    page.wait_for_function("localStorage.getItem('loadcalc-active') !== null")
    page.reload(wait_until="domcontentloaded")
    simulation()
    assert export_project() == saved
    assert not page.inner_text("#sim-meter")
    meter("start_s,kw\n0,91.2\n600,93.5")
    page.wait_for_selector("#sim-meter table")
    page.click('.brand-header [data-view="project"]')
    page.click('[data-view="report"]')
    assert "Operating cycles" in page.inner_text(".report")
    page.click('[data-view="library"]')
    click("save-copy")
    page.wait_for_selector("#conditions-form")
    simulation()
    assert not page.inner_text("#sim-meter")
    for width in [1280, 375, 320]:
        page.set_viewport_size({"width": width, "height": 840})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), width
    click("sim-clear")
    submit()
    assert not page.locator('[data-action="sim-clear"]').count()
    cleared = export_project()["project"]
    assert "timeSeries" not in cleared
    assert cleared["network"] == saved["project"]["network"]
    assert not failures, failures


def check_large_csv(page):
    """Use a fresh demo and require real meter workers for parsing, recomputing and exporting."""
    failures = []
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get("LOADCALC_URL", "http://127.0.0.1:4173/"), wait_until="domcontentloaded")
    page.locator('[data-view="simulation"]').first.click()
    page.wait_for_selector(".sim-metrics")
    export = page.locator('[data-action="sim-export"]')
    progress = page.locator("#sim-progress")
    error = page.locator("#sim-file-error")

    def period(seconds):
        page.click('[data-action="sim-settings"]')
        page.fill('#sim-form [name="duration"]', str(seconds))
        page.fill('#sim-form [name="interval"]', "1")
        page.click("#sim-form [type=submit]")
        page.wait_for_selector(".sim-metrics")
        assert page.get_attribute(".sim-range", "max") == str(seconds - 1)

    def meter_worker(worker):
        return worker.url.endswith("/meter-worker.js")

    def upload(name, text):
        with page.expect_worker(meter_worker) as job:
            page.locator("#sim-file").set_input_files({
                "name": name, "mimeType": "text/csv", "buffer": text.encode()
            })
        return job.value

    def download():
        with page.expect_worker(meter_worker), page.expect_download() as file:
            export.click()
        return file.value.path().read_text(encoding="utf-8-sig")

    def stall_next_worker():
        # Hold just one job so cancellation never races the machine's processing speed.
        page.route("**/meter-worker.js", lambda route: route.fulfill(
            content_type="application/javascript", body="self.onmessage = () => {};"
        ), times=1)

    # The payload alone crosses the size threshold, even with fewer than 5,000 bins.
    period(4000)
    readings = "start_s,kw\n" + "".join(f"{i},100.000000000\n" for i in reversed(range(4000)))
    assert len(readings) > 65536
    upload("large.csv", readings)
    page.wait_for_selector("#sim-meter table")
    assert "40.81 %" in page.inner_text("#sim-meter")

    # At the window threshold even a tiny file and an export must run in the background.
    period(5000)
    assert not page.inner_text("#sim-meter")
    upload("baseline.csv", readings)
    page.wait_for_selector("#sim-meter table")
    baseline = download()
    rows = list(csv.DictReader(io.StringIO(baseline)))
    assert len(rows) == 5000
    for i, row in enumerate(rows):
        assert (int(row["start_s"]), int(row["end_s"])) == (i, i + 1)
        if i < 4000:
            assert row["measured_kw"] == "100" and abs(float(row["adjusted_kw"]) - 100) < 1e-8
            assert row["split"] == ("training" if i < 2800 else "validation")
        else:
            assert not row["measured_kw"] and not row["adjusted_kw"] and not row["split"]

    upload("duplicate.csv", "start_s,kw\n0,23\n0,25\n")
    error.wait_for(state="visible")
    assert "Line 3" in error.inner_text() and "baseline.csv" in page.inner_text("#sim-meter")
    assert download() == baseline

    stall_next_worker()
    pending = upload("cancelled.csv", "start_s,kw\n0,999\n")
    assert progress.is_visible() and export.is_disabled()
    with pending.expect_event("close"):
        page.click('[data-action="sim-cancel"]')
    assert progress.is_hidden() and error.is_hidden() and export.is_enabled()
    assert "baseline.csv" in page.inner_text("#sim-meter")
    assert download() == baseline

    downloads = []
    page.on("download", lambda file: downloads.append(file.suggested_filename))
    stall_next_worker()
    with page.expect_worker(meter_worker) as pending_export:
        export.click()
    with pending_export.value.expect_event("close"):
        page.click('[data-action="sim-cancel"]')
    assert download() == baseline and downloads == ["loadcalc-profile.csv"]

    # Change only the simulation, then compare the retained readings with the new output.
    page.click('[data-action="sim-edit"][data-id="l1"]')
    page.fill('#sim-form [name="kw"]', "10")
    with page.expect_worker(meter_worker):
        page.click("#sim-form [type=submit]")
    page.wait_for_selector("#sim-meter table")
    assert "26.81 %" in page.inner_text("#sim-meter")
    revised = next(csv.DictReader(io.StringIO(download())))
    assert abs(float(rows[0]["kw"]) - float(revised["kw"]) - 14) < 1e-8
    assert revised["measured_kw"] == "100"

    stall_next_worker()
    superseded = upload("superseded.csv", "start_s,kw\n0,999\n")
    with superseded.expect_event("close"):
        upload("latest.csv", "start_s,kw\n0,77\n")
    page.wait_for_function("document.querySelector('#sim-meter').innerText.includes('latest.csv')")
    latest = next(csv.DictReader(io.StringIO(download())))
    assert latest["measured_kw"] == "77" and not latest["adjusted_kw"]
    assert progress.is_hidden() and error.is_hidden()
    # A stuck File.text() cannot consume an AbortSignal. Trigger only this deadline.
    page.evaluate("""() => {
        const timer = window.setTimeout;
        window.setTimeout = (fn, ms, ...args) => {
            if (ms !== 30000) return timer(fn, ms, ...args);
            window.setTimeout = timer;
            window.expireRead = fn;
            return 0;
        };
        const file = {size:4, name:'slow.csv', text:() => new Promise(r => window.releaseRead = r)};
        document.querySelector('#sim-file').onchange({target:{files:[file]}});
        window.expireRead();
    }""")
    assert progress.is_hidden() and export.is_enabled()
    assert "timed out" in error.inner_text()
    page.evaluate("window.releaseRead('start_s,kw\\n0,999')")
    assert next(csv.DictReader(io.StringIO(download())))["measured_kw"] == "77"
    assert not failures, failures


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale="zh-CN"))
            print("Time-series workflow passed.")
            check_large_csv(browser.new_page(locale="en-US"))
            print("Large meter CSV workflow passed.")
        finally:
            browser.close()
