"""End-to-end distribution, mode, provenance and print checks in a clean profile."""
import json
import os
from workbench_actions import click_action
from playwright.sync_api import expect, sync_playwright
import pymupdf


def check(page):
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/'), wait_until='domcontentloaded', timeout=30000)

    def click(action, key=None):
        tail = f'[data-id="{key}"]' if key is not None else ''
        click_action(page, action, tail)

    def view(target):
        page.locator(f'[data-view="{target}"]').first.click()

    def save_and_reload():
        # A click can return while the browser is still waiting for the storage lock.
        click('save')
        expect(page.locator('#toast')).to_have_text('项目已保存到此浏览器。')
        page.reload()

    def submit():
        page.locator('#modal button[type=submit]').click()
        assert not page.locator('#modal').is_visible(), page.locator('#modal-error').inner_text()

    def export(action='export'):
        with page.expect_download() as dl:
            click(action)
        return json.loads(dl.value.path().read_text(encoding='utf8'))

    def import_parameters(data):
        with page.expect_file_chooser() as chooser:
            click('net-import')
        chooser.value.set_files({'name': 'p.json', 'mimeType': 'application/json',
                                 'buffer': json.dumps(data).encode()})

    view('network')
    click('net-child', 'root')
    page.fill('#f-name', '新建筑')
    page.fill('#net-kp', '90')
    page.select_option('#f-mode', 'manual')
    page.fill('#f-maxFactor', '1.5')
    page.click('#modal [data-lang=en]')
    assert 'Add child node' in page.inner_text('#modal')
    assert page.input_value('#f-name') == '新建筑'
    assert page.input_value('#net-kp') == '90'
    assert page.input_value('#f-maxFactor') == '1.5'
    page.click('#modal [data-lang=zh]')
    submit()
    branch = export()['project']['network']['nodes'][1]['id']
    click('net-move', 'l1')
    page.select_option('#f-nodeId', branch)
    submit()
    assert '138.41' in page.locator('.net-bar').inner_text()
    mode_bar = page.locator('.net-bar').element_handle()
    click('net-tab', 'library')
    assert mode_bar.evaluate('bar => bar.isConnected')
    click('net-entry')
    page.fill('#f-name', '插座')
    page.fill('#net-value', '60')
    page.fill('#f-source', '用户数据 2026')
    submit()
    click('net-matrix')
    page.fill('#net-csv', 'ne,10,70\n1,2.0,1.2\n10,1.3')
    page.fill('#f-source', '教学示例')
    page.click('#net-form button[type=submit]')
    assert '矩阵' in page.locator('#modal-error').inner_text()
    page.fill('#net-csv', 'Ku,10,70\n1,2.0,1.2\n10,1.3,1.1')
    page.click('#net-form button[type=submit]')
    assert '矩阵' in page.locator('#modal-error').inner_text()
    page.fill('#net-csv', 'ne\t10\t70\n1\t2.0\t1.2\n10\t1.3\t1.1')
    submit()
    params = export('net-export')
    assert params['format'] == 'loadcalc-parameters' and params['version'] == 1
    assert params['parameters']['matrix']['values'][1][1] == 1.1
    import_parameters(dict(params, version=2))
    expect(page.locator('#toast')).to_have_text('参数库格式或版本错误')
    assert export('net-export') == params
    import_parameters(params)
    submit()
    click('net-tab', 'tree')
    click('net-load', branch)
    page.fill('#f-name', '新增插座')
    page.select_option('#f-type', 'general')
    page.select_option('#f-parameter', '0')
    assert page.input_value('#f-demand') == '60'
    assert '用户数据' in page.locator('#applied-refs').inner_text()
    submit()
    data = export()['project']
    load = data['loads'][-1]
    assert load['references'][0]['source'] == '用户数据 2026'
    assert load['id'] in data['network']['nodes'][1]['members']
    click('edit-load', load['id'])
    page.fill('#f-demand', '75')
    submit()
    assert 'references' not in export()['project']['loads'][-1]
    click('net-remove-node', branch)
    submit()
    assert len(export()['project']['network']['nodes']) == 1
    click('net-tab', 'cases')
    click('net-preset', '正常')
    page.uncheck('[name=enabled][value=l3]')
    submit()
    click('net-copy')
    page.fill('#f-name', '停运 <test>')
    click('net-none')
    submit()
    # UI-02. Names are escaped and mode controls remain attached to the correct row.
    row = page.locator('.net-line').filter(has_text='停运 <test>')
    assert '当前' in row.inner_text() and '0 / 6' in row.inner_text()
    assert 'kW' in row.inner_text() and 'kVA' in row.inner_text()
    assert row.locator('test').count() == 0
    for action in ('case', 'copy', 'remove-case'):
        assert row.locator(f'[data-action="net-{action}"]').count() == 1
    view('results')
    assert '无负载投入' in page.locator('#page').inner_text()
    view('sequence')
    assert page.locator('[data-drop-step]').count() == 0
    assert '当前工况无负载投入' in page.inner_text('#page')
    assert '本工况未投入' not in page.inner_text('main')
    view('report')
    assert '正常' in page.locator('.report').inner_text()
    view('loads')
    assert page.locator('#load-rows tr').count() == 6
    click('delete-load', 'l3')
    click('confirm')
    assert all('l3' not in c['off'] for c in export()['project']['network']['cases'])
    view('network')
    click('net-remove-case')
    submit()
    click('net-remove-case')
    submit()
    assert not export()['project']['network']['cases']
    click('network-example')
    click('confirm')
    assert '82.88' in page.locator('.net-bar').inner_text()
    page.select_option('#f-activeCase', 'c4')
    save_and_reload()
    assert '123.1' in page.locator('.net-bar').inner_text()
    view('report')
    assert 'Kmax 查表明细' not in page.inner_text('.report')
    page.click('[data-action=report-format][data-id=full]')
    text = page.locator('.report').inner_text()
    for t in ['电力系统负载报告', 'Kmax 查表明细', '工况投入清单', '1.54', '5.3333', '228.63']:
        assert t in text, t
    assert all(t not in text for t in ['采购', '数据库选型', '推荐型号', 'NaN', 'undefined'])
    with pymupdf.open(stream=page.pdf(format='A4', prefer_css_page_size=True), filetype='pdf') as doc:
        text = ''.join(''.join(p.get_text().split()) for p in doc)
        assert '工况投入清单' in text and '228.63' in text
    page.set_viewport_size({'width': 390, 'height': 844})
    for target in ['network', 'project', 'loads', 'sequence', 'results', 'report']:
        view(target)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), target

    # SEQ-01/02. The sample runs one load in step 2 in normal mode and none in emergency.
    view('sequence')
    page.select_option('#f-activeCase', 'c0')
    lane = page.locator('[data-drop-step="2"]')
    delete = lane.locator('[data-action="delete-step"]')
    assert lane.locator('.sequence-load').count() == 1
    assert '送风机' in lane.locator('.sequence-load').inner_text()
    assert '消防泵' not in lane.inner_text()
    assert '本工况未投入' not in page.inner_text('#page')
    assert delete.is_enabled()
    normal = export()['project']
    page.select_option('#f-activeCase', 'c2')
    assert '控制室 UPS' in lane.inner_text()
    assert page.locator('[data-drop-step]').evaluate_all(
        'els => els.map(el => el.dataset.dropStep)') == ['1', '2']
    assert page.locator('[data-move-load="l1"] option').evaluate_all(
        'els => els.map(el => el.value)') == ['1', '2']
    assert export()['project']['network']['cases'][2]['steps'] == [['l1'], ['l5']]
    board = page.inner_text('.sequence-board')
    assert all(text not in board for text in ['本工况未投入', '消防泵', '送风机', '0 项投入'])
    assert page.locator('[data-action="step-up"][data-step="1"]').is_disabled()
    assert page.locator('[data-action="step-down"][data-step="2"]').is_disabled()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.select_option('#f-activeCase', 'c0')
    assert export()['project'] == normal
    assert '送风机' in lane.locator('.sequence-load').inner_text()

    # SEQ-03. New steps in a filtered sequence require a load. Cancelling changes nothing.
    page.select_option('#f-activeCase', 'c4')
    before = export()['project']
    click('add-step')
    page.select_option('#f-stepLoad', 'l6')
    click('close-modal')
    assert export()['project'] == before
    delete.click()
    assert '仅修改当前工况' in page.inner_text('#modal')
    click('close-modal')
    assert export()['project'] == before
    delete.click()
    click('confirm')
    page.wait_for_selector('#modal', state='hidden')
    merged = export()['project']
    assert merged['loads'] == before['loads']
    assert merged['network']['cases'][:4] == before['network']['cases'][:4]
    assert merged['network']['cases'][4]['steps'] == [['l1', 'l2', 'l3', 'l6'], ['l4'], ['l5']]
    click('add-step')
    page.select_option('#f-stepLoad', 'l6')
    click('confirm')
    assert '送风机' in page.locator('[data-drop-step="4"]').inner_text()
    page.select_option('#f-activeCase', 'c2')
    assert page.locator('[data-drop-step="4"]').count() == 0
    page.locator('[data-action="step-down"][data-step="1"]').click()
    moved = export()['project']
    assert moved['network']['cases'][2]['steps'] == [['l5'], ['l1']]
    assert moved['network']['cases'][0] == normal['network']['cases'][0]
    assert moved['loads'] == normal['loads']
    view('loads')
    click('edit-load', 'l5')
    assert page.input_value('#f-step') == '1'
    assert page.locator('#f-step option').count() == 2
    submit()
    # The editor writes the example's implicit default calculation method explicitly.
    next(l for l in moved['loads'] if l['id'] == 'l5')['method'] = 'demand'
    assert export()['project'] == moved

    # SEQ-04. Reopen the saved project and verify a copied mode has independent groups.
    save_and_reload()
    view('sequence')
    assert '走廊照明' in lane.inner_text()
    reopened = export()
    assert reopened['version'] == reopened['project']['version'] == 1
    assert reopened['project'] == moved
    # SEQ-06. Lighting already occupies the last group alone.
    click('add-step')
    page.select_option('#f-stepLoad', 'l1')
    click('confirm')
    page.wait_for_selector('#modal', state='hidden')
    assert not page.locator('.dirty-dot.unsaved').count()
    assert export()['project'] == moved
    page.select_option('#f-activeCase', 'c0')
    assert '送风机' in lane.inner_text()
    page.select_option('#f-activeCase', 'c2')
    view('network')
    click('net-tab', 'cases')
    click('net-copy', 'c2')
    submit()
    view('results')
    view('sequence')
    assert '走廊照明' in lane.inner_text()
    page.select_option('[data-move-load="l1"]', '1')
    assert page.locator('[data-drop-step]').count() == 1
    copied = export()['project']['network']['cases']
    assert copied[:-1] == moved['network']['cases']
    assert copied[-1]['steps'] == [['l5', 'l1']]
    view('network')
    click('net-case', 'c0')
    page.uncheck('[name=enabled][value=l6]')
    submit()
    trimmed = export()['project']['network']['cases']
    assert trimmed[0]['steps'] == [['l1', 'l2'], ['l4'], ['l5']]
    assert trimmed[1:] == copied[1:]
    view('loads')
    click('delete-load', 'l4')
    click('confirm')
    remaining = export()['project']['network']['cases']
    assert remaining[0]['steps'] == [['l1', 'l2'], ['l5']]
    assert all(group and 'l4' not in group for c in remaining for group in c['steps'])
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale='zh-CN'))
            print('Distribution workflow passed.')
        finally:
            browser.close()
