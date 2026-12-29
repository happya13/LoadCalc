const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const E = require('../dist/engine.js');
const Store = require('../dist/project-store.js');
const edition = require('../dist/edition.js');

function storageFixture() {
  const data = new Map();
  const storage = {
    get length() { return data.size; },
    key: (index) => [...data.keys()][index],
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  let id = 0;
  const tab = (factory = Store) => factory.create(storage, edition, () => String(++id));
  return { storage, tab };
}

function boot(project, extensions) {
  const dist = join(__dirname, '..', 'dist');
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const app = { innerHTML: '' };
  const page = { innerHTML: '' };
  const handlers = {};
  const context = vm.createContext({
    setTimeout,
    clearTimeout,
    document: {
      documentElement: {},
      head: { append() {} },
      createElement() {
        return {};
      },
      addEventListener(type, fn) {
        handlers[type] = fn;
      },
      querySelector(selector) {
        if (selector === '#page') return page;
        if (selector === '#page [aria-pressed="true"]') return { focus() {} };
        return selector === '#app' ? app : selector === '#conditions-form' ? null : { addEventListener() {} };
      },
    },
    localStorage: {
      getItem() {
        return null;
      },
    },
    window: { addEventListener() {}, scrollTo() {} },
  });

  for (const [, file] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const asset = readFileSync(join(dist, file), 'utf8');
    assert.ok(asset.length > 0, file);
    if (file === 'app.js' && project) {
      context.navigator = { language: 'en' };
      context.LoadCalc.defaults = () => project;
    }
    if (file.endsWith('.js')) vm.runInContext(asset, context, { filename: file });
    if (file === 'engine.js' && extensions) context.LoadCalc = context.LoadCalc.createEngine(extensions);
  }
  return { app, page, handlers, context, html };
}

test('B01 both template exports read the latest library and refuse unreadable data', async () => {
  const { storage, tab } = storageFixture();
  const { context, handlers } = boot(E.defaults());
  Object.assign(context.localStorage, storage);
  const error = { scrollIntoView() {} };
  const toast = { classList: { add() {}, remove() {} } };
  const query = context.document.querySelector;
  context.document.querySelector = (s) => (s === '#page-error' ? error : s === '#toast' ? toast : query(s));
  context.setTimeout = () => 0;
  context.document.createElement = () => ({ click() {} });
  const downloads = [];
  context.Blob = Blob;
  context.URL = { createObjectURL: (blob) => downloads.push(blob), revokeObjectURL() {} };
  const click = (action) => handlers.click({
    target: { closest: (s) => (s === '[data-action]' ? { dataset: { action } } : null) },
  });
  const other = tab();
  other.templates();
  const latest = other.saveTemplates([{ id: 't', name: 'Other tab', load: E.defaults().loads[0] }]);
  click('backup');
  assert.match(toast.textContent, /download: 1/);
  click('export-templates');
  storage.setItem('loadcalc-templates', '{"bad"');
  for (const action of ['backup', 'export-templates']) {
    error.textContent = '';
    click(action);
    assert.match(error.textContent, /Data recovery/);
  }
  click('export');
  assert.equal(downloads.length, 3);
  const [backup, library, project] = await Promise.all(downloads.map((blob) => blob.text()));
  assert.deepEqual(JSON.parse(backup).templates, latest);
  assert.deepEqual(JSON.parse(library).templates, latest);
  assert.equal(Object.hasOwn(JSON.parse(project), 'templates'), false);
});

test('B01 exporting never authorizes a stale edit and recovery rechecks the original under the lock', async () => {
  const { storage, tab } = storageFixture();
  const a = tab(), b = tab();
  a.templates();
  b.templates();
  const latest = b.saveTemplates([{ id: 't', name: 'Latest', load: E.defaults().loads[0] }]);
  assert.deepEqual(a.currentTemplates(), latest);
  assert.throws(() => a.saveTemplates([]), { code: 'templateConflict' });
  const key = edition.storagePrefix + '-templates';
  const raw = JSON.stringify([...latest, { id: 'x', name: 'Invalid', load: {} }]);
  storage.setItem(key, raw);
  assert.throws(() => a.templates(), { code: 'templateDamaged' });
  assert.equal(a.list().damagedTemplates, raw);
  assert.throws(() => a.saveTemplates(latest), { code: 'templateConflict' });
  assert.throws(() => a.restoreTemplates([], raw));
  assert.throws(() => a.restoreTemplates(latest, JSON.stringify(latest)));
  assert.equal(storage.getItem(key), raw);
  const locks = {
    async request(name, commit) {
      storage.setItem(key, '{changed');
      return commit();
    },
  };
  await assert.rejects(a.restoreTemplates(latest, raw, locks), { code: 'templateConflict' });
  assert.equal(storage.getItem(key), '{changed');
  assert.deepEqual(a.restoreTemplates(latest, a.list().damagedTemplates), latest);
  assert.deepEqual(a.saveTemplates([]), []);
  assert.equal(a.list().damagedTemplates, null);
});

test('H05 a broken snapshot leaves readable versions recoverable as copies only', () => {
  const { storage, tab } = storageFixture();
  const store = tab();
  const first = store.save({ ...E.defaults(), name: 'First' });
  const second = store.save({ ...first.project, name: 'Second' }, first);
  const current = store.save({ ...first.project, name: 'Current' }, second);
  const key = edition.storagePrefix + '-file-' + current.id;
  const raw = JSON.parse(storage.getItem(key));
  raw.history[0].project.version = 999;
  storage.setItem(key, JSON.stringify(raw));
  const list = store.list();
  assert.deepEqual(list.damaged, [key]);
  assert.equal(list.records.length, 0);
  assert.deepEqual(list.recoverable.map((item) => item.project.name), ['Current', 'First']);
  assert.throws(() => store.save(current.project, current));
  assert.throws(() => store.remove(current.id, current.revision));
  const copy = store.save(list.recoverable[0].project);
  assert.notEqual(copy.id, current.id);
  assert.equal(store.recover(key), JSON.stringify(raw));
  raw.project.name = '';
  storage.setItem(key, JSON.stringify(raw));
  assert.deepEqual(store.list().recoverable.map((item) => item.project.name), ['First']);
});

test('a store bound to an extended engine validates saves, drafts, history and templates in isolation', () => {
  const { tab } = storageFixture();
  const custom = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: () => ({ p: 7, averageKw: null }) },
  });
  const factory = Store.withEngine(custom);
  const store = tab(factory);
  const load = { id: 'one', name: 'Flat', method: 'estimate', step: 1, pf: 1 };
  const first = store.save({ ...custom.defaults(), loads: [load] });
  store.save({ ...first.project, name: 'Updated' }, first);
  store.draft('draft', first.project);
  store.templates();
  store.saveTemplates([{ id: 't', name: 'Estimate', load }]);
  const reopened = tab(factory);
  assert.equal(reopened.active().runP, 7);
  assert.deepEqual(reopened.active().history[0].project, first.project);
  assert.deepEqual(reopened.list().drafts[0].project, first.project);
  assert.deepEqual(reopened.currentTemplates()[0].load, load);
  assert.throws(() => tab().active(), { field: 'method' });
  assert.throws(() => Store.withEngine({}), TypeError);
});

