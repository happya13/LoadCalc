"""Optional project lifecycle checks in an isolated browser. Start the local server first."""
from playwright.sync_api import sync_playwright
import json
import os
from workbench_actions import click_action

URL = os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/')


def open_app(page):
    page.goto(URL, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_selector("#conditions-form")


def click(page, action):
    click_action(page, action)


def view(page, name):
    page.locator(f'[data-view="{name}"]').first.click()


def save(page, name):
    page.fill("#f-name", name)
    click(page, "save")
    page.wait_for_function("""value => {
        const id = localStorage.getItem('loadcalc-active');
        return id && JSON.parse(localStorage.getItem('loadcalc-file-'+id)).project.name === value;
    }""", arg=name)


def check_concurrent(browser, web_locks):
    """Hold both tabs behind a real lock, then release both pending operations."""
    context = browser.new_context(locale="zh-CN")
    context.set_default_timeout(10000)
    errors = []
    if not web_locks:
        context.add_init_script("Object.defineProperty(navigator, 'locks', {value: undefined})")

    def tab():
        page = context.new_page()
        page.on("pageerror", lambda err: errors.append(str(err)))
        open_app(page)
        return page

    def pause(page):
        page.evaluate("""() => {
          window.release = null;
          if (navigator.locks) {
            navigator.locks.request('loadcalc-save', () => new Promise(r => window.release = r));
          } else {
            const req = indexedDB.open('loadcalc-save', 1);
            req.onsuccess = () => {
              const db = req.result;
              const store = db.transaction('writes', 'readwrite').objectStore('writes');
              let hold = true;
              function tick() {
                if (hold) store.get(0).onsuccess = tick;
                else db.close();
              }
              tick();
              window.release = () => { hold = false; };
            };
          }
        }""")
        page.wait_for_function("!!window.release")

    def resume(page):
        if web_locks:
            page.wait_for_function("""async () => (await navigator.locks.query()).pending
                .filter(x => x.name === 'loadcalc-save').length === 2""")
        page.evaluate("window.release()")

    try:
        a = tab()
        save(a, "原版")
        b = tab()
        pause(a)
        for page, name in [(a, "甲"), (b, "乙")]:
            page.fill("#f-name", name)
            click(page, "save")
        resume(a)
        files = """() => Object.keys(localStorage).filter(k => k.startsWith('loadcalc-file-'))
            .sort().map(k => JSON.parse(localStorage.getItem(k)))"""
        a.wait_for_function("() => (" + files + ")().length === 2")
        records = a.evaluate(files)
        assert {x["project"]["name"] for x in records} == {"甲", "乙"}
        assert all(x["history"][0]["project"]["name"] == "原版" for x in records)

        # CON-01. The other tab can delete this file only at its original revision.
        view(b, "library")
        click(b, "remove-project")
        assert "删除已保存项目" in b.inner_text("#modal h2")
        a.fill("#f-name", "甲更新")
        pause(a)
        click(a, "save")
        click(b, "confirm")
        resume(a)
        a.wait_for_function("() => (" + files + ")().some(x => x.project.name === '甲更新')")
        b.wait_for_function("!document.querySelector('#modal').inert")
        if b.locator("#modal[open]").count():
            assert "项目已更新" in b.inner_text("#modal-error")
            click(b, "close-modal")
        records = a.evaluate(files)
        assert len(records) == 2
        current = next(x for x in records if x["project"]["name"] == "甲更新")
        assert [v["project"]["name"] for v in current["history"]] == ["甲", "原版"]

        # CON-03. Both editors started from the same empty library.
        for page, name in [(a, "模板甲"), (b, "模板乙")]:
            view(page, "templates")
            click(page, "create-template")
            page.fill("#f-templateName", name)
            page.fill("#f-name", name)
        pause(a)
        for page in (a, b):
            page.click('#load-form button[type=submit]')
        resume(a)
        for page in (a, b):
            page.wait_for_function("!document.querySelector('#modal').inert")
        losers = [page for page in (a, b) if page.locator('#modal[open]').count()]
        assert len(losers) == 1 and "模板已更改" in losers[0].inner_text("#modal-error")
        items = a.evaluate("JSON.parse(localStorage.getItem('loadcalc-templates'))")
        assert len(items) == 1 and items[0]["name"] in {"模板甲", "模板乙"}
        if not web_locks:
            # Fail closed when even the fallback lock is unavailable.
            blocked = tab()
            blocked.evaluate("Object.defineProperty(window, 'indexedDB', {value: undefined})")
            blocked.fill("#f-name", "禁止无锁覆盖")
            click(blocked, "save")
            blocked.wait_for_function("document.querySelector('#page-error').innerText.includes('保存失败')")
            assert blocked.evaluate(files) == records
        assert not errors, errors
    finally:
        context.close()


def check_drafts(browser, mode):
    """CON-04. A stale confirmation must not discard a later pagehide backup."""
    context = browser.new_context(locale="zh-CN")
    context.set_default_timeout(10000)
    if mode != 'web':
        context.add_init_script("Object.defineProperty(navigator, 'locks', {value: undefined})")
    if mode == 'none':
        context.add_init_script("Object.defineProperty(window, 'indexedDB', {value: undefined})")
    try:
        a, b = context.new_page(), context.new_page()
        open_app(a)
        open_app(b)
        drafts = """() => Object.keys(localStorage).filter(k => k.startsWith('loadcalc-draft-'))
            .map(k => JSON.parse(localStorage.getItem(k)))"""
        a.fill("#f-name", "草稿一")
        a.wait_for_function("() => (" + drafts + ")().length === 1")
        first, = b.evaluate(drafts)
        view(b, "library")
        click(b, "discard-draft")
        a.fill("#f-name", "草稿二")
        a.goto("about:blank")
        b.wait_for_function("() => (" + drafts + ")().some(d => d.project.name === '草稿二')")
        click(b, "confirm")
        b.wait_for_function("document.querySelector('#modal-error').innerText.includes('草稿已更新')")
        current, = b.evaluate(drafts)
        assert first["id"] == current["id"]
        assert first["revision"] != current["revision"] != current["id"]
        assert current["project"]["name"] == "草稿二"
    finally:
        context.close()


def check_latest_templates(browser):
    """The old tab must export the latest saved library, including deletions."""
    context = browser.new_context(locale="en-US")
    context.set_default_timeout(10000)
    try:
        old, editor = context.new_page(), context.new_page()
        open_app(old)
        open_app(editor)
        view(editor, "templates")
        item = editor.evaluate("({id:'one',name:'Pump',load:LoadCalc.defaults().loads[2]})")
        for name in ("Pump", "Updated pump", None):
            if name:
                item["name"] = name
                data = {"format": "loadcalc-templates", "version": 1, "templates": [item]}
                with editor.expect_file_chooser() as chooser:
                    click(editor, "import-templates")
                chooser.value.set_files({"name": "example.json", "mimeType": "application/json",
                                         "buffer": json.dumps(data).encode()})
            else:
                click(editor, "delete-template")
            click(editor, "confirm")
            editor.wait_for_selector("#modal", state="hidden")
            expected = editor.evaluate("JSON.parse(localStorage.getItem('loadcalc-templates'))")
            assert [t["name"] for t in expected] == ([name] if name else [])
            for action in ("backup", "export-templates"):
                view(old, "templates" if action == "export-templates" else "project")
                with old.expect_download() as downloaded:
                    click(old, action)
                content = json.loads(downloaded.value.path().read_text(encoding="utf8"))
                assert content["version"] == 1
                if action == "backup":
                    assert content["project"]["version"] == 1
                assert content["templates"] == expected
    finally:
        context.close()


def check_recovery(browser):
    """B01 and H05. Recover only after confirmation and leave damaged project records untouched."""
    context = browser.new_context(locale="zh-CN", viewport={"width": 390, "height": 830})
    context.set_default_timeout(10000)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        open_app(page)
        save(page, "最初版本")
        save(page, "中间版本")
        save(page, "最新版本")
        source = page.evaluate("""() => {
            const key = 'loadcalc-file-' + localStorage.getItem('loadcalc-active');
            const record = JSON.parse(localStorage.getItem(key));
            record.history[0].project.name = '';
            localStorage.setItem(key, JSON.stringify(record));
            const template = {id: 't', name: '恢复的模板', load: LoadCalc.defaults().loads[0]};
            localStorage.setItem('loadcalc-templates', JSON.stringify([template, null]));
            const backup = LoadCalc.exportProject({...LoadCalc.defaults(), name: '其他项目'}, [template]);
            return {key, raw: localStorage.getItem(key), templates: localStorage.getItem('loadcalc-templates'), backup};
        }""")
        open_app(page)
        click(page, "backup")
        assert "数据恢复" in page.inner_text("#page-error")
        view(page, "library")
        assert page.locator('[data-action="recover-snapshot"]').count() == 2
        assert page.evaluate("document.documentElement.scrollWidth") <= 390
        with page.expect_download() as downloaded:
            click(page, "recover-template-raw")
        assert downloaded.value.path().read_text(encoding="utf8") == source["templates"]

        def choose_backup():
            with page.expect_file_chooser() as chooser:
                click(page, "restore-templates")
            chooser.value.set_files({"name": "backup.json", "mimeType": "application/json",
                                     "buffer": json.dumps(source["backup"]).encode()})
            assert "无法读取" in page.inner_text("#modal h2")

        choose_backup()
        click(page, "close-modal")
        assert page.evaluate("localStorage.getItem('loadcalc-templates')") == source["templates"]
        choose_backup()
        page.evaluate("localStorage.setItem('loadcalc-templates', '{changed')")
        click(page, "confirm")
        page.wait_for_function("document.querySelector('#modal-error').innerText.includes('模板已更改')")
        assert page.evaluate("localStorage.getItem('loadcalc-templates')") == "{changed"
        click(page, "close-modal")
        view(page, "project")
        view(page, "library")
        choose_backup()
        click(page, "confirm")
        page.wait_for_selector("#modal", state="hidden")
        assert page.locator('[data-action="restore-templates"]').count() == 0
        assert page.evaluate("JSON.parse(localStorage.getItem('loadcalc-templates'))") == source["backup"]["templates"]
        click(page, "recover-snapshot")
        assert "最新版本" in page.input_value("#f-name")
        save(page, "恢复出的独立项目")
        assert page.evaluate("key => localStorage.getItem(key)", source["key"]) == source["raw"]
        with page.expect_download() as downloaded:
            click(page, "backup")
        backup = json.loads(downloaded.value.path().read_text(encoding="utf8"))
        assert backup["version"] == backup["project"]["version"] == 1
        assert backup["project"]["name"] == "恢复出的独立项目"
        assert backup["templates"] == source["backup"]["templates"]
        assert not errors, errors
    finally:
        context.close()


def check_large_backup(browser):
    """B02. Import, download and reopen the actual JSON in a fresh browser context."""
    data = expected = metrics = None
    errors = []
    for _ in range(2):
        context = browser.new_context(locale="en-US")
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            open_app(page)
            if data is None:
                original = page.evaluate(r"""() => {
                    const { dutySelection } = LoadCalc.representativeDuty(
                        'pump', '0,0\n'.repeat(9998) + '360,10\n360,10', undefined, { excludeZeroFlow: true });
                    const motorPoint = {
                        shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000, drivenEfficiency: 80,
                        efficiencySource: 'manufacturer', pointEfficiency: 90, ratedPf: 0.8, dutySelection,
                    };
                    const base = LoadCalc.defaults();
                    const loads = Array.from({ length: 60 }, (_, i) => ({ ...base.loads[2], id: 'p' + i, motorPoint }));
                    const file = LoadCalc.exportProject({ ...base, name: 'Pump bank', loads });
                    const { runP, runS, peakS } = LoadCalc.calculate(file.project);
                    const fmt = value => value.toLocaleString('en-US', {maximumFractionDigits: 2});
                    return { json: JSON.stringify(file), metrics: [runP, runS, peakS].map(fmt) };
                }""")
                data = original["json"].encode()
                expected = json.loads(data)
                metrics = original["metrics"]
                assert expected["version"] == expected["project"]["version"] == 1
                assert len(expected["project"]["loads"]) == 60
                assert all(len(load["motorPoint"]["dutySelection"]["zeroLines"]) == 9998
                           for load in expected["project"]["loads"])
            with page.expect_file_chooser() as chooser:
                click(page, "import")
            chooser.value.set_files({"name": "pumps.json", "mimeType": "application/json", "buffer": data})
            click(page, "confirm")
            page.wait_for_selector("#modal", state="hidden")
            assert page.input_value("#f-name") == "Pump bank"
            assert page.text_content(".big-number") == metrics[0] + "kW"
            assert page.text_content(".summary-grid strong") == metrics[1] + " kVA"
            assert page.text_content(".peak-box strong") == metrics[2] + " kVA"
            with page.expect_download() as downloaded:
                click(page, "export")
            data = downloaded.value.path().read_bytes()
            assert len(data) <= 10 * 1024 * 1024
            assert json.loads(data) == expected
            view(page, "loads")
            assert page.locator("tr[data-entry]").count() == 60
            assert not errors, errors
        finally:
            context.close()


def check(browser):
    context = browser.new_context(locale="zh-CN", viewport={"width": 1366, "height": 960})
    errors = []

    def tab():
        page = context.new_page()
        page.on("pageerror", lambda error: errors.append(error))
        page.set_default_timeout(7000)
        open_app(page)
        return page

    # Keep a single tab's save pending while the user makes another edit.
    pending = tab()
    save(pending, "A")
    pending.evaluate("""() => {
        navigator.locks.request('loadcalc-save', () => new Promise(resolve => window.releaseSave = resolve));
    }""")
    pending.wait_for_function("typeof window.releaseSave === 'function'")
    pending.fill("#f-name", "B")
    click(pending, "save")
    pending.wait_for_function("async () => (await navigator.locks.query()).pending.length > 0")
    pending.fill("#f-name", "C")
    pending.evaluate("window.releaseSave()")
    pending.wait_for_function("document.querySelector('#toast').innerText.includes('快照')")
    assert pending.input_value("#f-name") == "C"
    save(pending, "C")
    files = pending.evaluate("""() => Object.keys(localStorage).filter(k => k.startsWith('loadcalc-file-'))
        .map(k => JSON.parse(localStorage.getItem(k)))""")
    assert len(files) == 1 and files[0]['history'][0]['project']['name'] == 'B'
    pending.evaluate("localStorage.clear()")
    pending.close()

    first = tab()
    # MNT-01 and UI-01. All load entry points use the same defaults and explicit titles.
    view(first, "loads")
    click(first, "add-load")
    for kind in ("motor", "general", "ups", "lighting"):
        first.select_option("#f-type", kind)
        defaults = first.evaluate("k => LoadCalc.equipmentDefaults[k]", kind)
        for key in ("pf", "efficiency"):
            assert float(first.input_value("#f-" + key)) == defaults[key]
    first.once("dialog", lambda dialog: dialog.accept())
    click(first, "close-modal")
    click(first, "templates")
    first.click('[data-action=builtin-template][data-type=ups]')
    assert first.input_value("#f-efficiency") == "95"
    click(first, "close-modal")
    click(first, "delete-load")
    assert first.inner_text("#modal h2") == "删除此负载？"
    first.click("#modal [data-lang=en]")
    assert first.inner_text("#modal h2") == "Delete this load?"
    first.click("#modal [data-lang=zh]")
    click(first, "close-modal")
    view(first, "project")
    save(first, "原项目")
    second = tab()
    save(first, "项目甲")
    save(second, "项目乙")
    assert "另存" in second.locator("#page-error").inner_text()
    view(second, "library")
    assert second.locator(".library-file").count() == 2
    second.locator(".library-file summary").first.click()
    click(second, "restore-version")
    assert "原项目" in second.input_value("#f-name")
    save(second, "恢复版本")
    view(second, "library")
    assert second.locator(".library-file").count() == 3
    click(second, "save-copy")
    second.wait_for_selector("#f-name")
    assert "副本" in second.input_value("#f-name")

    first.fill("#f-name", "未保存草稿")
    first.wait_for_function("Object.keys(localStorage).some(k=>k.startsWith('loadcalc-draft-'))")
    other = tab()
    view(other, "library")
    assert "未保存草稿" in other.locator(".library").inner_text()
    other.locator(".library-file summary").first.click()
    other.set_viewport_size({"width": 390, "height": 830})
    assert other.evaluate("document.documentElement.scrollWidth") <= 390
    click(other, "recover-draft")
    assert "未保存草稿" in other.input_value("#f-name")
    view(other, "library")
    other.locator(".library-file").filter(has_text="项目甲").locator('[data-action="open-project"]').click()
    assert other.input_value("#f-name") == "项目甲"
    view(other, "templates")
    with other.expect_download() as output:
        click(other, "export-templates")
    file = json.loads(output.value.path().read_text(encoding="utf8"))
    assert file["version"] == 1
    assert file["format"] == "loadcalc-templates" and "project" not in file
    load = other.evaluate("LoadCalc.defaults().loads[0]")
    file["templates"] = [dict(id="abc", name="独立模板", load=load)]
    with other.expect_file_chooser() as chooser:
        click(other, "import-templates")
    chooser.value.set_files({"name": "templates.json", "mimeType": "application/json",
                             "buffer": json.dumps(file).encode()})
    click(other, "confirm")
    other.wait_for_selector("#modal", state="hidden")
    assert "独立模板" in other.locator(".template-cards").inner_text()
    view(other, "project")
    assert other.input_value("#f-name") == "项目甲"

    other.evaluate("localStorage.setItem('loadcalc-file-broken','{unreadable')")
    view(other, "library")
    with other.expect_download() as raw:
        click(other, "recover-raw")
    assert raw.value.path().read_text() == "{unreadable"
    assert other.locator(".library-file").count() == 4
    click(other, "remove-project")
    click(other, "close-modal")
    assert other.locator(".library-file").count() == 4
    click(other, "remove-project")
    click(other, "confirm")
    other.wait_for_selector("#modal", state="hidden")
    assert other.locator(".library-file").count() == 3
    assert not errors, errors
    context.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            check(browser)
            check_latest_templates(browser)
            print("Cross-tab backup and template export passed.")
            check_recovery(browser)
            print("Project snapshot and template recovery passed.")
            check_large_backup(browser)
            print("Large pump project round trip passed.")
            for mode in ('web', 'indexeddb', 'none'):
                check_drafts(browser, mode)
                print("Draft revision protection passed with", mode)
            for web_locks in (True, False):
                check_concurrent(browser, web_locks)
                print("Concurrent writes passed with", "Web Locks" if web_locks else "IndexedDB")
            print("Project lifecycle passed.")
        finally:
            browser.close()
