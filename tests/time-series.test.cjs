const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const T = require('../dist/time-series.js');
const E = require('../dist/engine.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);
const project = (...loads) => ({
  ...E.defaults(),
  loads: loads.map((l, i) => ({ ...E.defaults().loads[1], id: 'r' + i, pf: 1, ...l })),
});
const state = (kw, seconds = 10, pf = 1) => ({ name: kw ? 'Running' : 'Off', kw, seconds, pf });
const profile = (id, states, offset = 0) => ({ id, offset, states });
const input = (profiles, duration = 60, interval = 15) => ({ duration, interval, profiles });

test('constant loads match the existing steady calculation in all operating modes', () => {
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  for (const c of p.network.cases) {
    p.network.active = c.id;
    const steady = E.calculate(p);
    const config = input([], 86400, 900);
    const run = T.simulate(p, config, steady);
    assert.equal(run.bins.length, 96);
    near(run.averageKw, steady.runP);
    near(run.energyKwh, 24 * steady.runP);
    near(run.maxDemandKw, steady.runP);
    near(run.peakKva, steady.runS);
    near(run.peakA, steady.runA);
    near(run.bins[0].kvar, steady.runQ);
    assert.equal(run.peakAt, 0);
    assert.equal(run.demandAt, 0);
    assert.deepEqual(run, T.simulate(p, config));
  }
});

test('three equal-energy schedules distinguish concurrent, overlapping and sequential operation', () => {
  const p = project({}, {}, {});
  for (const [offsets, peak] of [
    [[0, 0, 0], 300],
    [[0, 600, 1800], 200],
    [[0, 1200, 2400], 100],
  ]) {
    const profiles = offsets.map((t, i) => profile('r' + i, [state(100, 1200), state(0, 2400)], t));
    const run = T.simulate(p, input(profiles, 3600, 300));
    near(run.energyKwh, 100);
    near(run.averageKw, 100);
    near(run.peakKw, peak);
    near(run.maxDemandKw, peak);
  }
});

test('integrates edges, repeated cycles and truncated final intervals without diluting demand', () => {
  const p = project({});
  const run = T.simulate(p, input([profile('r0', [state(8, 2, 0.8), state(0, 3)], 3)], 9, 4));
  assert.deepEqual(
    run.bins.map(({ start, end, kw, peakKw }) => [start, end, kw, peakKw]),
    [
      [0, 4, 2, 8],
      [4, 8, 2, 8],
      [8, 9, 8, 8],
    ],
  );
  near(run.bins[1].kvar, 1.5);
  near(run.energyKwh, 24 / 3600);
  near(run.averageKw, 24 / 9);
  near(run.maxDemandKw, 2);
  assert.equal(run.demandAt, 0);
  assert.equal(run.peakAt, 3);

  // AUD-02: extra transitions on an idle row must not move the first demand peak.
  const pair = project({}, {});
  const simulateSecondWindow = (states) =>
    T.simulate(
      pair,
      input([profile('r0', [state(23.4, 1)]), profile('r1', states, 400000)], 800000, 400000),
    );
  const constant = simulateSecondWindow([state(0, 1)]);
  const split = simulateSecondWindow([state(0, 1), state(0, 1)]);
  const increased = simulateSecondWindow([state(1, 1)]);
  near(constant.energyKwh, 5200);
  near(split.energyKwh, constant.energyKwh);
  for (const s of [constant, split, increased]) {
    assert.ok(s.maxDemandKw <= s.peakKw);
    for (const bin of s.bins) assert.ok(bin.kw <= bin.peakKw);
  }
  assert.equal(constant.demandAt, 0);
  assert.equal(split.demandAt, constant.demandAt);
  near(increased.maxDemandKw, 24.4);
  assert.equal(increased.demandAt, 400000);

  // Each window spends three seconds at each power, in different orders.
  const grouped = [state(0.1, 3), state(0.6, 3)];
  const alternating = [state(0.1, 1), state(0.6, 1)];
  const equalEnergy = T.simulate(
    { ...p, phases: 1 },
    input([profile('r0', [...grouped, ...alternating, ...alternating, ...alternating])], 12, 6),
  );
  assert.equal(equalEnergy.bins[0].kw, equalEnergy.bins[1].kw);
  assert.equal(equalEnergy.demandAt, 0);

  // Same active power, different PF: preserve the reactive integral and current peaks.
  const reactive = T.simulate(
    p,
    input([profile('r0', [state(8, 1), state(8, 1, 0.8)])], 400000, 200000),
  );
  for (const bin of reactive.bins) near(bin.kvar, 3);
  near(reactive.peakKva, 10);
  assert.equal(reactive.peakKvaAt, 1);
});

test('phase assignment and harmonics apply to state PF, with independent power and current peaks', () => {
  const p = project({ phase: 'L1', thdi: 75, pfBasis: 'true', pf: 0.64 }, {});
  const run = T.simulate(
    p,
    input([profile('r0', [state(8, 10, 0.8), state(0)]), profile('r1', [state(0), state(12)])], 40, 10),
  );
  near(run.peakKw, 12);
  near(run.peakKva, 12.5);
  near(run.peakA, (12500 * Math.sqrt(3)) / p.voltage);
  near(run.bins[0].kvar, 6);
  assert.equal(run.peakAt, 10);
  assert.equal(run.demandAt, 10);
  assert.equal(run.peakKvaAt, 0);
  assert.equal(run.peakAAt, 0);
});

test('explicit power bypasses quantity, efficiency, demand, charging and hierarchy exactly once', () => {
  const p = project(
    { type: 'ups', rechargeKw: 4, qty: 3, efficiency: 80, demand: 25 },
    { kw: 16, demand: 50 },
  );
  p.phases = 1;
  p.network = E.network.empty();
  p.network.nodes[0].kp = 50;
  const config = input([profile('r0', [state(21, 1, 0.8)])], 3600, 60);
  const unchanged = structuredClone({ p, config });
  const run = T.simulate(p, config);
  near(run.energyKwh, 25);
  near(run.peakA, (1000 * Math.hypot(25, 15.75)) / p.voltage);
  assert.deepEqual({ p, config }, unchanged);
});

test('cycle prefills distinguish project contribution from local demand without clipping PF or kW', () => {
  const p = project({ kw: 12, efficiency: 100, demand: 100, pf: 0.96 });
  p.network = E.network.empty();
  p.network.nodes[0].kp = 50;
  const basis = () => T.cycleReference(E.calculate(p).rows[0]);
  const reference = basis();
  assert.deepEqual(T.cyclePrefill(reference), { kw: 6, pf: 0.8637789 });
  assert.deepEqual(T.cyclePrefill(reference, true), { kw: 12, pf: 0.96 });
  const independent = input([profile('r0', [state(6, 10, 0.8637789)])], 3600, 900);
  p.network.nodes[0].kp = 100;
  near(T.simulate(p, independent).energyKwh, 6);
  near(T.simulate(p, { ...independent, profiles: [] }).energyKwh, 12);

  p.network.nodes[0].kp = 10;
  p.loads[0].pf = 0.7;
  assert.equal(T.cyclePrefill(basis()).pf, '');
  assert.equal(T.cyclePrefill(basis(), true).pf, 0.7);
  assert.equal(T.cyclePrefill({ ...reference, kw: T.limits.kw + 1 }).kw, '');
  p.network.nodes[0].kp = 100;
  p.loads[0].pf = 0.1;
  assert.equal(T.cyclePrefill(basis()).pf, 0.1);
});

test('cycle review follows electrical effects, preserves measurements and forgets accepted changes', () => {
  const p = E.defaults();
  const ups = p.loads.at(-1);
  const states = [state(25.26315789, 3600, 0.95), state(0)];
  p.timeSeries = input([profile(ups.id, states, 2)], 86400, 900);
  const original = structuredClone(p.timeSeries);
  const review = T.createCycleReview();
  const update = () => review.update(E.calculate(p).rows, p.timeSeries.profiles);
  update();
  const baseline = T.simulate(p, p.timeSeries);
  ups.name = 'Renamed';
  ups.step = 1;
  p.loads[0].kw += 1;
  update();
  assert.equal(review.needsReview(), false);
  p.loads[0].kw -= 1;
  ups.rechargeKw = 10;
  update();
  assert.equal(review.needsReview(ups.id), true);
  assert.equal(review.needsReview('l1'), false);
  const { previous, current } = review.change(ups.id);
  near(current.kw - previous.kw, 10);
  near(T.simulate(p, p.timeSeries).energyKwh, baseline.energyKwh);
  ups.rechargeKw = 0;
  update();
  assert.equal(review.needsReview(), false);
  ups.demand = 60;
  update();
  review.keep(ups.id);
  update();
  assert.equal(review.needsReview(), false);
  ups.pf = 0.84;
  update();
  assert.ok(review.change(ups.id).changed.includes('pf'));
  assert.deepEqual(p.timeSeries, original);
  review.clear();
  update();
  assert.equal(review.needsReview(), false);
});

test('review catches upstream changes on reactivation, and clears on profile edit or removal', () => {
  const p = E.readProject(require('../dist/time-example.json')).project;
  const review = T.createCycleReview();
  const update = () => review.update(E.calculate(p).rows, p.timeSeries.profiles);
  update();
  p.network.active = 'maintenance';
  p.network.nodes[0].kp = 50;
  update();
  assert.equal(review.needsReview('compressor'), false);
  p.network.active = 'production';
  update();
  assert.ok(review.needsReview('compressor'));
  assert.ok(review.needsReview('line'));
  const indices = review.change('compressor').changed;
  assert.deepEqual(indices, ['kw', 'pf']);
  p.timeSeries.profiles.find((x) => x.id === 'compressor').states[0].kw = 25;
  update();
  assert.equal(review.needsReview('compressor'), false);
  assert.ok(review.needsReview('line'));
  p.timeSeries.profiles = [];
  update();
  assert.equal(review.needsReview(), false);
});

test('inactive loads, delayed profiles and empty projects never contribute phantom power', () => {
  const p = project({}, {});
  p.network = E.network.empty();
  p.network.active = 'reduced';
  p.network.cases = [{ id: 'reduced', name: 'Reduced', off: ['r1'], steps: [['r0']] }];
  const run = T.simulate(p, input([profile('r0', [state(600)], 60), profile('r1', [state(2000)])]));
  assert.deepEqual(run, T.simulate(project(), input([])));
  assert.equal(run.energyKwh, 0);
  assert.equal(run.demandAt, 0);
  assert.equal(run.peakA, 0);
});

test('event integration agrees with a one-second reference across asynchronous phase changes', () => {
  const p = project({ phase: 'L3' }, { thdi: 35 }, { phase: 'L2', thdi: 50 }, { pf: 0.75, kw: 30 });
  const config = input(
    [
      profile('r0', [state(0, 3), state(13, 4, 0.9)], 5),
      profile('r1', [state(1, 9), state(27, 17, 0.5), state(3.5, 8)]),
      profile('r2', [state(0.2, 5, 0.7), state(22, 5, 0.8)], 1),
    ],
    217,
    21,
  );
  const r = E.calculate(p);
  const out = T.simulate(p, config, { ...r, rows: [...r.rows].reverse() });
  const reference = Array.from({ length: config.duration }, (_, t) => {
    const rows = r.rows.map((row) => {
      const plan = config.profiles.find((x) => x.id === row.load.id);
      if (!plan) return row;
      if (t < plan.offset) return { ...row, p: 0, q: 0 };
      let dt = (t - plan.offset) % plan.states.reduce((n, s) => n + s.seconds, 0);
      const s = plan.states.find((s) => (dt -= s.seconds) < 0);
      return { ...row, p: s.kw, q: s.kw * Math.tan(Math.acos(s.pf)) };
    });
    return E.electrical.running(rows, p);
  });
  near(out.peakA, Math.max(...reference.map((x) => x.amps)));
  near(out.peakKva, Math.max(...reference.map((x) => x.s)));
  for (const bin of out.bins) {
    const data = reference.slice(bin.start, bin.end);
    near(bin.kw, data.reduce((sum, x) => sum + x.p, 0) / data.length);
    near(bin.kvar, data.reduce((sum, x) => sum + x.q, 0) / data.length);
    near(bin.peakKw, Math.max(...data.map((x) => x.p)));
  }
});

test('simulation rejects stale calculation snapshots', () => {
  const p = project({});
  const r = E.calculate(p);
  p.voltage += 1;
  assert.throws(() => T.simulate(p, input([]), r), E.ValidationError);
});

test('external profiles must identify exactly one original load before unlinked IDs are normalized', () => {
  const duplicate = project({ kw: 10 }, { id: 'r0', kw: 20 });
  const missing = project({ id: undefined });
  for (const [p, id] of [
    [duplicate, 'r0'],
    [missing, 'load-0'],
  ]) {
    const config = input([profile(id, [state(0)])]);
    const result = E.calculate(p);
    assert.throws(() => T.normalize(config, p), { code: 'timeLoad' });
    assert.throws(() => T.simulate(p, config), { code: 'timeLoad' });
    assert.throws(() => T.simulate(p, config, result), { code: 'timeLoad' });
    near(T.simulate(p, input([])).averageKw, result.runP);
    assert.doesNotThrow(() => T.simulate(E.normalize(p), config));
  }
});

test('steady power must be finite and nonnegative when reusing calculation rows', () => {
  const p = project({});
  const result = E.calculate(p);
  for (const key of ['p', 'q', 'h']) {
    for (const value of [undefined, null, '1', -1, NaN, Infinity]) {
      const rows = [{ ...result.rows[0], [key]: value }];
      assert.throws(() => T.simulate(p, input([]), { ...result, rows }), { code: 'timePower' });
    }
  }
});

test('extreme finite custom estimates fail explicitly when simulation arithmetic overflows', () => {
  const extension = E.createEngine({
    estimate: { keys: [], equipment: false, calculate: () => ({ p: Number.MAX_VALUE }) },
  });
  const p = project({ method: 'estimate' });
  assert.throws(() => T.withEngine(extension).simulate(p, input([])), { code: 'numericRange' });
});

test('withEngine uses the caller’s own methods and leaves the default instance independent', () => {
  const makeEngine = (p) =>
    E.createEngine({
      estimate: { keys: [], equipment: false, calculate: () => ({ p }) },
    });
  const extension = makeEngine(7);
  const simulator = T.withEngine(extension);
  const config = input([profile('r1', [state(2)])], 3600, 900);
  const p = project({ method: 'estimate' }, {});
  const r = extension.calculate(p);
  const run = simulator.simulate(p, config);
  near(run.energyKwh, 9);
  assert.deepEqual(simulator.simulate(p, config, r), run);
  near(T.withEngine(makeEngine(13)).simulate(p, config).energyKwh, 15);
  assert.throws(() => T.simulate(p, config), E.ValidationError);
  assert.throws(() => T.withEngine({}), TypeError);
});

test('the simulation worker runs time profiles and returns structured configuration errors', () => {
  const load = (file) => vm.runInContext(readFileSync(join(__dirname, '../dist', file), 'utf8'), worker);
  let message;
  const worker = vm.createContext({
    importScripts: (...files) => files.forEach(load),
    self: {
      postMessage: (value) => {
        message = structuredClone(value);
      },
    },
  });
  load('simulation-worker.js');
  const config = input([profile('r0', [state(10), state(2)], 5)]);
  const p = E.exportProject({ ...project({}), timeSeries: config }).project;
  assert.equal(p.version, 1);
  worker.self.onmessage({ data: { project: p, config } });
  assert.deepEqual(message.simulation, T.simulate(p, config));
  worker.self.onmessage({ data: { project: p, config: { ...config, interval: 0 } } });
  assert.equal(message.error.code, 'timeInterval');
  assert.ok(message.error.message.length > 0);
  assert.equal(message.simulation, undefined);
});

test('simulation only publishes valid worker results and settles once on failure, retry or cancellation', () => {
  let p = E.readProject(require('../dist/time-example.json')).project;
  const expected = T.simulate(p, p.timeSeries);
  const nodes = new Map();
  const element = (key) => {
    if (!nodes.has(key)) nodes.set(key, { disabled: true });
    return nodes.get(key);
  };
  const jobs = [], draws = [];
  let timeout, attempts = 0, fail = true;
  const context = vm.createContext({
    document: { querySelector: element },
    LoadCalcTimeSeries: {
      ...T,
      withEngine: () => ({
        simulate() {
          attempts++;
          if (fail) throw new Error('Local calculation failed');
          return expected;
        },
      }),
    },
    LoadCalcMeasurements: require('../dist/measurements.js'),
    LoadCalcProfileEditor: () => ({}),
    LoadCalcProfileChart: (ui, root, series) => draws.push(series),
    Worker: class {
      constructor() { jobs.push(this); }
      postMessage() {}
      terminate() { this.stopped = true; }
    },
    setTimeout(fn) { timeout = fn; },
    clearTimeout() {},
  });
  for (const file of ['simulation/csv-jobs.js', 'simulation/measurements-ui.js', 'simulation-ui.js'])
    vm.runInContext(readFileSync(join(__dirname, '../dist', file), 'utf8'), context);
  const page = context.LoadCalcSimulation(
    { E, L: (en) => en, fmt: String, esc: String, btn: (label, action) => action },
    { state: () => ({ project: p, result: E.calculate(p) }) },
  );
  const button = element('#sim-page [data-action="sim-export"]');
  const summary = element('#sim-page #sim-summary');
  for (const patch of [
    { bins: [] },
    { bins: [{ ...expected.bins[0], kw: NaN }, ...expected.bins.slice(1)] },
    { energyKwh: Infinity },
    { energyKwh: 0, averageKw: 0, peakKva: 0, peakA: 0, peakAt: 0 },
    { energyKwh: expected.energyKwh * 1.01 },
    { averageKw: expected.averageKw * 0.99 },
    { peakKva: expected.peakKw - 1 },
    { peakA: 0 },
    { peakAt: 0 },
    { demandAt: 1 },
    { peakAAt: expected.duration },
    { peakKw: 0 },
    { maxDemandKw: 0 },
  ]) {
    page.mount();
    const job = jobs.at(-1);
    const before = attempts;
    job.onmessage({ data: { simulation: { ...expected, ...patch } } });
    assert.ok(job.stopped);
    assert.match(summary.innerHTML, /sim-retry/);
    assert.equal(button.disabled, true);
    timeout();
    job.onmessage({ data: { simulation: expected } });
    assert.equal(attempts, before + 1);
    assert.equal(draws.length, 0);
  }
  page.handle({ action: 'sim-retry' });
  const cancelled = jobs.at(-1);
  page.stop();
  cancelled.onmessage({ data: { simulation: expected } });
  timeout();
  assert.equal(draws.length, 0);
  fail = false;
  page.mount();
  const last = jobs.at(-1);
  timeout();
  last.onerror({ preventDefault() {} });
  assert.deepEqual(draws, [expected]);
  assert.equal(button.disabled, false);
  assert.doesNotMatch(summary.innerHTML, /sim-retry|NaN|Infinity/);
  page.reset();
  page.mount();
  const before = attempts;
  jobs.at(-1).onmessage({ data: { simulation: expected } });
  assert.equal(attempts, before);
  assert.deepEqual(draws, [expected, expected]);

  // A final partial window, close peaks and rounding in tiny means must survive validation.
  for (const config of [
    input([profile('r0', [state(0)])]),
    input([profile('r0', [state(8)], 9)], 10, 3),
    input([profile('r0', [state(1, 1), state(1 + 8e-13, 1), state(1 + 1.6e-12, 1)])], 3, 1),
    input([profile('r0', [state(0.1)])], 100000, 1),
    input([profile('r0', [state(1e-200)], 1)], 9, 4),
    input([profile('r0', [state(Number.MIN_VALUE, 1), state(0, 1)])], 10000, 2),
  ]) {
    page.reset();
    p = { ...project({}), phases: 1, timeSeries: config };
    const simulation = T.simulate(p, config);
    page.mount();
    jobs.at(-1).onmessage({ data: { simulation } });
    assert.equal(attempts, before);
    assert.equal(draws.at(-1), simulation);
  }
});

test('meter jobs retain the last good import through failures, cancellation and delayed responses', async () => {
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  };
  const M = require('../dist/measurements.js');
  const downloads = [], warnings = [];
  let expire;
  const context = vm.createContext({
    AbortController,
    LoadCalcMeasurements: M,
    setTimeout(fn) { expire = fn; },
    clearTimeout() {},
  });
  for (const file of ['meter-jobs.js', 'simulation/csv-jobs.js', 'simulation/measurements-ui.js'])
    vm.runInContext(readFileSync(join(__dirname, '../dist', file), 'utf8'), context);
  const ui = { L: (en) => en, fmt: String, esc: String, btn: (name) => name };
  const p = project({ kw: 10 });
  const config = input([]);
  const settings = () => config;
  const state = () => ({ project: p, result: E.calculate(p) });
  const simulation = () => T.simulate(p, config);
  const download = (value) => downloads.push(value);
  const csv = context.LoadCalcSimulationCsv(ui, { $, download, simulation });
  const meter = context.LoadCalcMeterPanel(ui, { state, download, toast: (s) => warnings.push(s) },
    { $, csv, simulation, settings, draw() {}, quantity: String });
  meter.checkContext('production', config);
  meter.mount();
  const button = $('[data-action="sim-export"]');
  const error = $('#sim-file-error');
  const upload = (name, text) => $('#sim-file').onchange({ target: { files: [{ name, text }] } });
  const reading = (kw) => 'start_s,kw\n0,' + kw;
  const measured = () => meter.comparison.rows[0].measuredKw;
  await upload('baseline', async () => reading(17));
  await upload('invalid', async () => reading(99) + '\n0,86');
  assert.match(error.textContent, /Line 3/);
  assert.equal(measured(), 17);
  assert.equal(button.disabled, false);

  // File.text() can resolve even after abort. Only the current request can publish.
  for (const outcome of ['cancel', 'timeout', 'superseded']) {
    let release;
    const pending = upload('old', () => new Promise((done) => { release = done; }));
    assert.equal(button.disabled, true);
    const oldTimer = expire;
    if (outcome === 'cancel') csv.cancel();
    if (outcome === 'timeout') expire();
    if (outcome === 'superseded') await upload('latest', async () => reading(23));
    release(reading(99));
    await pending;
    oldTimer();
    assert.equal(measured(), outcome === 'superseded' ? 23 : 17);
    assert.equal(button.disabled, false);
    assert.equal($('#sim-progress').hidden, true);
    if (outcome === 'timeout') assert.match(error.textContent, /timed out/);
  }

  // A changed simulation recalculates the comparison. A changed mode discards the source.
  p.loads[0].kw = 14;
  meter.invalidate();
  await meter.mount();
  assert.equal(measured(), 23);
  near(meter.comparison.rows[0].predictedKw, 14);
  await csv.exportCurve(meter.comparison);
  const firstWindow = downloads[0].split('\r\n')[1].split(',').map(Number);
  near(firstWindow[2], 14);
  near(firstWindow[5], 23);
  let release;
  const pending = upload('late', () => new Promise((done) => { release = done; }));
  meter.checkContext('maintenance', config);
  release(reading(79));
  await pending;
  assert.equal(warnings.length, 1);
  assert.equal(meter.hasReadings, false);
  assert.equal(meter.comparison, null);
});

