const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const Store = require('../dist/project-store.js');
const Devices = require('../dist/devices.js');
const edition = require('../dist/edition.js');
const Sessions = require('../dist/project-session.js');
const Trials = require('../dist/trial-service.js');
const ReportData = require('../dist/report-data.js');

test('a bound report includes unquantified methods and preserves default engine isolation', () => {
  const engine = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: () => ({ p: 10 }) },
  });
  const project = E.defaults();
  const estimate = { id: 'x', name: 'Estimate', method: 'estimate', step: 1, pf: 1 };
  project.loads = [{ ...project.loads[0], id: 'd', demand: 50, source: '[measured]' }, estimate];
  const result = engine.calculate(project);
  const ranges = engine.projectRanges(project, result);
  assert.equal(ranges.partial, true);
  assert.equal(ranges.nominal, 22);
  assert.deepEqual(ranges.rows.map((row) => row.subjectId), ['d', 'x']);
  const unknown = ranges.rows[1];
  assert.equal(unknown.method, 'estimate');
  assert.deepEqual(unknown.missing, ['method']);
  assert.equal(unknown.low, null);
  assert.equal(unknown.high, null);
  const reports = ReportData.withEngine(engine);
  assert.deepEqual(reports.build(project, result).inputRanges, ranges);
  assert.deepEqual(reports.build(project).inputRanges, ranges);
  assert.equal(engine.inputRanges(project), null);
  assert.throws(() => ReportData.build(project), { field: 'method' });
  assert.throws(() => ReportData.withEngine({}), TypeError);
  const single = reports.build({ ...project, loads: [estimate] });
  assert.equal(single.inputRanges.partial, true);
  assert.equal(single.inputRanges.low, null);
  assert.equal(single.inputRanges.high, null);
});

