"""Precision features, invalid inputs and printable evidence in a fresh Chromium profile."""
from playwright.sync_api import expect, sync_playwright
import json
import os
from workbench_actions import click_action
import pymupdf


def check(page):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/'))

    def click(action):
        click_action(page, action)

    def view(target):
        page.locator(f'[data-view="{target}"]').first.click()

    def edit(row):
        page.click(f'[data-action=edit-load][data-id=l{row}]')

    def submit():
        page.click('#load-form button[type=submit]')
        assert not page.locator('#modal').is_visible(), page.locator('#modal-error').inner_text()

    view('loads')
    edit(1)
    page.fill('#f-itemCode', 'A1')
    page.select_option('#f-phase', 'L1')
    page.click('.eng-thd summary')
    page.fill('#f-thdi', '60')
    page.select_option('#f-pfBasis', 'true')
    page.click('#load-form button[type=submit]')
    assert '超过 1' in page.inner_text('#modal-error')
    page.fill('#f-thdi', '20')
    submit()
    edit(2)
    page.fill('#f-itemCode', 'a1')
    page.click('#load-form button[type=submit]')
    assert '不得重复' in page.inner_text('#modal-error')
    page.once('dialog', lambda dialog: dialog.accept())
    click('close-modal')
    edit(3)
    page.select_option('#f-timing', 'two')
    page.fill('#f-startDelay', '1')
    page.fill('#f-startSeconds', '2')
    page.fill('#f-secondAmps', '50')
    page.fill('#f-secondPf', '0.85')
    page.fill('#f-secondSeconds', '3')
    submit()
    click('save')
    expect(page.locator('#toast')).to_have_text('项目已保存到此浏览器。')
    page.reload()
    page.select_option('#f-phases', '1')
    assert page.input_value('#f-phases') == '3'
    with page.expect_download() as dl:
        click('export')
    data = json.loads(dl.value.path().read_text(encoding='utf8'))
    assert data['version'] == data['project']['version'] == 1
    assert data['project']['loads'][2]['secondAmps'] == 50
    view('results')
    for target in ['计算复核', '敏感性分析', '电机分段启动', '基波中性线电流', 'L1', 'THDi']:
        assert target in page.inner_text('#page'), target
    view('network')
    click('quality-example')
    click('confirm')
    # Measure actual work across both reports, the analysis view and both languages.
    page.evaluate("""() => {
      window.rebuilds = { calculation: 0, report: 0 };
      for (const [module, method, key] of [
        [LoadCalc, 'calculate', 'calculation'], [LoadCalcReportData, 'build', 'report']
      ]) {
        const run = module[method];
        module[method] = (...args) => { window.rebuilds[key]++; return run(...args); };
      }
    }""")
    def metrics():
        return page.locator('.load-metrics strong, .load-metrics .mode-max b').all_text_contents()

    view('results')
    expected = metrics()
    assert len(expected) == 8
    view('report')
    assert metrics() == expected
    standard = page.inner_text('.report')
    assert '253.35' in standard and '346.36' in standard and '敏感性分析' not in standard
    page.click('[data-action=report-format][data-id=full]')
    assert metrics() == expected
    report = page.inner_text('.report')
    for value in ['151.09', '39.55', '22.66%', '253.35', '384.35', '3 – 4']:
        assert value in report, value
    assert all(value not in report for value in ['NaN', 'undefined', '采购', '推荐型号'])
    page.click('[data-lang=en]')
    assert 'Sensitivity' in page.inner_text('.report')
    assert metrics() == expected
    page.click('[data-action=report-format][data-id=standard]')
    assert metrics() == expected and 'Sensitivity' not in page.inner_text('.report')
    assert page.evaluate('window.rebuilds') == {'calculation': 0, 'report': 1}
    page.select_option('#f-activeCase', 'c4')
    assert metrics() != expected
    assert page.evaluate('window.rebuilds') == {'calculation': 1, 'report': 2}
    page.click('[data-action=report-format][data-id=full]')
    page.set_viewport_size({'width': 390, 'height': 844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    # A large project must use the bundled worker and reuse the result in both languages.
    workers = []
    page.on('worker', lambda worker: workers.append(worker.url))
    large = page.evaluate("""() => {
      const p = LoadCalc.defaults();
      p.loads = Array.from({length: 50}, (_,i) => ({...p.loads[i % 5], id: 'load-'+i}));
      return p;
    }""")
    assert large['version'] == 1
    page.locator('#file-input').set_input_files({
        'name': 'large.json', 'mimeType': 'application/json', 'buffer': json.dumps(large).encode()
    })
    click('confirm')
    view('results')
    page.wait_for_selector('.trial-list')
    assert len(workers) == 1 and workers[0].endswith('/trial-worker.js')
    assert page.locator('.trial-list li').count() == 3
    page.click('[data-lang=zh]')
    view('report')
    page.click('[data-action=report-format][data-id=full]')
    assert '敏感性分析' in page.inner_text('.report') and len(workers) == 1
    assert page.locator('#trial-pending').count() == 0

    # Hold the next worker indefinitely so beforeprint must supply the trials.
    page.route('**/trial-worker.js', lambda route: route.fulfill(
        content_type='application/javascript', body='self.onmessage = () => {};'
    ))
    large['loads'] *= 4
    large['loads'] = [dict(load, id=f'print-{i}') for i, load in enumerate(large['loads'])]
    page.locator('#file-input').set_input_files({
        'name': 'print.json', 'mimeType': 'application/json', 'buffer': json.dumps(large).encode()
    })
    click('confirm')
    view('report')
    page.click('[data-action=report-format][data-id=full]')
    assert page.locator('#trial-pending').count() == 1
    with pymupdf.open(stream=page.pdf(format='A4'), filetype='pdf') as pdf:
        text = ''.join(sheet.get_text() for sheet in pdf)
        assert '敏感性分析' in text and '正在计算敏感性' not in text
    assert page.locator('#trial-pending').count() == 0
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        try:
            check(browser.new_page(locale='zh-CN'))
            print('Electrical workflow passed.')
        finally:
            browser.close()