test('curve export works without the meter panel and ignores cancelled or stale worker replies', async () => {
  const jobs = [], downloads = [];
  const context = vm.createContext({
    AbortController, setTimeout, clearTimeout,
    LoadCalcMeterJobs: {
      run(input, signal) {
        return new Promise((resolve, reject) => jobs.push({ input, signal, resolve, reject }));
      },
    },
  });
  vm.runInContext(readFileSync(join(__dirname, '../dist/simulation/csv-jobs.js'), 'utf8'), context);
  const nodes = new Map();
  const $ = (id) => {
    if (!nodes.has(id)) nodes.set(id, {});
    return nodes.get(id);
  };
  const csv = context.LoadCalcSimulationCsv({ L: (en) => en }, {
    $, simulation: () => ({ bins: [] }), download: (text) => downloads.push(text),
  });
  const first = csv.exportCurve();
  csv.cancel();
  assert.ok(jobs[0].signal.aborted);
  const second = csv.exportCurve();
  jobs[0].resolve('cancelled');
  await first;
  assert.equal($('#sim-progress').hidden, false);
  jobs[1].reject(new Error('failed'));
  await second;
  assert.equal($('#sim-file-error').hidden, false);
  const stale = csv.exportCurve();
  csv.stop();
  jobs[2].resolve('stale');
  await stale;
  const last = csv.exportCurve();
  jobs[3].resolve('current');
  await last;
  assert.deepEqual(downloads, ['current']);
  assert.equal($('#sim-file-error').hidden, true);
});