function fixture() {
  const data = new Map();
  const storage = {
    get length() {
      return data.size;
    },
    key: (i) => [...data.keys()][i],
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  };
  let id = 0;
  const tab = () =>
    Store.create(
      storage,
      edition,
      () => String(++id),
      () => id,
    );
  return { storage, tab, data };
}
test('FMT-01 mode steps survive local storage, history and draft recovery', () => {
  const { tab } = fixture();
  const store = tab();
  const example = require('../dist/load-network-example.json').project;
  const base = store.save(example);
  const moved = E.moveStep(base.project, 1, 4);
  const current = store.save(moved, base);
  store.draft('backup', moved);
  const reopened = tab();
  assert.deepEqual(reopened.active().project, moved);
  assert.deepEqual(reopened.get(current.id).history[0].project, base.project);
  assert.deepEqual(reopened.list().drafts[0].project, moved);
  assert.equal(moved.version, 1);
});
test('API-09 row matching accepts the same legacy IDs as calculate', () => {
  const raw = E.defaults();
  delete raw.loads[0].id;
  const r = E.calculate(raw);
  assert.deepEqual(E.matchRows(raw, r), E.matchRows(E.normalize(raw), r));
  assert.equal(raw.loads[0].id, undefined);
});
test('CAL-04 maxima include ties across addition orders and exclude real differences', () => {
  const p = E.defaults();
  p.phases = 1;
  p.loads = [0.1, 0.2, 0.3].map((kw, i) => ({ ...p.loads[0], id: 'l' + i, kw, qty: 1, pf: 1, step: i + 1 }));
  p.network = E.network.empty();
  p.network.active = 'a';
  p.network.cases = [
    { id: 'a', name: 'Forward', off: [], steps: [['l0'], ['l1'], ['l2']] },
    { id: 'b', name: 'Reverse', off: [], steps: [['l2'], ['l1'], ['l0']] },
    { id: 'c', name: 'Smaller', off: ['l2'], steps: [['l0'], ['l1']] },
  ];
  const model = ReportData.build(p);
  for (const m of Object.values(model.maxima))
    assert.deepEqual(
      m.modes.map((c) => c.id),
      ['a', 'b'],
    );
});
test('new projects, old local data and the five most recent versions stay separate', () => {
  const { storage, tab } = fixture();
  const store = tab();
  storage.setItem(edition.legacyStoragePrefix + '-project', JSON.stringify(E.defaults()));
  assert.equal(store.active().id, 'legacy');
  const first = store.save(E.defaults());
  let last = first;
  for (let k = 1; k <= 8; k++) last = store.save({ ...last.project, name: 'file' + k }, last);
  assert.deepEqual(
    last.history.map((h) => h.project.name),
    ['file7', 'file6', 'file5', 'file4', 'file3'],
  );
  const copy = store.save(last.history[0].project);
  assert.notEqual(copy.id, last.id);
  assert.equal(store.get(last.id).project.name, 'file8');
  assert.equal(store.active().project.name, 'file7');
  assert.equal(store.list().records.length, 3);
  store.select('legacy');
  assert.deepEqual(store.active().project, E.defaults());
});
test('competing saves fork without overwriting another project', async () => {
  const { tab } = fixture();
  const a = tab(),
    b = tab(),
    base = a.save(E.defaults());
  const theirs = b.active();
  const locks = { request: async (k, commit) => commit() };
  const left = await a.save({ ...base.project, name: 'left' }, base, locks);
  const right = await b.save({ ...base.project, name: 'right' }, theirs, locks);
  assert.equal(right.fork, true);
  assert.notEqual(right.id, left.id);
  assert.equal(b.get(left.id).project.name, 'left');
  assert.equal(a.get(right.id).project.name, 'right');
});
test('malformed records are recoverable, drafts independent and quota errors do not corrupt the saved version', () => {
  const { tab, storage } = fixture();
  const a = tab(),
    p = E.defaults(),
    saved = a.save(p);
  const revision = a.draft('A', p);
  a.draft('B', { ...p, name: 'New' });
  storage.setItem('loadcalc-file-invalid', '{bad');
  assert.deepEqual(a.list().damaged, ['loadcalc-file-invalid']);
  assert.equal(a.recover('loadcalc-file-invalid'), '{bad');
  assert.throws(() => a.recover('loadcalc-active'));
  assert.throws(() => a.draft('B', { ...p, name: '' }));
  assert.equal(a.dropDraft('A', revision), true);
  assert.equal(a.list().drafts[0].project.name, 'New');
  storage.setItem = () => {
    throw new Error('quota');
  };
  assert.throws(() => a.save({ ...p, name: 'update' }, saved), /quota/);
  assert.deepEqual(a.active().project, p);
});
test('template files are independent and stale writers are blocked', () => {
  const { tab } = fixture();
  const a = tab(),
    b = tab();
  const items = [{ name: 'Unit', id: 't', load: E.defaults().loads[0] }];
  a.templates();
  b.templates();
  a.saveTemplates(items);
  assert.throws(() => b.saveTemplates([]), { code: 'templateConflict' });
  const file = E.exportTemplates(items);
  assert.equal(Object.hasOwn(file, 'project'), false);
  assert.deepEqual(E.readTemplates(file), items);
  assert.throws(() => E.readTemplates({ ...file, version: 2 }));
  assert.throws(() => E.readTemplates({ ...file, templates: [...items, ...items] }));
});
test('every calculation strategy checks its own fields and drops unrelated values', () => {
  for (const [method, rule] of Object.entries(E.methods)) {
    const l = { ...E.defaults().loads[0], method, area: 200, density: 10, utilization: 50, maxFactor: 1.3 };
    for (const k of rule.keys) {
      const { min, max } = E.fields[k];
      for (const x of [min, max]) assert.doesNotThrow(() => E.loadPower({ ...l, [k]: x }));
      for (const x of [min - 1, max + 1, NaN])
        assert.throws(() => E.loadPower({ ...l, [k]: x }), { field: k });
    }
    const saved = E.cleanLoad(l);
    for (const k of Object.values(E.methods).flatMap((m) => m.keys))
      assert.equal(k in saved, rule.keys.includes(k));
    assert.deepEqual(E.loadPower(saved), E.loadPower(l));
  }
});
test('a second device can mount lazily and cannot mutate load inputs. A failed mount is retryable', async () => {
  const helpers = { L: (t) => t, esc: (t) => t };
  const def = { id: 'test-device', title: ['Example', '示例'], requires: ['runP'] };
  let loads = 0;
  const host = Devices.create([def], helpers, async () => {
    if (++loads === 1) throw new Error('offline');
    return {
      api: {
        mount(el, { project, load, state }) {
          project.name = 'changed';
          load.runP = 0;
          state.count = (state.count || 0) + 1;
          el.innerHTML = String(state.count);
        },
      },
    };
  });
  assert.equal(loads, 0);
  const el = { isConnected: true },
    project = E.defaults(),
    load = E.calculate(project);
  const mount = () => host.mount(def.id, el, { project, load });
  await mount();
  assert.match(el.innerHTML, /role="alert"/);
  await mount();
  await mount();
  assert.equal(el.innerHTML, '2');
  assert.equal(loads, 2);
  assert.deepEqual(project, E.defaults());
  assert.deepEqual(load, E.calculate(project));
  host.reset();
  await mount();
  assert.equal(el.innerHTML, '1');
  assert.throws(() => Devices.create([def, def], helpers));
  assert.deepEqual(Devices.create([], helpers).nav(), []);
});