test('H01 custom summaries use the current formula across saved files, drafts and history', () => {
  const { tab } = storageFixture();
  const engine = (rate) => E.createEngine({
    estimate: { equipment: false, keys: [], calculate: (load) => ({ p: rate * load.step }) },
  });
  const original = tab(Store.withEngine(engine(10)));
  const network = E.network.empty();
  network.active = 'only';
  network.cases = [{ id: 'only', name: 'Only', off: [], steps: [['x'], ['d']] }];
  const loads = [
    { id: 'x', name: 'Estimate', method: 'estimate', step: 2, pf: 1 },
    { ...E.defaults().loads[0], id: 'd', kw: 24, qty: 1, efficiency: 100, demand: 50 },
  ];
  const first = original.save({ ...E.defaults(), network, loads });
  original.save({ ...first.project, name: 'Updated' }, first);
  original.draft('draft', first.project);
  assert.equal(first.runP, 22);
  const current = tab(Store.withEngine(engine(20)));
  const { records, drafts } = current.list();
  assert.equal(records[0].runP, 32);
  assert.equal(records[0].history[0].runP, 32);
  assert.equal(drafts[0].runP, 32);
  assert.equal(current.save(first.project, current.active()).history[0].runP, 32);
  assert.equal(original.active().runP, 22);
});

