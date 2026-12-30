"""Project storage and recovery checks in fresh browser contexts. Start server.cjs first."""
import json
import os

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action as click


URL = os.environ.get("LOADCALC_URL", "http://127.0.0.1:4173/")


def tab(context):
    page = context.new_page()
    page.goto(URL, wait_until="domcontentloaded", timeout=30000)
    page.wait_for_selector("#conditions-form")
    return page


def save(page, name):
    page.fill("#f-name", name)
    click(page, "save")
    page.wait_for_function("""name => {
        const id = localStorage.getItem('loadcalc-active');
        return id && JSON.parse(localStorage.getItem('loadcalc-file-' + id)).project.name === name;
    }""", arg=name)


def check_stale_list(context):
    reader = tab(context)
    save(reader, "First")
    editor = tab(context)
    reader.click('[data-view="library"]')
    downloads = []
    reader.on("download", lambda event: downloads.append(event))
    save(editor, "Second")
    click(reader, "download-project")
    expect(reader.locator("#page-error")).to_contain_text("已更新")
    expect(reader.locator(".library-file strong").first).to_have_text("Second")
    assert not downloads
    with reader.expect_download() as download:
        click(reader, "download-project")
    assert download.value.suggested_filename == "Second.json"
    assert json.loads(download.value.path().read_text(encoding="utf8"))["project"]["name"] == "Second"

    save(editor, "Third")
    click(reader, "open-project")
    expect(reader.locator("#page-error")).to_contain_text("已更新")
    expect(reader.locator(".library-file strong").first).to_have_text("Third")
    click(reader, "open-project")
    expect(reader.locator("#f-name")).to_have_value("Third")


def block_drafts(page):
    page.evaluate("""() => {
        const write = Storage.prototype.setItem;
        window.blockDraft = true;
        Storage.prototype.setItem = function(key, value) {
            if (window.blockDraft && key.startsWith('loadcalc-draft-'))
                throw new DOMException('Storage full', 'QuotaExceededError');
            return write.call(this, key, value);
        };
    }""")


def check_retry(context):
    page = tab(context)
    save(page, "Original")
    block_drafts(page)
    page.fill("#f-name", "Unsaved edit")
    expect(page.locator(".save-state")).to_contain_text("草稿未备份")
    click(page, "new")
    click(page, "confirm")
    expect(page.locator("#modal h2")).to_have_text("草稿备份失败")
    click(page, "close-modal")
    expect(page.locator("#f-name")).to_have_value("Unsaved edit")

    page.click('[data-view="library"]')
    click(page, "open-project")
    expect(page.locator("#modal h2")).to_have_text("草稿备份失败")
    page.evaluate("window.blockDraft = false")
    click(page, "confirm")
    expect(page.locator("#f-name")).to_have_value("Original")
    page.click('[data-view="library"]')
    expect(page.locator(".library")).to_contain_text("Unsaved edit")

    # Invalid conditions must not be silently replaced with the previous valid values.
    page.click('.tool-context [data-view="project"]')
    page.fill("#f-voltage", "")
    click(page, "new")
    click(page, "confirm")
    expect(page.locator("#modal h2")).to_have_text("草稿备份失败")
    click(page, "close-modal")
    expect(page.locator("#f-voltage")).to_have_value("")
    page.click('[data-view="library"]')
    click(page, "open-project")
    expect(page.locator("#modal h2")).to_have_text("草稿备份失败")
    click(page, "close-modal")
    page.click('.tool-context [data-view="project"]')
    expect(page.locator("#f-voltage")).to_have_value("")
    page.click('[data-view="library"]')
    click(page, "open-project")
    click(page, "discard-changes")
    expect(page.locator("#f-name")).to_have_value("Original")
    assert page.input_value("#f-voltage")


def check_import(context):
    page = tab(context)
    backup = page.evaluate("""() => {
        const p = LoadCalc.defaults();
        return LoadCalc.exportProject({...p, name: 'Imported'}, [{id:'one', name:'One', load:p.loads[0]}]);
    }""")
    page.fill("#f-name", "Outgoing")
    page.fill("#f-voltage", "")
    with page.expect_file_chooser() as chooser:
        click(page, "import")
    chooser.value.set_files({"name": "backup.json", "mimeType": "application/json",
                             "buffer": json.dumps(backup).encode()})
    include = page.locator("#import-templates")
    expect(include).to_be_checked()
    include.uncheck()
    page.click("#modal [data-lang=en]")
    expect(include).not_to_be_checked()
    click(page, "confirm")
    expect(page.locator("#modal h2")).to_have_text("Draft backup failed")
    page.click("#modal [data-lang=zh]")
    expect(include).not_to_be_checked()
    assert page.evaluate("localStorage.getItem('loadcalc-templates')") is None
    click(page, "discard-changes")
    expect(page.locator("#f-name")).to_have_value("Imported")
    assert page.evaluate("localStorage.getItem('loadcalc-templates')") is None

    page.click('[data-view="network"]')
    click(page, "network-example")
    click(page, "confirm")
    expect(page.locator(".net-tree")).to_be_visible()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            for check in (check_stale_list, check_retry, check_import):
                context = browser.new_context(locale="zh-CN")
                context.set_default_timeout(8000)
                errors = []
                context.on("weberror", lambda e: errors.append(str(e.error)))
                try:
                    check(context)
                    assert not errors, errors
                    print(check.__name__, "passed")
                finally:
                    context.close()
        finally:
            browser.close()