test('removing a project requires the current revision, leaving other projects untouched', () => {
  const store = fixture().tab();
  const first = store.save(E.defaults());
  const next = store.save({ ...first.project, name: 'updated' }, first);
  const other = store.save(E.defaults());
  assert.equal(store.remove('legacy', 'legacy'), false);
  assert.equal(store.remove(first.id, first.revision), false);
  assert.equal(store.get(next.id).project.name, 'updated');
  assert.equal(store.remove(next.id, next.revision), true);
  assert.equal(store.get(next.id), null);
  assert.equal(store.active().id, other.id);
});

test('saving B while editing C advances the revision and keeps the live draft until C is saved', async () => {
  const store = fixture().tab();
  const first = store.save({ ...E.defaults(), name: 'A' });
  const next = { ...first.project, name: 'C' };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const session = Sessions.create({
    store,
    initial: first,
    locks: { request: (_, commit) => gate.then(commit) },
    uid: () => 'draft',
    readDraft: () => next,
  });
  const writing = session.save({ ...first.project, name: 'B' });
  session.changed();
  session.backup();
  release();
  assert.equal((await writing).status, 'edited');
  assert.equal(store.active().project.name, 'B');
  assert.equal(store.list().drafts[0].project.name, 'C');
  assert.equal(session.dirty, true);
  const saved = await session.save(next);
  assert.equal(saved.status, 'saved');
  assert.equal(saved.record.fork, false);
  assert.equal(saved.record.id, first.id);
  assert.equal(store.list().records.length, 1);
  assert.equal(store.active().project.name, 'C');
  assert.deepEqual(
    store.active().history.map((v) => v.project.name),
    ['B', 'A'],
  );
  assert.equal(store.list().drafts.length, 0);
});

test('a queued save cannot select a project after the user has switched sessions', async () => {
  const store = fixture().tab();
  const first = store.save(E.defaults());
  const second = store.save({ ...first.project, name: 'Other' });
  let release;
  const locks = {
    request: (_, run) =>
      new Promise((resolve) => {
        release = () => resolve(run());
      }),
  };
  const session = Sessions.create({ store, initial: first, locks });
  const work = session.save({ ...first.project, name: 'Old project updated' });
  session.open(store.select(second.id));
  release();
  assert.equal((await work).status, 'detached');
  assert.equal(store.active().id, second.id);
  assert.equal(session.id, second.id);
  assert.equal(store.get(first.id).project.name, 'Old project updated');
});

