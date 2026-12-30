"""Exercise one local calculation method across the page and real workers."""
import json
import os

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action


METHODS = """
globalThis.LoadCalcMethods = {
  fixed7: {
    equipment: false,
    keys: [],
    display: {
      name: ['Fixed 7 kW', '固定 7 kW'],
      hint: ['Site rule', '现场规则'],
      formula: ['P = 7 kW', 'P = 7 kW'],
    },
    basis: () => '7 kW',
    calculate: () => ({ p: 7 }),
  },
};
"""


def check(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(15000)
    page.context.route("**/config/methods.js", lambda route: route.fulfill(
        content_type="application/javascript", body=METHODS))
    page.context.route("**/config/features.js", lambda route: route.fulfill(
        content_type="application/javascript", body="LoadCalcSettings.features = { measurements: false };"))

    # Observe replies before the page's fallback handlers can hide a worker failure.
    page.add_init_script("""
        window.methodResults = {};
        window.Worker = class extends Worker {
          constructor(path, ...args) {
            super(path, ...args);
            this.addEventListener('message', ({ data }) => {
              const key = new URL(path, location.href).pathname.split('/').pop();
              window.methodResults[key] = data.simulation?.energyKwh ?? data;
            });
          }
        };
    """)
    page.goto(os.environ.get("LOADCALC_URL", "http://127.0.0.1:4173/"))

    def view(name):
        page.locator(f'[data-view="{name}"]').first.click()

    # Adding one independent row to 24 entries crosses the trial worker threshold.
    project = page.evaluate("""() => {
      const p = LoadCalc.defaults();
      p.loads = Array.from({ length: 24 }, (_, i) =>
        ({ ...p.loads[0], id: 'light-' + i, name: 'Light ' + i, kw: 10 }));
      p.timeSeries = { duration: 3600, interval: 1, profiles: [] };
      return p;
    }""")
    page.locator("#file-input").set_input_files({
        "name": "lights.json", "mimeType": "application/json", "buffer": json.dumps(project).encode()
    })
    click_action(page, "confirm")
    view("loads")
    click_action(page, "add-load")
    page.fill("#f-name", "Site auxiliary")
    page.select_option("#f-method", "fixed7")
    expect(page.locator("#method-hint")).to_have_text("Site rule")
    expect(page.locator("#f-kw")).to_be_hidden()
    page.fill("#f-pf", "1")
    page.click("#load-form [type=submit]")
    expect(page.locator("#modal")).to_be_hidden()
    expect(page.locator("#page")).to_contain_text("Fixed 7 kW")
    click_action(page, "save")
    page.wait_for_function("localStorage.getItem('loadcalc-active') !== null")
    page.reload()
    saved = page.evaluate("""() => JSON.parse(
      localStorage.getItem('loadcalc-file-' + localStorage.getItem('loadcalc-active')))""")
    assert saved["runP"] == 247
    assert saved["project"]["loads"][-1]["method"] == "fixed7"
    expect(page.locator(".big-number")).to_contain_text("247")
    expected = page.evaluate("p => LoadCalc.sensitivity(p).slice(0, 8)", saved["project"])
    assert expected
    view("results")
    page.wait_for_selector(".trial-list")
    assert page.evaluate("window.methodResults['trial-worker.js']") == expected
    view("report")
    click_action(page, "report-format", '[data-id="full"]')
    expect(page.locator(".report .load-metrics strong").first).to_contain_text("247")
    expect(page.locator(".report")).to_contain_text("P = 7 kW")
    view("simulation")
    expect(page.locator("#sim-summary")).to_contain_text("247 kWh")
    assert page.evaluate("window.methodResults['simulation-worker.js']") == 247
    assert page.locator("#sim-file, #sim-meter, [data-action=sim-template]").count() == 0
    expect(page.locator('[data-action="sim-export"]')).to_be_enabled()
    assert not errors, errors


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale="en-US"))
            print("Configured methods passed in the editor, storage, report and workers.")
        finally:
            browser.close()