test('H01 built-in summaries stay cached and other adapters recompute when the method is unknown', () => {
  const { tab } = storageFixture();
  const saved = tab().save(E.defaults());
  let calls = 0;
  const adapter = { ...E, runningKw(p) { calls++; return E.runningKw(p); } };
  assert.equal(tab(Store.withEngine(adapter)).active().runP, saved.runP);
  assert.equal(calls, 0);
  delete adapter.isBuiltInMethod;
  assert.equal(tab(Store.withEngine(adapter)).active().runP, saved.runP);
  assert.equal(calls, 1);
});

test('a readable project opens even when the browser cannot remember the selection', () => {
  const project = require('../dist/engine.js').defaults();
  const { app, context, handlers } = boot(project);
  const saved = {
    schema: 1,
    revision: 'v1',
    time: 10,
    history: [],
    project: { ...project, name: 'Recovered workshop' },
  };
  context.localStorage.getItem = (key) => (key === 'loadcalc-file-workshop' ? JSON.stringify(saved) : null);
  const writes = [];
  context.localStorage.setItem = (key, value) => {
    writes.push([key, value]);
    throw new DOMException('Storage full', 'QuotaExceededError');
  };
  context.structuredClone = structuredClone;
  context.setTimeout = () => 0;
  const toast = { classList: { add() {}, remove() {} } };
  const query = context.document.querySelector;
  context.document.querySelector = (s) => (s === '#toast' ? toast : s === '#page-error' ? null : query(s));
  const button = { dataset: { action: 'open-project', id: 'workshop' } };
  handlers.click({ target: { closest: (s) => (s === '[data-action]' ? button : null) } });
  assert.deepEqual(writes, [['loadcalc-active', 'workshop']]);
  assert.match(app.innerHTML, /Recovered workshop/);
  assert.match(toast.textContent, /open it from Projects next time/i);
});

test('the standalone sensitivity worker and all dynamically imported scripts ship together', () => {
  const dist = join(__dirname, '..', 'dist');
  const run = (name) => vm.runInContext(readFileSync(join(dist, name), 'utf8'), worker, { filename: name });
  let output;
  const worker = vm.createContext({
    importScripts: (...names) => names.forEach(run),
    self: {
      postMessage: (rows) => {
        output = rows;
      },
    },
  });
  run('trial-worker.js');
  const example = JSON.parse(readFileSync(join(dist, 'load-quality-example.json'), 'utf8'));
  worker.self.onmessage({ data: example.project });
  assert.equal(output.length, 8);
  assert.ok(output.every((row) => row.subjectId && Number.isFinite(row.impact)));
});

test('EXT-03 non-equipment method renders its own basis, labels, counts and report formula', () => {
  const project = require('../dist/engine.js').defaults();
  project.loads = [{ id: 'x', method: 'estimate', step: 1, pf: 1, name: 'Example' }];
  const estimate = {
    equipment: false,
    keys: [],
    calculate: () => ({ p: 7, averageKw: null }),
    basis: () => '7 kW flat',
    display: { name: ['Fixed estimate', '定值估算'], formula: ['Fixed formula', '定值公式'] },
  };
  const { app, page, handlers } = boot(project, { estimate });
  for (const view of ['loads', 'results', 'report']) {
    handlers.click({ target: { closest: (s) => (s === '[data-view]' ? { dataset: { view } } : null) } });
    assert.match(app.innerHTML, /Fixed estimate/);
    assert.match(app.innerHTML, /7 kW flat/);
    assert.doesNotMatch(app.innerHTML, /undefined|NaN|Infinity/);
  }
  handlers.click({
    target: {
      closest: (s) => (s === '[data-action]' ? { dataset: { action: 'report-format', id: 'full' } } : null),
    },
  });
  assert.match(page.innerHTML, /Fixed formula/);
  assert.match(page.innerHTML, /1 entry/);
  assert.doesNotMatch(page.innerHTML, /undefined|NaN|Infinity/);
});

