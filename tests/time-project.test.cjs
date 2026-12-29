const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const E = require('../dist/engine.js');
const Store = require('../dist/project-store.js');
const edition = require('../dist/edition.js');

const withSeries = (project = E.defaults()) => ({
  ...project,
  timeSeries: {
    duration: 7200,
    interval: 900,
    profiles: [
      {
        id: project.loads[0].id,
        offset: 120,
        states: [
          { name: 'Run', seconds: 400, kw: 17, pf: 0.9 },
          { name: 'Idle', seconds: 200, kw: 0, pf: 1 },
        ],
      },
    ],
  },
});
const example = () => E.readProject(require('../dist/load-quality-example.json')).project;
const roundTrip = (project) => E.readProject(JSON.parse(JSON.stringify(E.exportProject(project)))).project;

test('time profiles alone trigger v7 and leave static calculations and standalone templates unchanged', () => {
  const base = E.defaults();
  const p = withSeries(base);
  const templates = [{ id: 'example', name: 'Example', load: p.loads[0] }];
  const file = E.exportProject(p, templates);
  assert.equal(file.version, 7);
  assert.equal(file.project.version, 7);
  assert.deepEqual(E.readTemplates(file), templates);
  assert.equal(E.exportTemplates(templates).version, 1);
  const restored = roundTrip(p);
  assert.deepEqual(restored.timeSeries, p.timeSeries);
  assert.deepEqual(E.calculate(restored), E.calculate(base));
  assert.deepEqual(E.previewCalculate(restored), E.calculate(base));
  assert.deepEqual(E.createEngine({}).normalize(restored), restored);
  assert.equal(E.runningKw(restored), E.runningKw(base));
  assert.equal(E.exportProject(base).version, 3);
  assert.equal(E.exportProject(example()).version, 6);
});

test('v7 persists only normalized model inputs and rejects broken references, including without a tree', () => {
  const raw = withSeries();
  const original = structuredClone(raw.timeSeries);
  raw.timeSeries.measurements = [{ start: 0, kw: 99 }];
  raw.timeSeries.profiles[0].states[0].extra = 'unused';
  const clean = E.normalize(raw);
  assert.deepEqual(clean.timeSeries, original);
  raw.timeSeries.profiles[0].states[0].kw = 123;
  assert.deepEqual(clean.timeSeries, original);
  for (const id of [undefined, '', 'a\nb', 'l1']) {
    const invalid = withSeries();
    invalid.loads[1].id = id;
    assert.throws(() => E.normalize(invalid), { field: 'id' });
  }
  for (const mutate of [
    (p) => (p.timeSeries = null),
    (p) => (p.timeSeries.interval = 0),
    (p) => (p.timeSeries.profiles[0].id = 'missing'),
    (p) => (p.timeSeries.profiles[0].states[0].kw = -5),
    (p) => p.timeSeries.profiles.push(p.timeSeries.profiles[0]),
  ]) {
    const p = withSeries();
    mutate(p);
    for (const validate of [E.validate, E.normalize, E.calculate, E.exportProject])
      assert.throws(
        () => validate(p),
        (e) => e instanceof E.ValidationError && e.field === 'timeSeries',
      );
  }
});

test('v7 enforces envelope versions and v6 step integrity, even in inactive modes', () => {
  const file = E.exportProject(withSeries(example()));
  for (const version of [5, 6, 8, undefined]) {
    const project = { ...file.project, version };
    assert.throws(() => E.readProject({ ...file, version }), { code: 'version' });
    assert.throws(() => E.readProject({ ...file, project }), { code: 'version' });
    assert.throws(() => E.readProject({ ...file, version, project }), { code: 'version' });
  }
  const bad = structuredClone(file);
  delete bad.project.timeSeries;
  assert.throws(() => E.readProject(bad), { code: 'version' });
  const other = file.project.network.cases.find((mode) => mode.id !== file.project.network.active);
  delete other.steps;
  assert.throws(() => E.readProject(file), { code: 'missingPlan' });
  assert.throws(() => E.validate(file.project), { code: 'missingPlan' });
});

test('a bare time project cannot claim a legacy version to regenerate missing mode steps', () => {
  const { project } = E.exportProject(withSeries(example()));
  assert.deepEqual(E.readProject(project).project, project);
  for (const version of [undefined, 5, 6]) {
    assert.throws(() => E.readProject({ ...project, version }), { code: 'version', field: 'project' });
  }
  delete project.network.cases[0].steps;
  assert.throws(() => E.readProject({ ...project, version: 5 }), { code: 'version' });
  assert.throws(() => E.readProject(project), { code: 'missingPlan' });
});

test('editing, switching modes and reordering keep profiles by load ID, removal drops the profile', () => {
  const p = roundTrip(withSeries(example()));
  const { id } = p.loads[0];
  const renamed = E.upsertLoad(p, { ...p.loads[0], name: 'New name' }, { id });
  const moved = E.moveLoad(renamed, id, 2);
  moved.network.active = 'c4';
  const restored = roundTrip(moved);
  assert.deepEqual(restored.timeSeries, p.timeSeries);
  assert.deepEqual(restored.network, moved.network);
  const removed = E.removeLoad(restored, id);
  assert.deepEqual(removed.timeSeries, { ...p.timeSeries, profiles: [] });
  assert.deepEqual(roundTrip(removed), removed);
  assert.equal(restored.timeSeries.profiles.length, 1);
});

test('v7 survives local storage, draft backup and saved history', () => {
  const map = new Map();
  let seq = 0;
  const storage = {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i],
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
  const tab = () => Store.create(storage, edition, () => String(++seq));
  const store = tab();
  const base = store.save(withSeries());
  const changed = structuredClone(base.project);
  changed.timeSeries.interval = 300;
  store.save(changed, base);
  store.draft('unsaved', changed);
  const reopened = tab();
  assert.deepEqual(reopened.active().project, changed);
  assert.deepEqual(reopened.active().history[0].project, base.project);
  assert.deepEqual(reopened.list().drafts[0].project, changed);
});

test('the browser trial worker can evaluate v7 projects with the same static results', () => {
  const run = (file) => vm.runInContext(readFileSync(join(__dirname, '../dist', file), 'utf8'), context);
  let output;
  const context = vm.createContext({
    importScripts: (...files) => files.forEach(run),
    self: {
      postMessage: (rows) => {
        output = rows;
      },
    },
  });
  run('trial-worker.js');
  const p = roundTrip(withSeries(example()));
  const expected = E.sensitivity(p).slice(0, 8);
  context.self.onmessage({ data: p });
  assert.deepEqual(JSON.parse(JSON.stringify(output)), JSON.parse(JSON.stringify(expected)));
});
