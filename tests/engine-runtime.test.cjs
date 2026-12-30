const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const Runtime = require('../dist/engine-runtime.js');
const Trials = require('../dist/trial-service.js');
const E = require('../dist/engine.js');

const source = (name) => readFileSync(join(__dirname, '../dist', name), 'utf8');
const registry = `globalThis.LoadCalcMethods = {
  fixed7: { keys: [], equipment: false, calculate: () => ({ p: 7 }) }
};`;
const config = { duration: 3600, interval: 900, profiles: [] };
function project() {
  const p = E.defaults();
  p.loads = [
    { id: 'fixed', method: 'fixed7', step: 1, pf: 1, name: 'Fixed' },
    { ...p.loads[0], kw: 10 },
  ];
  p.timeSeries = config;
  return p;
}

// Substitute only the deployment file. Project and worker messages remain data.
function site(methods, workerFile, features = {}) {
  const imports = [];
  const context = vm.createContext({ structuredClone });
  function run(file) {
    imports.push(file);
    const script = file === 'config/methods.js' ? methods : source(file);
    vm.runInContext(script, context, { filename: file });
  }
  if (workerFile) {
    context.importScripts = (...scripts) => scripts.forEach(run);
    context.self = { postMessage(value) { context.output = structuredClone(value); } };
    run(workerFile);
  } else {
    for (const [, file, attrs] of source('index.html').matchAll(/<script src="([^"]+)"([^>]*)>/g)) {
      if (file === 'app.js') break;
      const feature = attrs.match(/data-feature="([^"]+)"/)?.[1];
      if (feature && features[feature] === false) continue;
      run(file);
    }
  }
  function send(data) {
    context.output = undefined;
    context.self.onmessage({ data: structuredClone(data) });
    return context.output;
  }
  return { context, imports, send };
}

function assertAdapters({ engine, store, reportData, timeSeries }) {
  const p = project();
  const result = engine.calculate(p);
  assert.equal(result.runP, 17);
  assert.equal(reportData.build(p, result).result.runP, 17);
  assert.equal(timeSeries.simulate(p, config, result).energyKwh, 17);
  const records = new Map();
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
  };
  let seq = 0;
  const open = () => store.create(storage, { storagePrefix: 'test' }, () => String(++seq));
  open().save(p);
  assert.equal(open().active().runP, 17);
  assert.equal(open().active().project.loads[0].method, 'fixed7');
}

test('Node shares one configured instance with storage, reports and time profiles', () => {
  assert.equal(Runtime.engine, E);
  const custom = Runtime.create({ fixed7: { keys: [], equipment: false, calculate: () => ({ p: 7 }) } });
  assertAdapters(custom);
  assert.throws(() => E.readProject(project()), { field: 'method' });
  const other = Runtime.create({ fixed7: { keys: [], equipment: false, calculate: () => ({ p: 20 }) } });
  assert.throws(() => other.reportData.build(project(), custom.engine.calculate(project())), { field: 'method' });
  for (const invalid of [undefined, null, [], 'custom.js', new Map(), { fixed7: {} }, { demand: {} }])
    assert.throws(() => Runtime.create(invalid), TypeError);
});

test('page adapters and both calculation workers use the trusted local registry', () => {
  const { context } = site(registry);
  assert.equal(context.LoadCalcRuntime.engine, context.LoadCalc);
  assertAdapters({
    engine: context.LoadCalc,
    store: context.LoadCalcStore,
    reportData: context.LoadCalcReportData,
    timeSeries: context.LoadCalcTimeSeries,
  });
  const p = { ...project(), methodScript: 'untrusted.js', methods: { fixed7: 'untrusted.js' } };
  const trial = site(registry, 'trial-worker.js');
  const simulation = site(registry, 'simulation-worker.js');
  const rows = trial.send(p);
  assert.ok(rows.length > 0);
  assert.deepEqual(rows, structuredClone(context.LoadCalc.sensitivity(p).slice(0, 8)));
  assert.equal(simulation.send({ project: p, config }).simulation.energyKwh, 17);
  for (const { imports } of [trial, simulation]) {
    assert.equal(imports.filter((name) => name === 'config/methods.js').length, 1);
    assert.ok(!imports.includes('untrusted.js'));
  }
});