test('READ-01 startup labels follow equipment behavior and custom names', () => {
  const { context } = boot();
  const { startName } = context.LoadCalcLabels({
    E: context.LoadCalc,
    L: (en) => en,
    esc: String,
    edition: context.LoadCalcEdition,
  });
  assert.equal(startName({ method: 'area' }), 'No inrush assumed');
  assert.equal(startName({ type: 'general', start: 'direct' }), 'Normal connection');
  assert.equal(startName({ type: 'custom', behavior: 'motor', start: 'star' }), 'Star-delta');
  assert.equal(startName({ type: 'motor', start: 'custom', customStart: 'My start' }), 'My start');
});
test('all registered methods supply bilingual names and form hints', () => {
  const { context } = boot();
  const E = context.LoadCalc;
  const labels = context.LoadCalcLabels({ E, L: (a) => a, esc: String, edition: context.LoadCalcEdition });
  for (const { labelKey } of Object.values(E.methods)) {
    for (const table of [labels.methods, labels.methodHints, labels.methodBasis]) {
      assert.equal(table[labelKey]?.length, 2);
      assert.match(table[labelKey][0], /[A-Za-z]/);
      assert.match(table[labelKey][1], /[\u4e00-\u9fff]/);
    }
  }
});

test('load schedules sort by numeric step, keep ties stable and leave input order unchanged', () => {
  const { project } = JSON.parse(readFileSync(join(__dirname, '../dist/load-quality-example.json'), 'utf8'));
  for (const lastStep of [3, 10]) {
    project.stepCount = lastStep;
    project.loads.find((l) => l.id === 'l5').step = lastStep;
    const original = JSON.stringify(project.loads);
    const { app, page, handlers } = boot(project);
    function checkSchedule(html) {
      const table = html.split('analysis-table equipment-table')[1].split('</table>')[0];
      const rows = [...table.matchAll(/<tr><td [^>]*><b>([^<]+)<\/b>.*?<td [^>]*>(\d+)<\/td><\/tr>/gs)];
      assert.deepEqual(
        rows.map((m) => Number(m[2])),
        [1, 1, 2, 2, 3],
      );
      assert.deepEqual(
        rows.map((m) => m[1]),
        ['走廊照明', '办公插座', '排风机', '送风机', '控制室 UPS'],
      );
    }
    for (const view of ['results', 'report']) {
      handlers.click({ target: { closest: (s) => (s === '[data-view]' ? { dataset: { view } } : null) } });
      checkSchedule(app.innerHTML);
    }
    handlers.click({
      target: {
        closest: (s) => (s === '[data-action]' ? { dataset: { action: 'report-format', id: 'full' } } : null),
      },
    });
    checkSchedule(page.innerHTML);
    assert.equal(JSON.stringify(project.loads), original);
  }
});

