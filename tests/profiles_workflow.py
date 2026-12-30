"""Exercise the generated sites on an isolated loopback origin."""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action


ROOT = Path(__file__).resolve().parents[1]
PROFILES = {
    "full": (True, True, True),
    "lite": (False, False, False),
    "generator": (True, True, False),
    "electrical": (True, True, False),
    "energy": (True, False, True),
}


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


@contextmanager
def sites():
    with TemporaryDirectory() as folder:
        build = """
        const { publicSource, build } = require('./scripts/build-profile.cjs');
        const { appendFileSync, cpSync } = require('node:fs');
        const { join } = require('node:path');
        const source = publicSource(process.cwd());
        const folder = process.argv[1];
        const fork = join(folder, 'custom-source');
        for (const profile of process.argv.slice(2)) {
          const output = build(source, folder, profile);
          console.log(output);
          if (profile === 'full') cpSync(output, fork, { recursive: true });
        }
        appendFileSync(join(fork, 'dist/config/features.js'),
          'LoadCalcSettings.features = { projects:false, templates:false, guide:false, measurements:false };');
        console.log(build(fork, folder, 'full'));
        """
        outputs = subprocess.check_output(["node", "-e", build, folder, *PROFILES], cwd=ROOT, text=True)
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=folder)) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                base = f"http://127.0.0.1:{server.server_port}/"
                names = [*PROFILES, "custom"]
                yield {key: base + Path(path).name + "/dist/" for key, path in zip(names, outputs.splitlines(), strict=True)}
            finally:
                server.shutdown()
                thread.join()


def view(page, name):
    page.locator(f'[data-view="{name}"]').first.click()


def upload(page, data):
    page.locator("#file-input").set_input_files({
        "name": "site.json", "mimeType": "application/json", "buffer": json.dumps(data).encode()
    })
    expect(page.locator("#modal")).to_be_visible()


def check_round_trip(page, example, protected, editable):
    source = json.loads((ROOT / "dist" / example).read_text(encoding="utf8"))
    data = page.evaluate("""data => {
      const p = LoadCalc.readProject(data).project;
      return LoadCalc.exportProject(p, [{ id: 'remote', name: 'Backup', load: LoadCalc.defaults().loads[0] }]);
    }""", source)
    upload(page, data)
    expect(page.locator("#modal")).to_contain_text("仅导入项目")
    assert page.locator("#import-templates").count() == 0
    click_action(page, "confirm")
    expect(page.locator(".cycle-alert")).to_contain_text("只读")
    project_file = {k: v for k, v in data.items() if k != "templates"}
    with page.expect_download() as original:
        click_action(page, "export")
    assert json.loads(original.value.path().read_text(encoding="utf8")) == project_file
    view(page, "loads")
    row = page.locator(f'[data-entry="{protected}"]')
    expect(row).to_contain_text("只读")
    assert row.locator("button").count() == 0
    click_action(page, "edit-load", f'[data-id="{editable}"]')
    assert page.locator('#f-step, #f-nodeId, option[value="_motorPoint"]').count() == 0
    page.fill("#load-form #f-name", "Edited")
    page.click("#load-form [type=submit]")
    expect(page.locator("#modal")).to_be_hidden()
    for load in data["project"]["loads"]:
        if load["id"] == editable:
            load["name"] = "Edited"
            # Editing materializes the implicit demand and displacement defaults.
            load.setdefault("method", "demand")
            if "thdi" in load:
                load.setdefault("pfBasis", "displacement")
    click_action(page, "save")
    expect(page.locator(".save-state")).to_contain_text("已保存")
    page.reload()
    with page.expect_download() as download:
        click_action(page, "export")
    saved = json.loads(download.value.path().read_text(encoding="utf8"))
    assert saved == project_file, example
    assert page.evaluate("localStorage.getItem('loadcalc-templates')") == "original"
    return saved


