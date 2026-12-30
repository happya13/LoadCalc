"""Exercise the load editor in a fresh Chromium profile against the local demo."""
import json
import os

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action


def check(page):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/'), wait_until='domcontentloaded')

    def action(name):
        click_action(page, name)

    def select(field, value):
        page.select_option('#f-' + field, value)

    def fill(field, value):
        page.fill('#f-' + field, str(value))

    def save():
        page.click('#load-form button[type=submit]')

    def confirm(trigger, accept, expected):
        messages = []

        def handle(dialog):
            messages.append(dialog.message)
            dialog.accept() if accept else dialog.dismiss()

        page.once('dialog', handle)
        trigger()
        assert len(messages) == 1 and expected in messages[0], messages

    page.locator('[data-view=loads]').first.click()
    action('add-load')
    preview = page.locator('#method-preview')
    form = page.locator('#load-form')
    expect(form.locator('button[type=submit]')).to_have_text('应用到清单')
    expect(preview).to_contain_text('115.09 kVA')
    select('powerBasis', 'input')
    expect(page.locator('#f-efficiency')).to_have_value('100')
    expect(preview).to_contain_text('15 kW')
    select('method', '_motorPoint')
    assert not page.input_value('#f-kw') and not page.input_value('#f-efficiency')
    select('method', 'demand')
    assert page.input_value('#f-kw') == '15' and page.input_value('#f-efficiency') == '100'
    select('powerBasis', 'output')
    expect(page.locator('#f-efficiency')).to_have_value('92')
    fill('name', '试验电机')
    fill('qty', 2)
    fill('demand', 0.8)
    expect(page.locator('#load-warning')).to_contain_text('0.8%')
    confirm(save, False, '80%')
    expect(form).to_be_visible()
    select('method', 'utilization')
    fill('utilization', 80)
    fill('maxFactor', 1.25)
    expect(preview).to_contain_text('Ku 80%')
    expect(preview).to_contain_text('32.61 kW')
    fill('pf', 85)
    expect(preview).to_contain_text('功率因数')
    expect(preview).to_contain_text('0.1')
    confirm(lambda: page.keyboard.press('Escape'), False, '放弃')
    expect(form).to_be_visible()
    confirm(lambda: action('close-modal'), True, '放弃')
    expect(form).not_to_be_visible()

    action('templates')
    page.click('[data-action=builtin-template][data-type=motor]')
    expect(preview).to_contain_text('115.09 kVA')
    fill('name', '变频测试')
    select('method', '_motorPoint')
    assert not page.input_value('#f-efficiency') and not page.input_value('#f-pf')
    for field, value in [('efficiency', 92), ('shaftLoad', 35), ('pointEfficiency', 85),
                         ('ratedPf', 0.85), ('pf', 0.75)]:
        fill(field, value)
    select('start', 'vfd')
    select('timing', 'one')
    fill('startSeconds', 3)
    expect(preview).to_contain_text('6.18 kW')
    expect(preview).to_contain_text('23.02 kVA')
    save()
    expect(form).not_to_be_visible()

    row = page.locator('[data-entry]').filter(has_text='变频测试')
    row.locator('[data-action=edit-load]').click()
    select('type', 'lighting')
    confirm(save, False, '分段启动')
    page.click('#modal [data-lang=en]')
    select('type', 'motor')
    assert page.input_value('#f-method') == '_motorPoint'
    assert page.input_value('#f-start') == 'vfd'
    assert page.input_value('#f-startSeconds') == '3'
    expect(preview).to_contain_text('6.18 kW')
    expect(preview).to_contain_text('23.02 kVA')
    page.click('#modal [data-lang=zh]')
    for width, height in [(1280, 720), (375, 667)]:
        page.set_viewport_size({'width': width, 'height': height})
        page.locator('#load-form .modal-body').evaluate('el => el.scrollTop = el.scrollHeight')
        expect(page.locator('.load-preview')).to_be_in_viewport(ratio=0.95)
        expect(form.locator('button[type=submit]')).to_be_in_viewport(ratio=0.95)
        assert form.evaluate('el => el.scrollWidth <= el.clientWidth')
    page.set_viewport_size({'width': 1280, 'height': 800})
    save()
    expect(form).not_to_be_visible()
    with page.expect_download() as download:
        action('export')
    project = json.loads(download.value.path().read_text(encoding='utf-8'))['project']
    motor = next(load for load in project['loads'] if load['name'] == '变频测试')
    assert motor['motorPoint']['shaftLoad'] == 35 and motor['startSeconds'] == 3
    assert motor['start'] == 'vfd' and 'powerBasis' not in motor

    # A template may be valid for a different supply. Keep it editable here.
    page.locator('[data-action=template-from-load][data-id=l1]').click()
    select('phase', 'L1')
    expect(form.locator('button[type=submit]')).to_have_text('保存模板')
    save()
    expect(form).not_to_be_visible()
    page.locator('[data-view=project]').first.click()
    select('phases', '1')
    fill('voltage', 230)
    page.locator('[data-view=loads]').first.click()
    action('templates')
    action('use-template')
    expect(preview).to_contain_text('单相')
    expect(preview).not_to_contain_text('THDi')
    select('phase', '')
    expect(preview).to_contain_text('kVA')
    save()
    expect(form).not_to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            check(browser.new_page(locale='zh-CN'))
            print('Load editor checks passed.')
        finally:
            browser.close()