test('editing while saving a copy keeps the original base and draft', async () => {
  const store = fixture().tab();
  const first = store.save(E.defaults());
  let release;
  const locks = {
    request: (_, run) =>
      new Promise((resolve) => {
        release = () => resolve(run());
      }),
  };
  const session = Sessions.create({
    store,
    initial: first,
    locks,
    uid: () => 'draft',
    readDraft: () => first.project,
  });
  const work = session.save({ ...first.project, name: 'Copy' }, true);
  session.changed();
  session.backup();
  release();
  assert.equal((await work).status, 'edited');
  assert.equal(session.id, first.id);
  assert.equal(store.active().id, first.id);
  assert.equal(session.dirty, true);
  assert.equal(store.list().drafts.length, 1);
  const update = session.save({ ...first.project, name: 'Updated' });
  release();
  const saved = await update;
  assert.equal(saved.record.id, first.id);
  assert.equal(store.list().drafts.length, 0);
});

const trialRows = (id) => [{
  name: String(id), subjectId: String(id), key: 'pf', base: 1, value: 0.9,
  changes: [0, 1, 1, 1], impact: 0.1, impactIndex: 1,
}];

test('trial service ignores stale responses, caches by snapshot and falls back for print or errors', () => {
  const jobs = [];
  const spawn = () => {
    const job = {
      terminate() {
        this.stopped = true;
      },
      postMessage() {},
    };
    jobs.push(job);
    return job;
  };
  let ready = 0;
  const service = Trials.create({ sensitivity: (p) => trialRows(p.id) }, () => ready++, spawn);
  const result = { rows: Array(30) };
  const get = (id, force) => service.get({ id }, result, force);
  assert.equal(get(1), null);
  assert.equal(get(2), null);
  assert.ok(jobs[0].stopped);
  jobs[0].onmessage({ data: trialRows(1) });
  assert.equal(ready, 0);
  jobs[1].onmessage({ data: trialRows(2) });
  assert.deepEqual(get(2), trialRows(2));
  assert.equal(ready, 1);
  get(3);
  assert.deepEqual(get(3, true), trialRows(3));
  jobs[2].onmessage({ data: trialRows('late') });
  assert.deepEqual(get(3), trialRows(3));
  get(4);
  jobs[3].onerror({ preventDefault() {} });
  assert.deepEqual(get(4), trialRows(4));
  assert.equal(ready, 2);
  assert.equal(jobs.length, 4);
});

test('failed worker and local trials settle once, print an omission notice and can be retried', () => {
  const vm = require('node:vm');
  // A trial update redraws just the sensitivity section, without loading any page layouts.
  const context = vm.createContext({});
  for (const file of ['report-tables', 'report']) {
    const filename = require.resolve('../dist/' + file + '.js');
    vm.runInContext(require('node:fs').readFileSync(filename, 'utf8'), context, { filename });
  }
  const jobs = [], notifications = [];
  const failure = new Error('Invalid trial');
  const trials = Trials.create(
    { sensitivity() { throw failure; } },
    (error) => notifications.push(error),
    () => {
      const job = { postMessage() {}, terminate() { this.stopped = true; } };
      jobs.push(job);
      return job;
    },
  );
  const project = {}, result = { rows: Array(25) };
  const ui = { L: (en) => en, distribution: {} };
  const report = context.LoadCalcReport({ project, result, view: 'report', trials }, ui, {});
  assert.match(report.trialSection(), /trial-pending/);
  jobs[0].onerror({ preventDefault() {} });
  jobs[0].onmessage({ data: trialRows('late') });
  assert.deepEqual(notifications, [failure]);
  assert.ok(jobs[0].stopped);
  assert.equal(trials.error, failure);
  const printed = report.trialSection(true);
  assert.match(printed, /Sensitivity results unavailable/);
  assert.match(printed, /retry-trials/);
  assert.doesNotMatch(printed, /trial-pending/);
  trials.reset();
  assert.equal(trials.get(project, result), null);
  jobs[1].onmessage({ data: [{ ...trialRows('bad')[0], impact: NaN }] });
  assert.deepEqual(notifications, [failure, failure]);
  trials.reset();
  assert.equal(trials.get(project, result), null);
  jobs[2].onmessage({ data: [] });
  assert.deepEqual(trials.get(project, result), []);
  assert.equal(trials.error, null);
  assert.equal(notifications.length, 3);
  trials.reset();
  assert.match(report.trialSection(true), /Sensitivity results unavailable/);
  assert.equal(jobs.length, 3);
});

