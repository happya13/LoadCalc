"""Integration check for distribution / load schedule navigation in a clean browser profile."""
from playwright.sync_api import sync_playwright
import json
import os
from workbench_actions import click_action


def check(p):
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.set_default_timeout(12000)
    p.goto(os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/'))

    def click(selector):
        p.locator(selector).first.click()

    def action(name, key=None):
        click_action(p, name, f'[data-id="{key}"]' if key is not None else '')

    def snapshot():
        with p.expect_download() as dl:
            action('export')
        return json.loads(dl.value.path().read_text(encoding='utf8'))['project']

    def save_dialog():
        click('#modal button[type=submit]')
        assert not p.locator('#modal').is_visible()

    def rows():
        return p.locator('#load-rows tr[data-entry]').evaluate_all('rows => rows.map(r=>r.dataset.entry)')

    click('[data-view=network]')
    action('quality-example')
    action('confirm')
    before = snapshot()
    click('[data-view=loads]')
    assert rows() == ['l4', 'l6', 'l1', 'l2', 'l3', 'l5']
    assert '通风机组' in p.inner_text('[data-entry=l4]')
    assert '未投入' in p.inner_text('[data-entry=l3]')
    power = p.inner_text('[data-entry=l4] .linked-power')
    assert '23.16' in power and '90.25%' in power
    summary = p.locator('.right-column').element_handle()
    action('scope-loads', 'A')
    assert summary.evaluate('el => el.isConnected')
    assert rows() == ['l4', 'l6', 'l1', 'l2']
    p.fill('#load-search', 'EQ-06')
    assert rows() == ['l6'] and '13.9 kW' in p.inner_text('.table-footer')
    p.fill('#load-search', '动力柜')
    assert rows() == ['l4', 'l6']
    assert snapshot() == before
    click('[data-entry=l4] .schedule-path')
    assert p.locator('[data-node=C]').get_attribute('aria-current') == 'true'
    assert p.inner_text('[data-leaf=l4] .linked-power') == power
    action('scope-loads', 'C')
    assert rows() == ['l4', 'l6']
    assert '37.06' in p.inner_text('.schedule-card .card-sub')
    assert '41.07' in p.inner_text('.schedule-card .card-sub')
    action('templates')
    action('builtin-template')
    assert p.input_value('#f-nodeId') == 'C'
    action('close-modal')
    action('add-load')
    assert p.input_value('#f-nodeId') == 'C'
    action('close-modal')
    p.select_option('#f-activeCase', 'c1')
    assert rows() == ['l4', 'l6'] and p.locator('.load-off').count() == 2
    p.select_option('#f-activeCase', 'c0')
    action('net-move', 'l4')
    p.select_option('#f-nodeId', 'D')
    save_dialog()
    assert rows() == ['l1', 'l2', 'l4']
    action('net-child', 'D')
    p.fill('#f-name', '新组')
    save_dialog()
    assert rows() == []
    action('net-attach')
    assert p.is_disabled('#net-form button[type=submit]')
    p.fill('#attach-search', 'EQ-03')
    p.check('[name=attach][value=l3]')
    p.fill('#attach-search', '排风机')
    p.check('[name=attach][value=l4]')
    click('#modal [data-lang=en]')
    assert '2 selected' in p.inner_text('#attach-count')
    assert p.input_value('#attach-search') == '排风机'
    click('#modal [data-lang=zh]')
    assert '已选 2' in p.inner_text('#attach-count')
    save_dialog()
    assert rows() == ['l3', 'l4']
    after = snapshot()
    assert after['network']['cases'] == before['network']['cases']
    assert after['loads'] == before['loads']
    assert set(after['network']['nodes'][-1]['members']) == {'l3','l4'}
    for load in after['loads']:
        assert sum(load['id'] in g['members'] for g in after['network']['nodes']) == 1
    click('.scope-title [data-action=locate-node]')
    action('net-remove-node', after['network']['nodes'][-1]['id'])
    save_dialog()
    click('[data-view=loads]')
    assert rows() == ['l1','l2','l3','l4']
    for locale in ['zh','en']:
        click(f'[data-lang={locale}]')
        for width in (1360,1100,956,840,760,390,320):
            p.set_viewport_size({'width':width,'height':860})
            assert p.evaluate('''document.documentElement.scrollWidth <= innerWidth &&
               [...document.querySelectorAll('.schedule-table,.schedule-card,.scope-panel,.row-actions')]
                 .every(x=>x.scrollWidth<=x.clientWidth+1)'''), (locale,width)
    p.select_option('#f-loadScope', 'C')
    assert rows() == ['l6']
    click('[data-view=project]')
    action('new')
    action('confirm')
    click('[data-view=loads]')
    assert p.input_value('#f-loadScope') == 'root'
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale='zh-CN',viewport={'width':1100,'height':900}))
            print('Linked schedule passed.')
        finally:
            browser.close()