def check_site(page, name, url):
    page.goto(url)
    expect(page.locator("#conditions-form")).to_be_visible()
    distribution, sequencing, simulation = PROFILES[name]
    for key, expected in {
        "network": distribution, "sequence": sequencing, "simulation": simulation,
        "templates": name != "lite", "report": name != "lite", "capacity": name == "generator",
    }.items():
        assert bool(page.locator(f'[data-view="{key}"]').count()) == expected, (name, key)
    view(page, "loads")
    view(page, "results")
    assert page.locator("#page-error:visible").count() == 0
    if name == "lite":
        assert not page.locator('[data-action="print"], [data-action="backup"], [data-action="templates"], '
                                '[data-view="simulation"], .trial-list').count()
        page.evaluate("localStorage.setItem('loadcalc-templates', 'original')")
        check_round_trip(page, "load-quality-example.json", "l3", "l2")
        return check_round_trip(page, "time-example.json", "compressor", "lighting")
    view(page, "report")
    expect(page.locator(".report")).to_be_visible()
    if simulation:
        view(page, "simulation")
        expect(page.locator("#sim-summary")).to_contain_text("kWh")
    if name == "generator":
        view(page, "capacity")
        expect(page.locator("#screening output")).to_contain_text("53.16")
        page.fill("#capacity-input", "150")
        expect(page.locator("#screening output")).to_contain_text("46.84")
    if name == "electrical":
        upload(page, json.loads((ROOT / "dist/load-quality-example.json").read_text(encoding="utf8")))
        click_action(page, "confirm")
        expect(page.locator("#f-activeCase")).to_be_visible()
        page.locator('.brand-header [data-lang="en"]').click()
        expect(page.locator("#f-activeCase")).to_be_visible()


def override(page, file, extra):
    source = (ROOT / "dist/config" / file).read_text(encoding="utf8")
    page.route("**/config/" + file, lambda route: route.fulfill(
        content_type="application/javascript", body=source + "\n" + extra))


def check_custom(page, url):
    override(page, "app.js", "Object.assign(LoadCalcSettings.app, {name:'happyH Power', logo:'loadcalc.svg'});")
    override(page, "defaults.js", """Object.assign(LoadCalcSettings.defaults, {
        equipment:{motor:{kw:17,pf:0.86,efficiency:91}, ups:{kw:72}}, demand:78, motorStart:'soft', project:{voltage:380}
    });""")
    override(page, "workflow.js", "LoadCalcSettings.workflow = ['project','loads','results','sequence','report'];")
    override(page, "report.js", "Object.assign(LoadCalcSettings.report, {defaultFormat:'full', preparedBy:'Test'});")
    page.goto(url)
    expect(page.locator(".brand-header strong")).to_have_text("happyH Power")
    assert not page.locator('[data-view="library"], [data-view="guide"], [data-action="save"]').count()
    assert page.evaluate("""['LoadCalcProjectActions', 'LoadCalcTemplateActions', 'LoadCalcReportGuide',
                            'LoadCalcMeterPanel'].every(key => !(key in globalThis))""")
    view(page, "simulation")
    expect(page.locator("#sim-summary")).to_contain_text("kWh")
    assert page.locator("#sim-file, #sim-meter").count() == 0
    with page.expect_download():
        click_action(page, "sim-export")
    view(page, "project")
    view(page, "loads")
    click_action(page, "next")
    expect(page.locator('.workflow [data-view="results"]')).to_have_attribute("aria-current", "step")
    view(page, "report")
    expect(page.locator('[data-id="full"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator(".report")).to_contain_text("Test")
    click_action(page, "new")
    click_action(page, "confirm")
    expect(page.locator("#f-voltage")).to_have_value("380")
    view(page, "loads")
    click_action(page, "add-load")
    for key, value in {"kw":"17", "pf":"0.86", "efficiency":"91", "demand":"78", "start":"soft"}.items():
        expect(page.locator("#load-form #f-" + key)).to_have_value(value)
    page.select_option("#f-type", "ups")
    expect(page.locator("#f-kw")).to_have_value("72")
    page.fill("#f-kw", "11")
    page.select_option("#f-type", "motor")
    expect(page.locator("#f-kw")).to_have_value("11")
    assert page.evaluate("localStorage.length") == 0


def main():
    errors = []
    with sites() as urls, sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            for name in PROFILES:
                url = urls[name]
                page = browser.new_page(locale="zh-CN")
                page.set_default_timeout(10000)
                page.on("pageerror", lambda exc: errors.append(str(exc)))
                page.on("response", lambda response: errors.append(response.url) if response.status >= 400 else None)
                saved = check_site(page, name, url)
                if saved:
                    page.goto(urls["full"])
                    expect(page.locator("#f-activeCase")).to_be_visible()
                    view(page, "simulation")
                    expect(page.locator("#sim-summary")).to_contain_text("kWh")
                page.close()
                print(name, "passed", flush=True)
            custom = browser.new_page(locale="en-US")
            custom.on("pageerror", lambda exc: errors.append(str(exc)))
            check_custom(custom, urls["custom"])
            assert not errors, errors
        finally:
            browser.close()


if __name__ == "__main__":
    main()
