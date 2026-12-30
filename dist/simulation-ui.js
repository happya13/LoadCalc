'use strict';
globalThis.LoadCalcSimulation = function (ui, actions) {
  const { L, fmt, esc, btn } = ui;
  const { state, toast, download } = actions;
  const enabled = ui.features?.simulation !== false;
  const TS = LoadCalcTimeSeries;
  const settings = () => state().project.timeSeries ?? { duration: 86400, interval: 900, profiles: [] };
  const $ = (s) => document.querySelector('#sim-page ' + s);
  const quantity = (v, unit) => (v == null ? '—' : fmt(v, 2) + ' ' + unit);
  let generation = 0, worker, timer, sim, cachedKey;
  const simulation = () => sim;
  const csv = LoadCalcSimulationCsv(ui, { $, download, simulation });
  const meter = enabled && ui.features?.measurements !== false
    ? LoadCalcMeterPanel(ui, actions, { $, csv, settings, simulation, draw, quantity })
    : null;
  const review = TS.createCycleReview();
  const editor = LoadCalcProfileEditor(ui, actions, settings, () => Boolean(meter?.hasReadings), reviewNote);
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
    invalidSimulation: ['Invalid simulation windows. Recalculate the project.', '仿真窗口数据无效，请重新计算项目。'],
    methodConfig: ['Check the local calculation methods in config/methods.js and reload.',
      '请检查本地算法配置 config/methods.js，随后重新加载。'],
    numericRange: ['Simulation values are outside the numeric range.', '仿真数据超出数值范围。'],
  };
  function message(error) {
    return Object.hasOwn(errors, error.code)
      ? L(...errors[error.code])
      : L('Check simulation settings and data.', '请核对仿真时段、运行周期及输入数据。');
  }
  const span = (s) =>
    s && s % 3600 === 0 ? s / 3600 + ' h' : s && s % 60 === 0 ? s / 60 + ' min' : s + ' s';
  function stopJob() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  function stop() {
    generation++;
    csv.stop();
    stopJob();
  }
  function reset() {
    stop();
    review.clear();
    meter?.reset();
    sim = cachedKey = null;
  }

  function reviewNote(id, controls = false) {
    const change = review.change(id);
    if (!change) return '';
    const { previous, current, changed } = change;
    const fields = [
      ['kw', L('Steady contribution', '稳态贡献'), ' kW'],
      ['pf', L('Effective displacement PF', '折算后位移 PF'), ''],
      ['localKw', L('Local demand', '本地需求'), ' kW'],
      ['localPf', L('Local displacement PF', '本地位移 PF'), ''],
      ['phase', L('Phase', '相别'), ''],
      ['thdi', 'THDi', '%'],
    ];
    const show = (value) => typeof value === 'number' ? fmt(value, 6) : esc(value || L('Balanced', '均分'));
    const changes = fields
      .filter(([key]) => changed.includes(key))
      .map(([key, label, unit]) => `${label} ${show(previous[key])} → ${show(current[key])}${unit}`);
    return `<div class="sim-review" tabindex="-1">
      <strong>${L('Review this cycle', '请复核独立周期')}</strong>
      <div>${changes.join(' · ')}</div>
      <div>${L('State kW and PF are unchanged. Phase and THDi follow the load.', '各状态的 kW 和位移 PF 保持原值。相别和 THDi 跟随负载。')}</div>
      ${controls ? btn(L('Keep independent values', '保留独立周期'), 'sim-keep', '', 'small', `data-id="${esc(id)}"`) : ''}
      </div>`;
  }
  function profileRows(config) {
    const { result } = state();
    const byId = new Map(config.profiles.map((p) => [p.id, p]));
    const rows = result.rows.map(({ load, p }) => {
      const profile = byId.get(load.id);
      const attrs = `data-id="${esc(load.id)}"`;
      const states = profile?.states
        .map((s) => `<span><b>${esc(s.name)}</b> ${quantity(s.kw, 'kW')} · PF ${fmt(s.pf, 4)} · ${span(s.seconds)}</span>`)
        .join('');
      const editLabel = review.needsReview(load.id)
        ? L('Review and edit', '复核与重置')
        : profile ? L('Edit cycle', '编辑周期') : L('Set cycle', '设置周期');
      return `<div class="sim-load">
        <div><strong>${esc(load.name)}</strong><small>${esc(load.itemCode || load.id)} · ${L('Steady contribution', '稳态贡献')} ${quantity(p, 'kW')}</small></div>
        <div>${
          profile
            ? `<small><b>${L('Independent cycle', '独立周期')}</b> · ${L('Start', '首次投入')} +${span(profile.offset)} · ${L('Cycle', '周期')} ${span(profile.states.reduce((n, s) => n + s.seconds, 0))}</small>
          <div class="sim-states">${states}</div>${reviewNote(load.id, true)}`
            : L('Follows steady demand', '跟随稳态')
        }</div>
        <div class="actions">${btn(editLabel, 'sim-edit', profile ? 'edit' : 'plus', 'small', attrs)}
        ${profile ? btn(L('Remove', '移除'), 'sim-remove', '', 'small', attrs) : ''}</div>
      </div>`;
    });
    return rows.join('') || L('No active loads.', '当前工况无投入负载。');
  }
  function profileTable(config) {
    return `<section class="card"><div class="card-head"><h2>${L('Operating cycles', '设备运行周期')}</h2>
      <button class="btn small" data-view="loads">${L('Load schedule', '负载清单')}</button></div>
      <div class="card-body sim-loads">${profileRows(config)}</div></section>`;
  }
  function page() {
    if (!enabled) return '';
    const config = settings();
    const { project, result } = state();
    const active = new Set(result.rows.map((r) => r.load.id));
    const count = config.profiles.filter((p) => active.has(p.id)).length;
    const status = csv.status();
    return `<div id="sim-page" class="stack">
      <section class="card">
        <div class="card-head"><div><h2>${L('Active power over time', '有功负载曲线')}</h2>
        <div class="sim-note">${L('Duration', '仿真时长')} ${span(config.duration)} · ${L('Demand interval', '需量窗口')} ${span(config.interval)} · ${L('Cyclic loads', '已设周期')} ${count} / ${active.size}</div></div>
        <div class="actions">${btn(L('Open example', '打开时序示例'), 'time-example')}
        ${btn(L('Set period', '设置时段'), 'sim-settings', 'edit')}
        ${project.timeSeries ? btn(L('Remove simulation settings', '移除时序配置'), 'sim-clear', '', 'small') : ''}
        ${btn(L('Export CSV', '导出曲线 CSV'), 'sim-export', 'download', 'primary', 'disabled')}</div></div>
        <div class="card-body">
          <p class="sim-note sim-basis">${count
            ? L('Independent cycles use their own kW and PF across modes. Other active loads follow steady demand. Starting steps are excluded.',
              '独立周期在各工况共用所填 kW 和位移 PF。其余投入负载按稳态贡献推算。仿真不含启动步骤。')
            : L('No active cycle. The curve assumes constant steady demand throughout the selected period. Starting steps are excluded.',
              '当前投入负载均未设周期，按稳态贡献恒定推算整个时段，不含启动步骤。')}
            ${review.needsReview() ? btn(L('Review changed loads ↓', '查看待复核的独立周期 ↓'), 'sim-jump-review', '', 'small') : ''}</p>
          <div id="sim-summary" role="status">${L('Calculating…', '正在计算…')}</div><div id="sim-chart"></div>
          ${config.duration % config.interval ? `<p class="sim-note">${meter
            ? L('The partial window is excluded from demand and meter comparisons.', '末尾不足一窗，不计入需量和实测对比。')
            : L('The partial window is excluded from demand.', '末尾不足一窗，不计入需量。')}</p>` : ''}
        </div>
      </section>
      ${meter ? meter.panel(status) : status}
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
  function draw() {
    LoadCalcProfileChart(ui, $('#sim-chart'), sim, meter?.comparison);
  }
  function checkContext() {
    if (!enabled) return;
    const config = settings();
    const { result } = state();
    review.update(result.rows, config.profiles);
    meter?.checkContext(result.modeId, config);
  }
  function validSimulation(value, { duration, interval }) {
    if (value?.duration !== duration || value.interval !== interval) return false;
    try {
      LoadCalcMeasurements.checkSimulation(value);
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
  function mount() {
    if (!enabled) return;
    const { project, result } = state();
    const config = settings(),
      ticket = generation;
    let settled = false;
    const key = JSON.stringify([project, config]);
    function done(value, error) {
      if (settled || generation !== ticket) return;
      settled = true;
      stopJob();
      if (error) {
        cachedKey = sim = null;
        csv.enableExport(false);
        $('#sim-summary').innerHTML = '<span role="alert">' + esc(message(error)) + '</span> ' +
          btn(L('Retry simulation', '重新仿真'), 'sim-retry', '', 'small');
        return;
      }
      cachedKey = key;
      sim = value;
      $('#sim-summary').innerHTML = summary();
      draw();
      csv.enableExport(true);
      meter?.mount();
    }
    if (key === cachedKey && sim) return done(sim);
    sim = null;
    csv.enableExport(false);
    meter?.invalidate();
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
        if (typeof code === 'string' && (code.startsWith('time') || code === 'methodConfig'))
          return done(null, data.error);
        // Retry transport failures locally with the same engine.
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
    if (!enabled) return;
    switch (data.action) {
      case 'sim-jump-review':
        $('.sim-review').focus();
        return $('.sim-review').scrollIntoView({ block: 'center' });
      case 'sim-keep':
        review.keep(data.id);
        $('.sim-loads').innerHTML = profileRows(settings());
        if (!review.needsReview()) $('[data-action="sim-jump-review"]').remove();
        return toast(L('Independent cycle kept.', '已保留独立周期。'));
      case 'sim-retry':
        stop();
        $('#sim-summary').textContent = L('Calculating…', '正在计算…');
        return mount();
      case 'sim-cancel':
        return csv.cancel();
      case 'sim-export':
        return csv.exportCurve(meter?.comparison);
      case 'sim-import':
      case 'sim-example-readings':
      case 'sim-template':
      case 'sim-forget':
        return meter?.handle(data.action);
      default:
        return editor.handle(data);
    }
  }
  return { ...editor, page, mount, handle, reset, stop, message, checkContext, needsReview: review.needsReview };
};