test('a stalled trial recovers exactly once and a late response from an old mode is ignored', async () => {
  const jobs = [];
  const spawn = () => {
    const job = {
      terminate() {
        this.stopped = true;
      },
      postMessage() {},
    };
    jobs.push(job);
    return job;
  };
  let finish;
  const completed = new Promise((resolve) => {
    finish = resolve;
  });
  let notifications = 0;
  const service = Trials.create(
    { sensitivity: (p) => trialRows(p.network.active) },
    () => {
      notifications++;
      finish();
    },
    spawn,
    10,
  );
  const result = { rows: Array(10) };
  const project = { network: { active: 'first', nodes: Array(16) } };
  assert.equal(service.get(project, result), null);
  project.network.active = 'next';
  assert.equal(service.get(project, result), null);
  jobs[0].onmessage({ data: trialRows('first') });
  assert.equal(notifications, 0);
  await completed;
  assert.ok(jobs.every((job) => job.stopped));
  jobs[1].onmessage({ data: trialRows('late') });
  assert.deepEqual(service.get(project, result), trialRows('next'));
  assert.equal(notifications, 1);
});

test('report and trials match active loads by ID and reject results from a different mode or branch', () => {
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  const r = E.calculate(p);
  const reversed = { ...r, rows: [...r.rows].reverse() };
  const order = (result) => ReportData.build(p, result).rows.map((row) => row.load.id);
  assert.deepEqual(order(reversed), ['l1', 'l2', 'l4', 'l6', 'l5']);
  assert.deepEqual(E.sensitivity(p, reversed), E.sensitivity(p, r));
  const badRow = (patch) => ({ ...r, rows: [{ ...r.rows[0], ...patch }, ...r.rows.slice(1)] });
  const reject = (result) => {
    assert.throws(() => E.sensitivity(p, result), E.ValidationError);
    assert.throws(() => ReportData.build(p, result), E.ValidationError);
  };
  reject(badRow({ nodeId: 'root' }));
  reject(badRow({ method: 'unknown' }));
  reject({ ...r, levels: [...r.levels, r.levels[0]] });
  reject({ ...r, supply: { ...r.supply, voltage: p.voltage + 1 } });
  reject(badRow({ load: { ...r.rows[0].load, id: 'l3' } }));
  reject({ ...r, rows: [...r.rows, r.rows[0]] });
  p.network.cases.push({ ...p.network.cases[0], id: 'other', name: 'Same inputs' });
  p.network.active = 'other';
  reject(r);
});

