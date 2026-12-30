'use strict';
// Optional meter interface. Neither a comparison nor its source CSV enters the project.
globalThis.LoadCalcMeterPanel = function (ui, actions, { $, csv, settings, simulation, draw, quantity }) {
  const { L, fmt, esc, btn } = ui;
  const { state, toast, download } = actions;
  let readings, comparison, scope;
  const errors = {
    csvSize: ['The CSV limit is 10 MiB.', 'CSV 文件最大为 10 MiB。'],
    csvHeader: ['Expected the header start_s,kw.', '首行应为 start_s,kw。'],
    csvRow: ['Enter nonnegative whole seconds and nonnegative kW.', '请填写非负整数起始秒和非负平均功率。'],
    csvCount: ['Use 1–100,000 readings.', '请提供 1 至 10 万条读数。'],
    csvDuplicate: ['Repeated window start.', '窗口起始秒重复。'],
    csvAlignment: ['Reading must start at a full window boundary.', '读数必须对应仿真范围内完整窗口的起点。'],
    read: ['Cannot read this file.', '无法读取文件。'],
  };
  function describeError(failure) {
    const code = failure?.code || 'read';
    if (!Object.hasOwn(errors, code)) return;
    const line = failure?.line ? L(`Line ${failure.line} · `, `第 ${failure.line} 行 · `) : '';
    return line + L(...errors[code]);
  }
  function panel(status) {
    const config = settings();
    const { project, result } = state();
    const sample =
      project.code === 'LC-TIME-01' &&
      result.modeId === 'production' &&
      config.duration === 28800 &&
      config.interval === 900;
    return `<section class="card"><div class="card-head"><h2>${L('Meter comparison & calibration', '实测对比与校准')}</h2>
      <div class="actions">${btn(L('CSV template', '下载模板'), 'sim-template', 'download', 'small')}
      ${sample ? btn(L('Load sample readings', '载入模拟读数'), 'sim-example-readings', '', 'small', 'disabled') : ''}
      ${btn(L('Import meter CSV', '导入实测 CSV'), 'sim-import', 'folder', 'small', 'disabled')}
      <input type="file" id="sim-file" accept=".csv,text/csv" hidden></div></div>
      <div class="card-body"><div class="sim-note"><code>start_s,kw</code> · ${L(`Start (s), mean power per ${config.interval} s (kW)`, `起始时间（秒），每 ${config.interval} 秒平均功率（kW）`)}</div>
      ${status}<div id="sim-meter" aria-live="polite"></div>
      </div></section>`;
  }
  function comparisonText() {
    if (!comparison) return '';
    const { count, coveragePct, calibration: c, raw } = comparison;
    const profiles = new Set(settings().profiles.map((p) => p.id));
    const inferred = state().result.rows.some((r) => r.operatingPoint?.shaftSource === 'input' && !profiles.has(r.load.id));
    const row = (
      name,
      m,
    ) => `<tr><td>${name}</td><td>${quantity(m.wapePct, '%')}</td><td>${quantity(m.maeKw, 'kW')}</td>
      <td>${quantity(m.biasKw, 'kW')}</td><td>${quantity(m.peakErrorKw, 'kW')}</td></tr>`;
    return `<div class="sim-tail"><strong>${esc(readings.name)} · ${count} ${L('windows', '个窗口')} · ${L('Coverage', '覆盖率')} ${quantity(coveragePct, '%')}</strong>
      ${btn(L('Clear readings', '清除读数'), 'sim-forget', '', 'small')}</div>
      ${inferred ? `<p class="notice blue">${L('Validate inferred motor loads with independent readings.', '电机负载由实测功率反推，请用独立读数验证。')}</p>` : ''}
      <div class="table-wrap"><table><thead><tr><th>${L('Scope', '统计范围')}</th><th>WAPE</th><th>${L('Mean absolute error', '平均绝对误差')}</th>
      <th>${L('Mean bias', '平均偏差')}</th><th>${L('Demand peak error', '需量峰值偏差')}</th></tr></thead>
      <tbody>${row(L('All matched · original', '全部匹配 · 原始'), raw)}
      ${c ? row(L('Holdout · original', '验证段 · 原始'), c.before) + row(L('Holdout · trial', '验证段 · 校准试算'), c.after) : ''}</tbody></table></div>
      ${raw.wapePct === null || c?.before.wapePct === null ? `<p class="sim-note">${L('WAPE is unavailable for zero metered energy.', '实测电量为零时无法计算 WAPE。')}</p>` : ''}
      ${
        c
          ? `<p class="notice blue">${L(
              `Trial factor ×${fmt(c.factor, 5)} · ${c.trainingCount} training windows · ${c.validationCount} validation windows`,
              `校准系数 ×${fmt(c.factor, 5)} · 拟合 ${c.trainingCount} 窗 · 验证 ${c.validationCount} 窗`,
            )}
        ${c.after.maeKw >= c.before.maeKw ? L(' No reduction in holdout mean absolute error.', ' 验证段平均绝对误差未降低。') : ''}</p>`
          : `<p class="sim-note">${count < 4
              ? L('Calibration requires 4 matched windows.', '校准至少需匹配 4 个窗口。')
              : L('Calibration requires positive modeled and metered energy.', '校准要求拟合段的计算和实测电量均大于零。')}</p>`
      }`;
  }

  function refresh() {
    $('#sim-meter').innerHTML = comparisonText();
    draw();
  }
  function compare(file, previous) {
    const series = simulation();
    if (!series) return;
    return csv.run(async (signal) => {
      if (file && file.size > LoadCalcMeasurements.limits.bytes) throw { code: 'csvSize' };
      const text = previous?.text ?? (file
        ? await file.text()
        : await fetch('time-example.csv', { signal }).then((response) => {
            if (!response.ok) throw { code: 'read' };
            return response.text();
          }));
      if (signal.aborted) return;
      const value = await LoadCalcMeterJobs.run({ operation: 'compare', simulation: series, text }, signal);
      const source = previous ?? { text, name: file ? file.name : L('Synthetic readings', '教学模拟读数') };
      return { source, value };
    }, ({ source, value }) => {
      // A failed, cancelled or superseded import leaves the last successful comparison intact.
      readings = source;
      comparison = value;
      refresh();
    }, describeError);
  }
  function reset() {
    readings = comparison = scope = null;
  }
  function checkContext(modeId, { duration, interval }) {
    const next = JSON.stringify([modeId, duration, interval]);
    if (scope === next) return;
    csv.stop();
    if (readings)
      toast(L('Meter readings cleared after the mode or period changed.', '工况或时段改变，已清除实测读数。'));
    // A mode can change and change back before the chart is mounted again.
    reset();
    scope = next;
  }
  function enableImports(ready) {
    for (const action of ['import', 'example-readings']) {
      const el = $('[data-action="sim-' + action + '"]');
      if (el) el.disabled = !ready;
    }
  }
  function invalidate() {
    comparison = null;
    enableImports(false);
    $('#sim-meter').innerHTML = '';
  }
  function mount() {
    $('#sim-file').onchange = (event) => {
      const file = event.target.files[0];
      if (file) return compare(file);
    };
    enableImports(true);
    $('#sim-meter').innerHTML = comparisonText();
    if (readings && !comparison) return compare(null, readings);
  }
  function handle(action) {
    switch (action) {
      case 'sim-import':
        $('#sim-file').value = '';
        return $('#sim-file').click();
      case 'sim-example-readings':
        return compare();
      case 'sim-forget':
        csv.cancel();
        csv.clearError();
        readings = comparison = null;
        return refresh();
      case 'sim-template': {
        const { duration, interval } = settings();
        const rows = Array.from({ length: Math.floor(duration / interval) }, (_, i) => i * interval + ',');
        return download(['start_s,kw', ...rows].join('\r\n') + '\r\n', 'loadcalc-meter-template.csv');
      }
    }
  }
  return {
    panel, mount, handle, reset, checkContext, invalidate,
    get comparison() { return comparison; },
    get hasReadings() { return Boolean(readings); },
  };
};