test('browser entry point renders the load calculator and loads its local assets', () => {
  const { app, page, handlers, context, html } = boot();
  assert.match(app.innerHTML, /负载计算|LOAD ANALYSIS/);
  assert.equal(context.LoadCalcEdition.name, 'LoadCalc');
  assert.equal(context.LoadCalcEdition.storagePrefix, 'loadcalc');
  assert.match(html, /<title>LoadCalc<\/title>/);
  assert.match(app.innerHTML, /class="loadcalc-name">LoadCalc<\/strong>/);
  assert.doesNotMatch(app.innerHTML, /<img|href="https?:/);
  assert.equal(
    app.innerHTML.includes('data-view="selector"'),
    context.LoadCalcEdition.devices.some((d) => d.id === 'selector'),
  );
  assert.doesNotMatch(html, /gensets\.json|selector\.js/);
  for (const view of ['project', 'loads', 'sequence', 'results', 'report', 'templates', 'guide']) {
    handlers.click({
      target: { closest: (selector) => (selector === '[data-view]' ? { dataset: { view } } : null) },
    });
    assert.doesNotMatch(
      html + app.innerHTML,
      /catalog|产品目录|机组推荐|推荐型号|recommended generator|采购|询价|报价|供应商|procurement|supplier|enquiry|undefined|NaN/i,
    );
    if (view === 'report') {
      assert.match(app.innerHTML, /电力系统负载报告|Electrical Load Report/);
      assert.match(app.innerHTML, /负载特征|Load highlights/);
      assert.match(app.innerHTML, /24\.9%/);
      const report = app.innerHTML.split('<article class="report">')[1].split('</article>')[0];
      assert.match(report, /class="loadcalc-name">LoadCalc<\/strong>/);
      assert.doesNotMatch(report, /数据库选型|Generator database|P-SC206|PRP|ESP/);
      for (const n of ['140.81', '157.47', '204.33', '227.29', '176.02'])
        assert.ok(app.innerHTML.includes(n));
      assert.match(report, /计算复核|Input review/);
      assert.match(report, /按三相均分估算|Balanced three-phase estimate/);
      assert.match(report, /未提供 THDi|THDi unavailable/);
      assert.doesNotMatch(
        report,
        /计算可信度|Calculation confidence|分相电流与谐波|Phase currents and harmonics|计算依据与适用范围|Calculation basis and scope/,
      );
      for (const id of ['full', 'standard']) {
        handlers.click({
          target: {
            closest: (s) => (s === '[data-action]' ? { dataset: { action: 'report-format', id } } : null),
          },
        });
        assert.equal(/计算依据与适用范围|Calculation basis and scope/.test(page.innerHTML), id === 'full');
        assert.equal(/敏感性分析|Sensitivity/.test(page.innerHTML), id === 'full');
        assert.match(page.innerHTML, /204\.33/);
        assert.doesNotMatch(page.innerHTML, /NaN|undefined|数据库选型|Generator database/);
      }
    }
    if (view === 'results') {
      assert.match(app.innerHTML, /<details class="card net-results eng-analysis report-detail">/);
      assert.equal(app.innerHTML.split('class="trial-list">')[1].split('</ol>')[0].match(/<li>/g).length, 3);
    }
  }

  // AUD-01: exercise the edit, save/cancel and project export handlers on independent projects.
  assert.deepEqual(
    [
      editWithCycle('kw', 20),
      editWithCycle('qty', 2),
      editWithCycle('efficiency', 80),
      editWithCycle('name', 'Renamed'),
      editWithCycle('kw', '10.0'),
      editWithCycle('kw', 20, { cycle: false }),
      editWithCycle('kw', 20, { cancel: true }),
    ],
    [true, true, true, false, false, false, false],
  );
});

function editWithCycle(field, value, { cycle = true, cancel = false } = {}) {
  const project = require('../dist/engine.js').defaults();
  const motor = { ...project.loads[2], kw: 10, qty: 1, efficiency: 100 };
  project.loads[2] = motor;
  const states = [{ name: 'Run', seconds: 10, kw: 8, pf: 1 }];
  const id = cycle ? motor.id : project.loads[1].id;
  project.timeSeries = { duration: 40, interval: 10, profiles: [{ id, offset: 0, states }] };
  const expected = structuredClone(project.timeSeries);
  const { context, handlers } = boot(project);
  const modal = {
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
  };
  const toast = { textContent: '', classList: { add() {}, remove() {} } };
  const error = {};
  const nodes = { '#modal': modal, '#toast': toast, '#modal-error': error, '#load-form': null };
  const query = context.document.querySelector;
  context.document.querySelector = (s) => (s in nodes ? nodes[s] : query(s));
  context.document.querySelectorAll = () => [];
  context.document.createElement = () => ({ click() {} });
  context.setTimeout = () => 0;
  context.structuredClone = structuredClone;
  context.crypto = require('node:crypto').webcrypto;
  context.FormData = class {
    constructor(form) {
      return Object.entries(form.data);
    }
  };
  let saved;
  context.Blob = class {
    constructor([json]) {
      saved = JSON.parse(json).project;
    }
  };
  context.URL = { createObjectURL: () => 'blob:test', revokeObjectURL() {} };
  const click = (action) =>
    handlers.click({
      target: { closest: (s) => (s === '[data-action]' ? { dataset: { action, id: motor.id } } : null) },
    });
  const expectedValue = cancel ? motor[field] : field === 'name' ? value : Number(value);
  click('edit-load');
  assert.equal(modal.open, true);
  const form = {
    id: 'load-form',
    elements: [],
    data: { ...motor, [field]: String(value) },
    querySelector: query,
  };
  handlers.input({
    target: {
      form,
      tagName: 'INPUT',
      name: field,
      removeAttribute() {},
      closest: (s) => (s === '#load-form' ? form : null),
    },
  });
  if (cancel) click('close-modal');
  else handlers.submit({ target: form, preventDefault() {} });
  assert.equal(modal.open, false, error.textContent);
  const prompted = /review.{0,12}cycle/i.test(toast.textContent);
  click('export');
  assert.equal(saved.loads.find((l) => l.id === motor.id)[field], expectedValue);
  assert.equal(saved.timeSeries.profiles[0].states[0].kw, 8);
  assert.deepEqual(saved.timeSeries, expected);
  return prompted;
}