test('validation is strict, strips unrecognized fields and resists sparse input', () => {
  const p = project({}, {});
  const plan = profile('r0', [state(22)]);
  const config = input([plan]);
  const dirty = structuredClone(config);
  dirty.future = 'x';
  dirty.profiles[0].future = 1;
  dirty.profiles[0].states[0].future = 2;
  assert.deepEqual(T.normalize(dirty, p), config);
  const bad = (patch, code) => assert.throws(() => T.normalize({ ...config, ...patch }, p), { code });
  assert.throws(() => T.normalize(null, p), { code: 'timeConfig' });
  for (const duration of [0, 5.4, NaN, 31536001, '60']) bad({ duration }, 'timeDuration');
  for (const interval of [0, 61, Infinity, 1.2]) bad({ interval }, 'timeInterval');
  bad({ duration: 100001, interval: 1 }, 'timeBins');
  bad({ profiles: {} }, 'timeProfiles');
  bad({ profiles: Array(1) }, 'timeProfiles');
  bad({ profiles: [plan, plan] }, 'timeDuplicate');
  bad({ profiles: [{ ...plan, id: 'other' }] }, 'timeLoad');
  bad({ profiles: [{ ...plan, offset: -1 }] }, 'timeOffset');
  for (const states of [[], Array(33).fill(state(1)), Array(1)]) {
    bad({ profiles: [{ ...plan, states }] }, 'timeStates');
  }
  for (const [patch, code] of [
    [{ name: '  ' }, 'timeName'],
    [{ name: 'x'.repeat(61) }, 'timeName'],
    [{ seconds: 0 }, 'timeSeconds'],
    [{ seconds: 0.5 }, 'timeSeconds'],
    [{ kw: NaN }, 'timeKw'],
    [{ kw: -1 }, 'timeKw'],
    [{ kw: 1e9 + 1 }, 'timeKw'],
    [{ pf: '0.8' }, 'timePf'],
    [{ pf: 1.1 }, 'timePf'],
    [{ pf: 0.09 }, 'timePf'],
  ])
    bad({ profiles: [profile('r0', [{ ...state(1), ...patch }])] }, code);
});

test('event limits account for partial cycles while one steady state scales to a year', () => {
  const p = project({}, {});
  const alternating = [state(0, 1), state(5, 1)];
  assert.throws(
    () => T.simulate(p, input([profile('r0', alternating), profile('r1', alternating, 1)], 250001, 900)),
    { code: 'timeEvents' },
  );
  const run = T.simulate(project({}), input([profile('r0', [state(3, 1)])], 31536000, 3600));
  assert.equal(run.energyKwh, 3 * 8760);
  assert.equal(run.bins.length, 8760);
});