test('numeric report model supports empty modes, independent maxima and ordered schedules', () => {
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  const source = JSON.stringify(p);
  const model = ReportData.build(p);
  assert.equal(model.modeId, 'c0');
  assert.equal(model.maxima.peakS.modes[0].id, 'c4');
  assert.equal(model.maxima.peakS.value.toFixed(2), '346.36');
  assert.equal(model.maxima.peakS.unit, 'kVA');
  assert.deepEqual([model.peak.time, model.peak.end, model.peak.overlap], [3, 4, true]);
  assert.deepEqual(
    model.rows.map((x) => x.load.step),
    [1, 1, 2, 2, 3],
  );
  assert.equal(model.phase.high.name, 'L2');
  assert.equal(model.phase.thdiCount, 3);
  assert.equal(model.assumptions.nominalVoltage, p.voltage);
  assert.equal(model.assumptions.missingThdiIds.length, 2);
  assert.ok(!model.assumptions.balancedLoadIds.includes('l3'));
  assert.equal(model.schedule.find((entry) => entry.load.id === 'l3').row, undefined);
  assert.equal(JSON.stringify(p), source);
  p.network.cases[0].off = p.loads.map((l) => l.id);
  p.network.cases[0].steps = [];
  const empty = ReportData.build(p);
  assert.equal(empty.peak, null);
  assert.equal(empty.review.status, 'empty');
  assert.equal(empty.maxima.peakS.value, model.maxima.peakS.value);
});

test('method registry covers every reference and trial', () => {
  const seen = new Set();
  for (const [id, rule] of Object.entries(E.methods)) {
    for (const k of rule.parameters) {
      assert.ok(!seen.has(k));
      seen.add(k);
      assert.equal(E.parameterMethods[k], id);
      assert.ok(rule.keys.includes(k));
      const entry = { key: k, name: 'Field', source: 'Project', value: E.fields[k].max };
      assert.deepEqual(E.network.parameters({ entries: [entry], matrix: null }).entries, [entry]);
    }
    for (const k of rule.trialKeys({ util: { factor: null } })) assert.ok(rule.keys.includes(k));
    assert.ok(rule.labelKey);
  }
});

function writeQueue() {
  const jobs = [];
  return {
    request(name, commit) {
      assert.equal(name, edition.storagePrefix + '-save');
      return new Promise((resolve, reject) =>
        jobs.push(() => {
          try {
            resolve(commit());
          } catch (error) {
            reject(error);
          }
        }),
      );
    },
    flush() {
      assert.equal(jobs.length, 2);
      for (const job of jobs) job();
    },
  };
}

test('CON-01 save and delete serialize and recheck the version in either order', async () => {
  for (const deleteFirst of [false, true]) {
    const { tab } = fixture(),
      a = tab(),
      b = tab(),
      lock = writeQueue();
    const base = a.save({ ...E.defaults(), name: 'prior' });
    const remove = () => b.remove(base.id, base.revision, lock);
    const update = () => a.save({ ...base.project, name: 'current' }, base, lock);
    const [deletion, saving] = deleteFirst ? [remove(), update()] : [update(), remove()].reverse();
    lock.flush();
    const saved = await saving;
    assert.equal(await deletion, deleteFirst);
    assert.equal(saved.fork, deleteFirst);
    assert.equal(a.get(saved.id).project.name, 'current');
    assert.equal(a.get(saved.id).history[0].project.name, 'prior');
  }
});

test('CON-02 in-memory adapters reject reentrant writes without Web Locks', () => {
  const { tab, storage } = fixture(),
    a = tab(),
    b = tab();
  const base = a.save(E.defaults());
  const set = storage.setItem;
  storage.setItem = (key, value) => {
    if (key.endsWith('file-' + base.id))
      assert.throws(() => b.save(base.project, base), /Concurrent storage write/);
    set(key, value);
  };
  const saved = a.save({ ...base.project, name: 'winner' }, base);
  storage.setItem = set;
  assert.equal(b.get(saved.id).project.name, 'winner');
  assert.equal(b.save(base.project, base).fork, true);
});

test('CON-03 simultaneous template commits recheck source after waiting', async () => {
  const { tab } = fixture(),
    a = tab(),
    b = tab(),
    lock = writeQueue();
  a.templates();
  b.templates();
  const entry = { name: 'unit', id: 't', load: E.defaults().loads[0] };
  const left = a.saveTemplates([entry], lock);
  const right = b.saveTemplates([{ ...entry, name: 'other' }], lock);
  lock.flush();
  await assert.rejects(right, { code: 'templateConflict' });
  assert.deepEqual(b.templates(), await left);
});