test('invalid or absent registration fails explicitly on startup and in both workers', () => {
  for (const methods of ['', 'globalThis.LoadCalcMethods = [];', 'globalThis.LoadCalcMethods = { demand: {} };']) {
    const { context } = site(methods);
    assert.ok(context.LoadCalcRuntime.error.message);
    assert.equal(context.LoadCalcRuntime.engine, undefined);
    const app = {};
    context.document = { querySelector: () => app };
    vm.runInContext(source('app.js'), context);
    assert.match(app.textContent, /Configuration error/);
    assert.ok(app.textContent.includes(context.LoadCalcRuntime.error.message));
  }
  for (const methods of ['', 'throw new Error("missing config")', source('config/methods.js')]) {
    const p = project();
    assert.equal(site(methods, 'trial-worker.js').send(p).error.code, 'methodConfig');
    const sim = site(methods, 'simulation-worker.js').send({ project: p, config });
    assert.equal(sim.error.code, 'methodConfig');
    assert.equal(sim.simulation, undefined);
  }
});

test('a worker method error never substitutes default trials or simulation results', () => {
  let calls = 0;
  const job = { postMessage() {}, terminate() {} };
  const trials = Trials.create({ sensitivity: () => { calls++; return []; } }, () => {}, () => job);
  const p = project();
  trials.get(p, { rows: Array(25) });
  job.onmessage({ data: { error: { code: 'methodConfig' } } });
  assert.equal(trials.error.code, 'methodConfig');
  assert.equal(calls, 0);

  const { context } = site(registry);
  p.timeSeries = { ...config, interval: 1 }; // Enough windows for the background path.
  const app = simulationPage(context, {}, p);
  context.Worker = class { constructor() { return job; } };
  app.page.mount();
  job.onmessage({ data: { error: { code: 'methodConfig' } } });
  assert.match(app.nodes.get('#sim-page #sim-summary').innerHTML, /config\/methods\.js/);
  assert.equal(app.draws.length, 0);
});

function simulationPage(context, features, p) {
  const nodes = new Map(), draws = [], downloads = [];
  context.document = { querySelector(selector) {
    if (!nodes.has(selector)) nodes.set(selector, {});
    return nodes.get(selector);
  } };
  context.setTimeout = setTimeout;
  context.clearTimeout = clearTimeout;
  context.AbortController = AbortController;
  context.LoadCalcProfileChart = (ui, root, sim) => draws.push(sim);
  const E = context.LoadCalc;
  const result = E.calculate(p);
  const page = context.LoadCalcSimulation(
    { E, features, L: (en) => en, esc: String, fmt: String, btn: (name, action) => action },
    { state: () => ({ project: p, result }), download: (csv) => downloads.push(csv) },
  );
  page.checkContext();
  return { page, draws, nodes, downloads };
}

test('measurement controls can be disabled independently of profile calculation and curve export', async () => {
  const features = { measurements: false };
  const { context, imports } = site(registry, null, features);
  assert.ok(!imports.includes('simulation/measurements-ui.js'));
  assert.equal(context.LoadCalcMeterPanel, undefined);
  assert.equal(typeof context.LoadCalcSimulationCsv, 'function');
  const p = project();
  const { page, draws, downloads } = simulationPage(context, features, p);
  assert.doesNotMatch(page.page(), /sim-import|sim-template|sim-example-readings|sim-meter|Meter comparison/);
  assert.match(page.page(), /sim-export/);
  page.mount();
  assert.equal(draws[0].energyKwh, 17);
  await page.handle({ action: 'sim-template' });
  assert.equal(downloads.length, 0);
  await page.handle({ action: 'sim-export' });
  assert.equal(downloads.length, 1);
  assert.match(downloads[0], /0,900,17,/);
  const hidden = simulationPage(context, { simulation: false }, p);
  hidden.page.mount();
  assert.equal(hidden.page.page(), '');
  assert.equal(hidden.draws.length, 0);
  assert.equal(hidden.page.needsReview(), false);
});
