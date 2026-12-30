"""Check representative pump readings, curve lookup and pressure consent in a fresh browser."""
import json
import os

from playwright.sync_api import expect, sync_playwright
from workbench_actions import click_action


def check(page):
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_default_timeout(15000)
    page.goto(os.environ.get('LOADCALC_URL', 'http://127.0.0.1:4173/'), wait_until='domcontentloaded')

    def select(key, value):
        page.select_option('#f-' + key, value)

    def fill(key, value):
        page.fill('#f-' + key, str(value))

    def save():
        page.click('#load-form button[type=submit]')
        expect(page.locator('#load-form')).not_to_be_visible()

    def exported_point():
        with page.expect_download() as download:
            click_action(page, 'export')
        project = json.loads(download.value.path().read_text(encoding='utf-8'))['project']
        load = next(load for load in project['loads'] if load['name'] == '泵站试验')
        assert 'curveReadings' not in load and 'powerBasis' not in load
        return load['motorPoint']

    page.locator('[data-view=loads]').first.click()
    click_action(page, 'add-load')
    preview = page.locator('#method-preview')
    edit = page.locator('[data-entry]').filter(has_text='泵站试验').locator('[data-action=edit-load]')
    fill('name', '泵站试验')
    select('method', '_motorPoint')
    select('shaftSource', 'pump')
    for key, value in [('kw', 15), ('efficiency', 92), ('pf', 0.8), ('ratedPf', 0.85),
                       ('pointEfficiency', 85), ('drivenEfficiency', 70), ('fluidDensity', 1000)]:
        fill(key, value)
    select('drivenEfficiencySource', 'measured')
    select('efficiencySource', 'manufacturer')

    select('flowSource', 'balance')
    fill('volumeM3', 1)
    fill('elapsedSeconds', 60)
    expect(page.locator('#flow-preview')).to_contain_text('60 m³/h')
    expect(page.locator('#duty-picker')).to_be_hidden()
    select('flowSource', 'affinity')
    fill('referenceFlowM3h', 90)
    fill('referenceRpm', 1500)
    fill('actualRpm', 1000)
    page.check('#f-similar')
    expect(page.locator('#flow-preview')).to_contain_text('60 m³/h')
    fill('actualRpm', 950)
    expect(page.locator('#f-similar')).not_to_be_checked()
    select('flowSource', 'measured')
    samples = '0,0\n60,20\n50,18\n70,22'
    page.click('#duty-picker summary')
    page.fill('#duty-readings', samples)
    expect(page.locator('#duty-apply')).to_be_disabled()
    page.check('#duty-zero')
    fill('minFlowM3h', 55)
    expect(page.locator('#duty-apply')).to_be_disabled()
    fill('minFlowM3h', 45)
    page.click('#duty-apply')
    expect(page.locator('#f-flowM3h')).to_have_value('60')
    expect(page.locator('#f-headM')).to_have_value('20')
    expect(preview).to_contain_text('5.49 kW')

    select('curveMode', 'curve')
    expect(page.locator('#f-drivenEfficiencySource')).to_have_value('')
    select('drivenEfficiencySource', 'manufacturer')
    fill('pumpCurve', '40,24,64\n40,16,76')
    expect(page.locator('#f-pumpCurve')).to_have_attribute('aria-invalid', 'true')
    fill('pumpCurve', '40,24,64\n80,16,76')
    expect(page.locator('#curve-preview')).to_contain_text('泵效率 70%')
    page.click('#modal [data-lang=en]')
    expect(page.locator('#duty-readings')).to_have_value(samples)
    expect(page.locator('#duty-zero')).to_be_checked()
    expect(preview).to_contain_text('zero-flow rows excluded')
    page.click('#modal [data-lang=zh]')
    save()
    point = exported_point()
    assert point['dutySelection'] == {'total': 4, 'line': 2, 'zeroLines': [1], 'flowM3h': 60, 'headM': 20}
    assert point['pumpCurve'] == [[40, 24, 64], [80, 16, 76]]
    assert point['pumpFlow'] == {'source': 'measured'}

    # Reopening keeps the applied pair and exclusion record. Raw samples expire on close.
    edit.click()
    expect(page.locator('#duty-readings')).to_have_value('')
    expect(preview).to_contain_text('已排除零流量行')
    select('headMode', 'pressure')
    select('inType', 'gauge')
    select('outType', 'gauge')
    select('basis', 'flange')
    fill('inKpa', 0)
    fill('outKpa', 196)
    consent = page.locator('#f-acceptPartial')
    expect(preview).to_contain_text('确认采用')
    consent.check()
    page.click('#modal [data-lang=en]')
    expect(consent).to_be_checked()
    page.click('#modal [data-lang=zh]')
    fill('outKpa', 198)
    expect(consent).not_to_be_checked()
    consent.check()
    expect(preview).to_contain_text('5.55 kW')

    messages = []

    def confirm_removal(dialog):
        messages.append(dialog.message)
        dialog.accept()

    page.once('dialog', confirm_removal)
    save()
    assert len(messages) == 1 and '零流量排除记录' in messages[0]
    pressure = exported_point()
    assert not {'dutySelection', 'pumpFlow', 'headM'}.intersection(pressure)
    assert pressure['pumpCurve'] == point['pumpCurve']
    assert pressure['pumpPressure']['outKpa'] == 198 and pressure['pumpPressure']['acceptPartial']
    assert pressure['fluidDensity'] == 1000 and pressure['pumpPressure']['flowSource'] == 'measured'
    edit.click()
    expect(consent).to_be_checked()
    expect(preview).to_contain_text('5.55 kW')
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        try:
            check(browser.new_page(locale='zh-CN'))
            print('Motor editor module checks passed.')
        finally:
            browser.close()