test('API-01 reports and trials reject stale electrical inputs, including node changes', () => {
  const p = E.defaults();
  p.network = E.network.empty();
  const result = E.calculate(p);
  for (const patch of [
    { kw: 100 },
    { qty: 2 },
    { efficiency: 80 },
    { pf: 0.6 },
    { demand: 70 },
    { method: 'utilization', utilization: 60, maxFactor: 1 },
    { step: 2 },
  ]) {
    const next = structuredClone(p);
    Object.assign(next.loads[0], patch);
    assert.throws(() => ReportData.build(next, result), E.ValidationError);
    assert.throws(() => E.sensitivity(next, result), E.ValidationError);
    assert.throws(() => E.audit(next, result), E.ValidationError);
  }
  p.network.nodes[0].kp = 50;
  assert.throws(() => ReportData.build(p, result), E.ValidationError);
  assert.throws(() => E.sensitivity(p, result), E.ValidationError);
});

test('API-02 legacy load IDs normalize identically with and without supplied results', () => {
  const p = E.defaults();
  delete p.loads[0].id;
  p.loads[2].id = p.loads[1].id;
  assert.deepEqual(ReportData.build(p), ReportData.build(p, E.calculate(p)));
  assert.equal(p.loads[0].id, undefined);
});

test('PERF-01 library uses saved active-mode summaries for files, history and drafts', () => {
  require('../dist/library.js');
  const { tab, storage } = fixture(),
    a = tab();
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  const first = a.save(p);
  const changed = structuredClone(p);
  changed.network.active = 'c4';
  const next = a.save(changed, first);
  a.draft('d', p);
  const near = (v, project) => assert.ok(Math.abs(v - E.calculate(project).runP) < 1e-8);
  near(next.runP, changed);
  near(next.history[0].runP, p);
  // An existing file without a summary still opens.
  const key = edition.storagePrefix + '-file-' + next.id;
  const raw = JSON.parse(storage.getItem(key));
  delete raw.runP;
  storage.setItem(key, JSON.stringify(raw));
  near(a.get(next.id).runP, changed);
  const library = globalThis.LoadCalcLibrary({
    L: (en) => en,
    fmt: String,
    esc: String,
    btn: () => '',
    getLang: () => 'en',
    E: {
      calculate() {
        assert.fail('full calculation during render');
      },
    },
  });
  const list = a.list();
  near(list.drafts[0].runP, p);
  const html = library.render(list, next.id);
  assert.ok(html.includes(next.runP + ' kW') && html.includes(first.runP + ' kW'));
});

test('CON-04 stale deletion targets only the observed backup, including legacy drafts', () => {
  const { tab, storage } = fixture();
  const a = tab(),
    b = tab(),
    p = E.defaults();
  a.draft('doc', p);
  const first = b.list().drafts[0];
  const second = a.draft('doc', { ...p, name: 'V2' });
  assert.notEqual(first.revision, first.id);
  assert.notEqual(first.revision, second);
  assert.equal(b.dropDraft(first.id, first.revision), false);
  assert.deepEqual(
    b.list().drafts.map((d) => d.project.name),
    ['V2'],
  );
  const set = storage.setItem;
  storage.setItem = () => {
    throw Error('quota');
  };
  assert.throws(() => a.draft('doc', p), /quota/);
  storage.setItem = set;
  assert.equal(b.list().drafts[0].revision, second);
  assert.equal(b.dropDraft('doc', second), true);
  storage.setItem('loadcalc-draft-old', JSON.stringify({ schema: 1, revision: 'old', time: 0, project: p }));
  const legacy = b.list().drafts[0];
  assert.equal(legacy.id, 'old');
  a.draft('old', { ...p, name: 'V3' });
  assert.equal(b.dropDraft(legacy.id, legacy.revision), true);
  assert.deepEqual(
    b.list().drafts.map((d) => d.project.name),
    ['V3'],
  );
});
