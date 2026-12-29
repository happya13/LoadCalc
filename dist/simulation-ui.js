'use strict';
globalThis.LoadCalcSimulation = function (ui, actions) {
  const { L, fmt, esc, btn } = ui;
  const { state, toast, download } = actions;
  const TS = LoadCalcTimeSeries,
    M = LoadCalcMeasurements;
  const settings = () => state().project.timeSeries ?? { duration: 86400, interval: 900, profiles: [] };
  const editor = LoadCalcProfileEditor(ui, actions, settings, () => Boolean(readings));
  const $ = (s) => document.querySelector('#sim-page ' + s);
  const errors = {
    timeDuration: ['Use 1–31536000 seconds.', '仿真时长须为 1 至 31536000 整秒。'],
    timeInterval: ['The interval must fit within the run.', '窗口必须为正整数秒，且不能超过仿真时长。'],
    timeBins: ['Use at most 100,000 windows.', '窗口数量超过 10 万，请增大窗口或缩短时长。'],
    timeLoad: ['Each cycle must match exactly one load ID.', '每个运行周期的编号须唯一对应一条负载。'],
    timePower: ['Invalid steady power. Recalculate the project.', '稳态功率无效，请重新计算项目。'],
    timeDuplicate: ['Duplicate cycle for a load.', '同一负载只能设置一个周期。'],
    timeStates: ['Each cycle needs 1–32 states.', '每个周期须有 1 至 32 个状态。'],
    timeOffset: ['Invalid start offset.', '首次投入时间须为 0 至 31536000 整秒。'],
    timeName: ['Use 1–60 characters per state name.', '状态名称须为 1 至 60 个字符且不能全为空白。'],
    timeSeconds: ['Invalid state duration.', '状态时长须为 1 至 31536000 整秒。'],
    timeKw: ['Enter 0–1,000,000,000 kW.', '输入有功须在 0 到 10 亿 kW 之间。'],
    timePf: ['Use a displacement PF from 0.1 to 1.', '位移功率因数范围为 0.1 到 1。'],
    timeEvents: ['Over 500,000 state changes. Shorten the run.', '状态切换超过 50 万次，请缩短仿真时长。'],
    csvSize: ['The CSV limit is 10 MiB.', 'CSV 文件最大为 10 MiB。'],
    csvHeader: ['Expected the header start_s,kw.', '首行应为 start_s,kw。'],
    csvRow: ['Enter nonnegative whole seconds and nonnegative kW.', '请填写非负整数起始秒和非负平均功率。'],
    csvCount: ['Use 1–100,000 readings.', '请提供 1 至 10 万条读数。'],
    csvDuplicate: ['Repeated window start.', '窗口起始秒重复。'],
    csvAlignment: ['Reading must start at a full window boundary.', '读数必须对应仿真范围内完整窗口的起点。'],
    invalidSimulation: ['Invalid simulation windows. Recalculate the project.', '仿真窗口数据无效，请重新计算项目。'],
    numericRange: ['Simulation, reading or adjustment out of range.', '仿真、读数或校准结果超出数值范围。'],
    read: ['Cannot read this file.', '无法读取文件。'],
    meterTimeout: ['Reading or exporting timed out. Retry with fewer windows.', '读取或导出超时，请减少窗口数量后重试。'],
    meterFailure: ['Meter processing failed. Check the site files and retry.', '读数处理失败，请检查站点文件并重试。'],
  };
  function message(error) {
    const line = error.line ? L(`Line ${error.line} · `, `第 ${error.line} 行 · `) : '';
    return (
      line +
      (Object.hasOwn(errors, error.code)
        ? L(...errors[error.code])
        : L('Check simulation settings and data.', '请核对仿真时段、运行周期及输入数据。'))
    );
  }
  const quantity = (v, unit) => (v == null ? '—' : fmt(v, 2) + ' ' + unit);
  const span = (s) =>
    s && s % 3600 === 0 ? s / 3600 + ' h' : s && s % 60 === 0 ? s / 60 + ' min' : s + ' s';
  let generation = 0,
    meterRequest,
    worker,
    timer,
    readings,
    sim,
    comparison,
    context,
    cachedKey;
  function stopJob() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function stop() {
    generation++;
    meterRequest?.abort();
    meterRequest = null;
    stopJob();
  }
  function reset() {
    stop();
    readings = sim = comparison = context = cachedKey = null;
  }

  function profileTable(config) {
    const { result } = state();
    const byId = new Map(config.profiles.map((p) => [p.id, p]));
    const rows = result.rows.map(({ load, p }) => {
      const profile = byId.get(load.id);
      const attrs = `data-id="${esc(load.id)}"`;
      const states = profile?.states
        .map((s) => `<span><b>${esc(s.name)}</b> ${quantity(s.kw, 'kW')} · ${span(s.seconds)}</span>`)
        .join('');
      return `<div class="sim-load">
        <div><strong>${esc(load.name)}</strong><small>${esc(load.itemCode || load.id)} · ${L('Static', '稳态')} ${quantity(p, 'kW')}</small></div>
        <div>${
          profile
            ? `<small>${L('Start', '首次投入')} +${span(profile.offset)} · ${L('Cycle', '周期')} ${span(profile.states.reduce((n, s) => n + s.seconds, 0))}</small>
          <div class="sim-states">${states}</div>`
            : L('Constant', '恒定')
        }</div>
        <div class="actions">${btn(profile ? L('Edit cycle', '编辑周期') : L('Set cycle', '设置周期'), 'sim-edit', profile ? 'edit' : 'plus', 'small', attrs)}
        ${profile ? btn(L('Remove', '移除'), 'sim-remove', '', 'small', attrs) : ''}</div>
      </div>`;
    });
    return `<section class="card"><div class="card-head"><h2>${L('Operating cycles', '设备运行周期')}</h2>
      <button class="btn small" data-view="loads">${L('Load schedule', '负载清单')}</button></div>
      <div class="card-body sim-loads">${rows.join('') || L('No active loads.', '当前工况无投入负载。')}</div></section>`;
  }
  function page() {
    const config = settings();
    const { project, result } = state();
    const active = new Set(result.rows.map((r) => r.load.id));
    const count = config.profiles.filter((p) => active.has(p.id)).length;
    const sample =
      project.code === 'LC-TIME-01' &&
      result.modeId === 'production' &&
      config.duration === 28800 &&
      config.interval === 900;
    return `<div id="sim-page" class="stack">
      <section class="card">
        <div class="card-head"><div><h2>${L('Active power over time', '有功负载曲线')}</h2>
        <div class="sim-note">${L('Duration', '仿真时长')} ${span(config.duration)} · ${L('Demand interval', '需量窗口')} ${span(config.interval)} · ${L('Cyclic loads', '已设周期')} ${count} / ${active.size}</div></div>
        <div class="actions">${btn(L('Open example', '打开时序示例'), 'time-example')}
        ${btn(L('Set period', '设置时段'), 'sim-settings', 'edit')}
        ${project.timeSeries ? btn(L('Remove simulation settings', '移除时序配置'), 'sim-clear', '', 'small') : ''}
        ${btn(L('Export CSV', '导出曲线 CSV'), 'sim-export', 'download', 'primary', 'disabled')}</div></div>
        <div class="card-body">
          <div id="sim-summary" role="status">${L('Calculating…', '正在计算…')}</div><div id="sim-chart"></div>
          ${config.duration % config.interval ? `<p class="sim-note">${L('The partial window is excluded from demand and meter comparisons.', '末尾不足一窗，不计入需量和实测对比。')}</p>` : ''}
        </div>
      </section>
      <section class="card"><div class="card-head"><h2>${L('Meter comparison & calibration', '实测对比与校准')}</h2>
      <div class="actions">${btn(L('CSV template', '下载模板'), 'sim-template', 'download', 'small')}
      ${sample ? btn(L('Load sample readings', '载入模拟读数'), 'sim-example-readings', '', 'small', 'disabled') : ''}
      ${btn(L('Import meter CSV', '导入实测 CSV'), 'sim-import', 'folder', 'small', 'disabled')}
      <input type="file" id="sim-file" accept=".csv,text/csv" hidden></div></div>
      <div class="card-body"><div class="sim-note"><code>start_s,kw</code> · ${L(`Start (s), mean power per ${config.interval} s (kW)`, `起始时间（秒），每 ${config.interval} 秒平均功率（kW）`)}</div>
      <div id="sim-progress" role="status" hidden>${L('Processing CSV…', '正在处理 CSV…')}
        ${btn(L('Cancel', '取消'), 'sim-cancel', '', 'small')}</div>
      <div id="sim-file-error" role="alert" hidden></div><div id="sim-meter" aria-live="polite"></div>
      </div></section>
      ${profileTable(config)}
    </div>`;
  }
  function summary() {
    const at = (t) => L('At ', '始于 ') + t + ' s';
    const metric = (name, value, unit, detail) =>
      `<div><span>${name}</span><strong>${fmt(value, 2)} <small>${unit}</small></strong><span>${detail}</span></div>`;
    return `<div class="sim-metrics">
      ${metric(L('Energy', '累计电量'), sim.energyKwh, 'kWh', L('Mean ', '平均 ') + quantity(sim.averageKw, 'kW'))}
      ${metric(L('Maximum demand', '最大需量'), sim.maxDemandKw, 'kW', at(sim.demandAt))}
      ${metric(L('Active peak', '有功峰值'), sim.peakKw, 'kW', at(sim.peakAt))}
      ${metric(L('Apparent peak', '视在峰值'), sim.peakKva, 'kVA', at(sim.peakKvaAt))}
      ${metric(L('Highest phase current', '最大相电流'), sim.peakA, 'A', at(sim.peakAAt))}
    </div>`;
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
  function draw() {
    $('#sim-meter').innerHTML = comparisonText();
    LoadCalcProfileChart(ui, $('#sim-chart'), sim, comparison);
  }
  function fileError(error) {
    const el = $('#sim-file-error');
    el.hidden = !error;
    el.textContent = error ? message(error) : '';
  }
  async function processMeter(operation, file, previous) {
    meterRequest?.abort();
    const current = new AbortController();
    const { signal } = current;
    meterRequest = current;
    $('#sim-progress').hidden = false;
    $('[data-action="sim-export"]').disabled = true;
    fileError(null);
    // File.text() cannot be aborted. Release the controls even if it never settles.
    const timeout = setTimeout(() => {
      if (meterRequest !== current) return;
      fileError({ code: 'meterTimeout' });
      finishMeter();
    }, 30000);
    signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      if (operation === 'export') {
        const csv = await LoadCalcMeterJobs.run({ operation, simulation: sim, comparison }, signal);
        if (!signal.aborted) download(csv, 'loadcalc-profile.csv');
        return;
      }
      if (file && file.size > M.limits.bytes) throw { code: 'csvSize' };
      const text = previous?.text ?? (file
        ? await file.text()
        : await fetch('time-example.csv', { signal }).then((r) => {
            if (!r.ok) throw { code: 'read' };
            return r.text();
          }));
      if (signal.aborted) return;
      const next = await LoadCalcMeterJobs.run({ operation, simulation: sim, text }, signal);
      if (signal.aborted) return;
      readings = previous ?? { text, name: file ? file.name : L('Synthetic readings', '教学模拟读数') };
      comparison = next;
      draw();
    } catch (e) {
      if (meterRequest === current) fileError(e.code ? e : { code: 'read' });
    } finally {
      clearTimeout(timeout);
      if (meterRequest === current) finishMeter();
    }
  }
  function finishMeter() {
    meterRequest?.abort();
    meterRequest = null;
    $('#sim-progress').hidden = true;
    $('[data-action="sim-export"]').disabled = !sim;
  }
  function checkContext() {
    const config = settings();
    const scope = JSON.stringify([state().result.modeId, config.duration, config.interval]);
    if (scope !== context) {
      if (readings)
        toast(
          L('Meter readings cleared after the mode or period changed.', '工况或时段改变，已清除实测读数。'),
        );
      // A mode may change and change back on another page, reusing the same simulation.
      readings = comparison = null;
      context = scope;
    }
  }
  function validSimulation(value, { duration, interval }) {
    if (value?.duration !== duration || value.interval !== interval) return false;
    try {
      M.checkSimulation(value);
    } catch {
      return false;
    }
    const { energyKwh, averageKw, peakKw, peakKva, peakA, maxDemandKw, demandAt, bins } = value;
    const totals = [energyKwh, averageKw, peakKw, peakKva, peakA, maxDemandKw];
    if (!totals.every((n) => Number.isFinite(n) && n >= 0)) return false;
    const times = [value.peakAt, value.peakKvaAt, value.peakAAt, demandAt];
    if (!times.every((t) => Number.isInteger(t) && t >= 0 && t < duration)) return false;
    // Demand excludes any partial final window. A tie belongs to the earliest full window.
    let peak = 0, demand = bins[0], kwSeconds = 0;
    for (const bin of bins) {
      if (bin.kvar === undefined || bin.peakKw === undefined) return false;
      const width = bin.end - bin.start;
      kwSeconds += bin.kw * width;
      peak = Math.max(peak, bin.peakKw);
      if (width === interval && bin.kw > demand.kw) demand = bin;
    }
    if (peak !== peakKw || demand.kw !== maxDemandKw || demand.start !== demandAt) return false;

    // The engine integrates unrounded spans. Rebuilding from window means also rounds once per bin.
    const tolerance = (bins.length + 8) * Number.EPSILON;
    const close = (a, b, floor = 2 * Number.MIN_VALUE) =>
      Math.abs(a - b) <= Math.max(floor, tolerance * Math.max(a, b));
    if (!Number.isFinite(kwSeconds) || !close(averageKw, kwSeconds / duration)) return false;
    // A subnormal mean can round to zero even if the combined energy remains representable.
    const energyFloor = 2 * Number.MIN_VALUE * Math.max(1, duration / 3600);
    if (!close(energyKwh, kwSeconds / 3600, energyFloor)) return false;

    // At peak kVA the largest phase carries at least the mean and at most the whole load.
    if (peakKva < peakKw && !close(peakKva, peakKw)) return false;
    const { phases = 3, voltage } = state().project;
    const totalAmps = peakKva * (1000 * Math.sqrt(phases) / voltage);
    if (peakA < totalAmps / phases && !close(peakA, totalAmps / phases)) return false;
    if (peakA > totalAmps && !close(peakA, totalAmps)) return false;

    // The engine retains the first timestamp across successive relative ties of at most 1e-12.
    const window = bins[Math.floor(value.peakAt / interval)];
    const remaining = Math.min(TS.limits.events, duration - value.peakAt);
    return peakKw - window.peakKw <= remaining * (1e-12 * peakKw);
  }
  function enableResults(enabled) {
    for (const k of ['import', 'export', 'example-readings']) {
      const el = $('[data-action="sim-' + k + '"]');
      if (el) el.disabled = !enabled;
    }
  }
  function mount() {
    const { project, result } = state();
    const config = settings(),
      ticket = generation;
    let settled = false;
    $('#sim-file').onchange = (e) => {
      const file = e.target.files[0];
      if (file) processMeter('compare', file);
    };
    const key = JSON.stringify([project, config]);
    function done(value, error) {
      if (settled || generation !== ticket) return;
      settled = true;
      stopJob();
      if (error) {
        cachedKey = sim = comparison = null;
        enableResults(false);
        $('#sim-summary').innerHTML = '<span role="alert">' + esc(message(error)) + '</span> ' +
          btn(L('Retry simulation', '重新仿真'), 'sim-retry', '', 'small');
        return;
      }
      if (sim !== value) comparison = null;
      cachedKey = key;
      sim = value;
      $('#sim-summary').innerHTML = summary();
      draw();
      enableResults(true);
      if (readings && !comparison) processMeter('compare', null, readings);
    }
    if (key === cachedKey && sim) return done(sim);
    sim = comparison = null;
    function fallback() {
      if (settled || generation !== ticket) return;
      stopJob();
      let value;
      try {
        value = TS.withEngine(ui.E).simulate(project, config, result);
      } catch (error) {
        return done(null, error || { code: 'invalidSimulation' });
      }
      if (!validSimulation(value, config)) return done(null, { code: 'invalidSimulation' });
      done(value);
    }
    // The steady-only preview is inexpensive. Move long schedules off the UI thread.
    if (!config.profiles.length && config.duration / config.interval < 1000) return fallback();
    try {
      const job = new Worker('simulation-worker.js');
      worker = job;
      job.onmessage = ({ data }) => {
        if (worker !== job) return;
        const code = data?.error?.code;
        if (typeof code === 'string' && code.startsWith('time')) return done(null, data.error);
        // Custom methods may only exist on the main thread. Retry malformed responses locally once.
        if (data?.error || !validSimulation(data?.simulation, config)) return fallback();
        done(data.simulation);
      };
      job.onerror = job.onmessageerror = (e) => {
        e.preventDefault();
        if (worker === job) fallback();
      };
      timer = setTimeout(fallback, 15000);
      job.postMessage({ project, config });
    } catch {
      fallback();
    }
  }
  function handle(data) {
    switch (data.action) {
      case 'sim-retry':
        stop();
        $('#sim-summary').textContent = L('Calculating…', '正在计算…');
        return mount();
      case 'sim-import':
        $('#sim-file').value = '';
        return $('#sim-file').click();
      case 'sim-example-readings':
        return processMeter('compare');
      case 'sim-cancel':
        return finishMeter();
      case 'sim-forget':
        finishMeter();
        readings = comparison = null;
        fileError(null);
        return draw();
      case 'sim-export':
        return processMeter('export');
      case 'sim-template': {
        const { duration, interval } = settings();
        const rows = Array.from({ length: Math.floor(duration / interval) }, (_, i) => i * interval + ',');
        return download(['start_s,kw', ...rows].join('\r\n') + '\r\n', 'loadcalc-meter-template.csv');
      }
      default:
        return editor.handle(data);
    }
  }
  return { ...editor, page, mount, handle, reset, stop, message, checkContext };
};
