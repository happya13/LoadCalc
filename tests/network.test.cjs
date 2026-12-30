const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const N = E.network;
const sample = () => E.readProject(require('../dist/load-network-example.json')).project;
const modePlan = (p, id = p.network.active) => p.network.cases.find((c) => c.id === id).steps;
test('custom methods see the same active steps in full calculations, summaries and every trial', () => {
  const engine = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: (load) => ({ p: 10 * load.step }) },
  });
  const network = N.empty();
  network.active = 'normal';
  network.cases = [
    { id: 'normal', name: 'Normal', off: [], steps: [['x'], ['d']] },
    { id: 'reduced', name: 'Reduced', off: ['x'], steps: [['d']] },
  ];
  const project = E.defaults();
  project.network = network;
  project.loads = [
    { id: 'x', name: 'Estimate', method: 'estimate', step: 2, pf: 1 },
    { ...project.loads[0], id: 'd', kw: 24, pf: 1, demand: 50 },
  ];
  function verify(current, expected) {
    const baseline = engine.calculate(current);
    assert.equal(baseline.runP, expected);
    assert.equal(engine.runningKw(current), expected);
    const trials = engine.sensitivity(current, baseline);
    assert.ok(trials.some((trial) => trial.key === 'demand'));
    for (const trial of trials) {
      const next = structuredClone(current);
      next.loads.find((load) => load.id === trial.subjectId)[trial.key] = trial.value;
      const actual = engine.calculate(next);
      for (const [i, key] of ['runP', 'runS', 'peakS', 'runA'].entries())
        assert.ok(Math.abs(trial.changes[i] - (actual[key] - baseline[key])) < 1e-8, key);
    }
  }
  verify(project, 22);
  const other = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: (load) => ({ p: 20 * load.step }) },
  });
  const first = engine.calculate(project);
  assert.equal(other.calculate(project).runP, 32);
  assert.throws(() => other.sensitivity(project, first), { code: 'format', field: 'method' });
  assert.throws(() => require('../dist/report-data.js').withEngine(other).build(project, first), other.ValidationError);
  assert.throws(() => require('../dist/time-series.js').withEngine(other).simulate(
    project, { duration: 60, interval: 30, profiles: [] }, first,
  ), other.ValidationError);
  assert.throws(() => engine.matchRows(project, structuredClone(first)), engine.ValidationError);
  verify(engine.moveStep(project, 1, 2), 32);
  project.loads.reverse();
  verify(project, 22);
  network.active = 'reduced';
  verify(project, 12);
  assert.equal(project.loads[1].step, 2);
});

test('SEQ-01 initializing a new mode skips empty steps without merging other groups', () => {
  const p = E.defaults();
  const pump = p.loads.find((l) => l.step === 2);
  p.network = N.empty();
  p.network.cases = [
    { id: 'normal', name: 'Normal', off: [] },
    { id: 'emergency', name: 'Emergency', off: [pump.id] },
  ];
  for (const mode of p.network.cases) mode.steps = N.syncSteps(p.loads, mode);
  p.network.active = 'normal';
  const normal = E.calculate(p);
  p.network.active = 'emergency';
  const before = structuredClone(p);
  const emergency = E.normalize(p);
  assert.deepEqual(modePlan(emergency), [['l1', 'l2'], ['l4'], ['l5']]);
  assert.deepEqual(E.sequenceSteps(p), [1, 2, 3]);
  const result = E.calculate(p);
  assert.deepEqual(
    result.steps.map((s) => s.step),
    [1, 2, 3],
  );
  assert.deepEqual(
    result.rows.map((r) => r.load.step),
    [1, 1, 2, 3],
  );
  assert.deepEqual(p, before);
  emergency.network.active = 'normal';
  assert.deepEqual(E.calculate(emergency), normal);
  assert.deepEqual(normal.steps[1].names, [pump.name]);
});

test('SEQ-02 first, middle, last and all groups are deleted when emptied', () => {
  const p = sample();
  const c = p.network.cases[0];
  const before = structuredClone(c.steps);
  c.off = ['l1', 'l2', 'l3', 'l4', 'l5'];
  c.steps = N.syncSteps(p.loads, c);
  const one = E.normalize(p);
  assert.deepEqual(modePlan(one), [['l6']]);
  assert.equal(E.calculate(one).peak.step, 1);
  one.network.cases[0].off = p.loads.map((l) => l.id);
  one.network.cases[0].steps = N.syncSteps(one.loads, one.network.cases[0]);
  const empty = E.normalize(one);
  assert.deepEqual(modePlan(empty), []);
  assert.deepEqual(E.calculate(empty).steps, []);
  assert.throws(() => E.deleteStep(empty, 1), E.ValidationError);
  empty.network.cases[0].off = ['l3'];
  empty.network.cases[0].steps = N.syncSteps(empty.loads, empty.network.cases[0]);
  assert.deepEqual(modePlan(E.normalize(empty)), before);
});

test('SEQ-03 mode changes and JSON round trips preserve other modes and base assignments', () => {
  const p = sample();
  p.network.active = 'c2';
  const before = structuredClone(p);
  const normal = E.calculate(p).comparison[0];
  assert.deepEqual(modePlan(p), [['l1'], ['l5']]);
  const moved = E.moveStep(p, 1, 2);
  assert.deepEqual(modePlan(moved), [['l5'], ['l1']]);
  assert.deepEqual(E.moveStep(moved, 2, 1), before);
  assert.throws(() => E.moveStep(p, 1, 4), E.ValidationError);
  assert.throws(() => E.moveLoad(p, 'l3', 1), E.ValidationError);
  const merged = E.deleteStep(moved, 2);
  assert.deepEqual(modePlan(merged), [['l5', 'l1']]);
  const split = E.addStepWithLoad(merged, 'l1');
  assert.deepEqual(modePlan(split), modePlan(moved));
  const saved = E.readProject(JSON.parse(JSON.stringify(E.exportProject(split)))).project;
  assert.deepEqual(saved, split);
  assert.deepEqual(E.calculate(saved).comparison[0], normal);
  assert.deepEqual(saved.loads, before.loads);
  assert.deepEqual(
    saved.network.cases.filter((c) => c.id !== 'c2'),
    before.network.cases.filter((c) => c.id !== 'c2'),
  );
  assert.deepEqual(p, before);
});

test('SEQ-04 editing a load uses its mode step and removes an emptied group', () => {
  const p = sample();
  p.network.active = 'c2';
  const ups = p.loads.find((l) => l.id === 'l5');
  const changed = E.upsertLoad(p, ups, { id: 'l5', modeStep: 1 });
  assert.deepEqual(modePlan(changed), [['l1', 'l5']]);
  assert.deepEqual(modePlan(changed, 'c0'), modePlan(p, 'c0'));
  assert.deepEqual(changed.loads, p.loads);
  const added = E.upsertLoad(p, ups, { id: 'new', create: true, modeStep: 2 });
  assert.deepEqual(modePlan(added), [['l1'], ['l5', 'new']]);
  assert.deepEqual(modePlan(added, 'c0')[3], ['l5', 'new']);
  const moved = E.moveLoad(p, 'l1', 2);
  assert.equal(modePlan(moved).length, 1);
  assert.deepEqual(
    E.calculate(moved).rows.map((r) => r.load.step),
    [1, 1],
  );
  assert.deepEqual(E.sequenceSteps({ ...p, network: undefined, stepCount: 5 }), [1, 2, 3, 4, 5]);
  assert.throws(() => E.sequenceSteps({ ...p, network: { ...p.network, active: 'missing' } }), {
    field: 'cases',
  });
  assert.throws(() => E.sequenceSteps({ ...p, network: undefined, stepCount: 21 }), { field: 'stepCount' });
});

test('SEQ-05 invalid mode step references are rejected and stale calculation rows cannot be reused', () => {
  const p = sample();
  p.network.active = 'c2';
  const result = E.calculate(p);
  assert.equal(result.peak.step, 2);
  assert.equal(result.comparison[2].step, 2);
  assert.equal(result.levels.flatMap((g) => g.direct).find((l) => l.id === 'l5').step, 2);
  assert.throws(() => E.matchRows(E.moveStep(p, 1, 2), result), E.ValidationError);
  result.rows[1].load.step = 4;
  assert.throws(() => E.matchRows(p, result), E.ValidationError);
  for (const steps of [[['l1'], ['l1']], [['unknown']], [null], 'bad']) {
    p.network.cases[2].steps = steps;
    assert.throws(() => E.normalize(p), E.ValidationError);
  }
});

test('FMT-01 all v1 examples include complete plans and preserve edited sequences on export', () => {
  for (const source of [
    require('../dist/load-network-example.json'),
    require('../dist/load-quality-example.json'),
    require('../dist/time-example.json'),
  ]) {
    assert.equal(source.version, 1);
    assert.equal(source.project.version, 1);
    const original = E.readProject(source).project;
    assert.deepEqual(E.exportProject(original), source);
    const moved = E.moveStep(original, 1, E.sequenceSteps(original).length);
    const file = E.exportProject(moved);
    assert.equal(file.version, 1);
    assert.equal(file.project.version, 1);
    const round = E.readProject(JSON.parse(JSON.stringify(file))).project;
    assert.deepEqual(round, moved);
    assert.equal(E.calculate(round).peakS, E.calculate(moved).peakS);
    assert.notEqual(E.calculate(round).peakS, E.calculate(original).peakS);
    for (const version of [0, 2, 6, 15, '1']) {
      assert.throws(() => E.readProject({ ...file, version }), { code: 'version' });
      assert.throws(() => E.readProject({ ...file, project: { ...moved, version } }), { code: 'version' });
    }
  }
});

test('FMT-02 stored plans require exact coverage, including inactive modes', () => {
  const file = E.exportProject(sample());
  for (const [steps, code] of [
    [undefined, 'missingPlan'],
    [[], 'missingStepLoad'],
    [[['l1']], 'missingStepLoad'],
    [[['l1'], [], ['l5']], 'emptyStep'],
    [[['l1', 'l1'], ['l5']], 'duplicateStepLoad'],
    [[['l1'], ['l5', 'l1']], 'duplicateStepLoad'],
    [[['l1', 'bad'], ['l5']], 'unknownStepLoad'],
    [[['l1'], ['l5', 'l3']], 'inactiveStepLoad'],
  ]) {
    const broken = structuredClone(file);
    if (steps === undefined) delete broken.project.network.cases[2].steps;
    else broken.project.network.cases[2].steps = steps;
    const { network, loads } = broken.project;
    assert.throws(() => N.modeSteps(loads, network.cases[2]), { code, field: 'step' });
    assert.throws(() => N.clean(network, loads), { code, field: 'step' });
    assert.throws(() => E.readProject(broken), { code, field: 'step' });
    assert.throws(() => E.calculate(broken.project), { code });
  }
});

test('a fully inactive mode still needs an explicit empty plan on read', () => {
  const p = sample();
  const mode = p.network.cases[0];
  mode.off = p.loads.map((load) => load.id);
  delete mode.steps;
  for (const read of [E.normalize, E.exportProject, E.sequenceSteps, E.runningKw])
    assert.throws(() => read(p), { code: 'missingPlan', field: 'step' });
  assert.equal(Object.hasOwn(mode, 'steps'), false);
  mode.steps = N.syncSteps(p.loads, mode);
  assert.deepEqual(mode.steps, []);
  assert.equal(E.runningKw(p), 0);
});

test('API-07 property-only edits preserve mode grouping and peak even if the base step differs', () => {
  const example = require('../dist/load-network-example.json').project;
  const edit = E.upsertLoad(example, example.loads[0], { id: example.loads[0].id });
  assert.deepEqual(edit.network, example.network);
  const p = E.moveStep(sample(), 1, 4);
  for (const [id, key] of [
    ['c0', 'l6'],
    ['c2', 'l5'],
    ['c2', 'l3'],
  ]) {
    p.network.active = id;
    const load = p.loads.find((l) => l.id === key);
    const updated = E.upsertLoad(p, { ...load, name: 'Renamed' }, { id: key });
    assert.deepEqual(updated.network, p.network);
    assert.equal(E.calculate(updated).peakS, E.calculate(p).peakS);
    assert.equal(updated.loads.find((l) => l.id === key).name, 'Renamed');
  }
  assert.throws(() => E.upsertLoad(p, p.loads[2], { id: 'l3', modeStep: 1 }), E.ValidationError);
});

test('UI-03 preview and save agree when a mode has more steps or the last advanced field is cleared', () => {
  require('../dist/network-forms.js');
  require('../dist/network-ui.js');
  const base = E.defaults();
  base.loads = base.loads.slice(0, 2);
  base.stepCount = 1;
  base.network = N.empty();
  base.network.active = 'only';
  base.network.cases = [{ id: 'only', name: 'Only', off: [], steps: [['l1', 'l2']] }];
  let project = E.addStepWithLoad(base, 'l2');
  const ui = LoadCalcDistribution(
    { E, L: (en) => en, fmt: String },
    { state: () => ({ project, modalState: { id: 'l2' } }) },
  );
  const data = { ...project.loads[1], step: 2 };
  assert.match(ui.preview(data, 'root'), /Project contribution/);
  assert.deepEqual(ui.editLoad(data, 'root', 'l2'), project);
  project = E.normalize({
    ...base,
    network: N.empty(),
    loads: [base.loads[0], { ...base.loads[1], zone: 'Z' }],
  });
  assert.equal(project.version, 1);
  assert.match(ui.preview(base.loads[1], 'root'), /Project contribution/);
  const edited = ui.editLoad(base.loads[1], 'root', 'l2');
  assert.equal(edited.version, 1);
  assert.equal(Object.hasOwn(edited.loads[1], 'zone'), false);
});

test('MNT-07 deleting a load removes all references atomically and leaves other groups in order', () => {
  const p = E.moveStep(sample(), 1, 4);
  const before = structuredClone(p);
  const next = E.removeLoad(p, 'l4');
  for (const c of next.network.cases) {
    assert.deepEqual(
      c.steps,
      modePlan(p, c.id)
        .map((g) => g.filter((id) => id !== 'l4'))
        .filter((g) => g.length),
    );
    assert.ok(!c.off.includes('l4'));
  }
  assert.ok(next.network.nodes.every((n) => !n.members.includes('l4')));
  assert.throws(() => E.removeLoad(p, 'absent'), E.ValidationError);
  assert.deepEqual(p, before);
  assert.deepEqual(E.normalize(next), next);
});

test('SEQ-06 a sole load already in the last step produces no change', () => {
  const p = sample();
  p.network.active = 'c2';
  assert.equal(E.addStepWithLoad(p, 'l5'), p);
  assert.equal(E.moveLoad(p, 'l1', 1), p);
  assert.deepEqual(modePlan(E.addStepWithLoad(p, 'l1')), [['l5'], ['l1']]);
});

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} expected ${b}`);
function fixture() {
  const p = E.defaults(),
    net = (p.network = N.empty());
  const base = { ...p.loads[0], type: 'general', pf: 0.8, method: 'utilization', maxFactor: 1.2 };
  p.loads = [
    { ...base, id: 'a', kw: 4, qty: 2, efficiency: 80, utilization: 20 },
    { ...base, id: 'b', kw: 10, qty: 1, utilization: 60, step: 2 },
  ];
  net.nodes.push({
    ...N.baseNode(),
    kind: 'group',
    id: 'g',
    name: 'A',
    parent: 'root',
    members: ['a', 'b'],
    mode: 'manual',
    maxFactor: 1.5,
    kp: 80,
    kq: 90,
  });
  return p;
}
test('direct group uses individual electrical input, weights Ku, and replaces row Kmax once', () => {
  const p = fixture(),
    r = E.calculate(p),
    g = r.levels[1];
  near(g.util.ne, 400 / 150);
  near(g.util.ku, 40);
  near(g.util.mean, 8);
  near(g.beforeP, 12);
  near(g.beforeQ, 9);
  near(r.runP, 9.6);
  near(r.runQ, 8.1);
  near(r.runS, g.s);
  near(g.amps, r.runA);
  near(r.steps[0].runP, 2.4);
  assert.equal(p.loads[0].maxFactor, 1.2);
  assert.equal(r.rows[0].load.maxFactor, 1.5);
  assert.equal(r.levels[0].util, undefined);
});
test('separate active and reactive factors propagate to contributions but not motor starting kVA', () => {
  const p = fixture();
  p.loads[1].type = 'motor';
  Object.assign(p.network.nodes[0], { kp: 50, kq: 75 });
  const r = E.calculate(p);
  near(r.runP, 4.8);
  near(r.runQ, 8.1 * 0.75);
  near(r.levels[0].s, r.runS);
  near(r.rows[1].startS, 75);
  near(r.steps[1].transientP, 1.2 + 75 * 0.3);
  near(r.rows[0].s, r.rows[0].startS);
  near(
    E.summarize(r).groups.reduce((s, g) => s + g.share, 0),
    100,
  );
});
test('UPS recharge and area estimates stay outside ne and Ku', () => {
  const p = fixture();
  Object.assign(p.loads[0], { type: 'ups', rechargeKw: 3 });
  p.loads.push({ id: 'z', name: 'zone', method: 'area', area: 500, density: 10, pf: 1, step: 1 });
  const r = E.calculate(p);
  near(r.levels[1].util.pe, 20);
  near(r.levels[1].util.ku, 40);
  near(r.rechargeKw, 6);
  near(r.runP, 18 * 0.8 + 5);
  assert.equal(r.units, 3);
});
test('network lists reject holes before they turn into null in saved JSON', () => {
  for (const [field, corrupt] of [
    ['network', (net) => net.nodes.length++],
    ['network', (net) => net.nodes[0].members.length++],
    ['cases', (net) => net.cases.length++],
    ['parameters', (net) => net.parameters.entries.length++],
    ['matrix', (net) => { delete net.parameters.matrix.values[0][1]; }],
  ]) {
    const project = sample();
    project.network.parameters.matrix = N.parseMatrix('ne,20,60\n1,2,1.6\n5,1.5,1.2', 'Test');
    corrupt(project.network);
    for (const read of [E.validate, E.calculate, E.exportProject])
      assert.throws(() => read(project), { code: 'format', field });
  }
});

test('matrix bilinear interpolation includes boundaries and rejects extrapolation', () => {
  const m = {
    ne: [1, 5],
    ku: [20, 60],
    values: [
      [2, 1.6],
      [1.5, 1.2],
    ],
    source: 'test',
  };
  near(N.lookup(m, 3, 40), 1.575);
  near(N.lookup(m, 5, 60), 1.2);
  assert.equal(N.lookup(m, 5.01, 55), null);
  assert.equal(N.lookup(m, 2, 15), null);
  const p = fixture();
  p.network.nodes[1].mode = 'table';
  assert.equal(E.calculate(p).levels[1].util.fallback, true);
  p.network.parameters.matrix = m;
  const g = E.calculate(p).levels[1];
  near(g.beforeP, 8 * N.lookup(m, 400 / 150, 40));
  p.network.parameters.matrix.ne = [4, 5];
  const r = E.calculate(p);
  near(r.levels[1].beforeP, 8 * 1.2);
  assert.equal(r.comparison[0].fallback, true);
});
test('modes recalculate groups and steps and never insert an extra all-on case', () => {
  const p = fixture();
  p.network.cases = [
    { id: 'only', name: 'A', off: ['b'], steps: [['a']] },
    { id: 'empty', name: 'B', off: ['a', 'b'], steps: [] },
  ];
  p.network.active = 'only';
  let r = E.calculate(p);
  assert.equal(r.levels[1].util.ne, 2);
  near(r.levels[1].util.ku, 20);
  assert.equal(r.steps.length, 1);
  assert.equal(r.comparison.length, 2);
  near(r.runP, 2.4);
  p.network.active = 'empty';
  r = E.calculate(p);
  assert.equal(r.peak, null);
  assert.equal(r.runP, 0);
  assert.equal(r.comparison[1].count, 0);
});
test('v1 distribution preserves every mode and uses the same format with or without a network', () => {
  const p = sample(),
    file = E.exportProject(p);
  assert.equal(file.version, 1);
  assert.equal(file.project.version, 1);
  assert.equal(E.exportProject({ ...E.defaults(), network: N.empty() }).version, 1);
  assert.deepEqual(E.readProject(JSON.parse(JSON.stringify(file))).project, p);
  assert.equal(E.exportProject(E.defaults()).version, 1);
  const r = E.calculate(p);
  near(r.runP, 82.8793245614);
  near(r.levels.find((x) => x.id === 'C').util.factor, 1.54);
  assert.equal(r.comparison.length, 5);
  for (const c of r.comparison) {
    const s = E.calculate({ ...p, network: { ...p.network, active: c.id } });
    near(c.runS, s.runS);
    near(c.peakS, s.peakS);
    near(s.levels[0].p, s.runP);
  }
});
test('invalid distribution, load links, cases and incomplete lookup grids are rejected', () => {
  for (const mutate of [
    (n) => (n.nodes[1].parent = 'B'),
    (n) => (n.nodes[1].parent = 'unknown'),
    (n) => (n.nodes[1].kp = 120),
    (n) => n.nodes[1].members.push('l1'),
    (n) => n.cases[1].off.push('unknown'),
    (n) => (n.active = 'unknown'),
    (n) => n.parameters.matrix.ku.reverse(),
    (n) => n.parameters.matrix.values[1].pop(),
    (n) => (n.parameters.matrix.source = ''),
    (n) => (n.parameters.entries[0].value = 150),
  ]) {
    const p = sample();
    mutate(p.network);
    assert.throws(() => E.normalize(p), E.ValidationError);
  }
});

test('NET-01 invalid, disconnected and cyclic destinations preserve every membership', () => {
  for (const parent of [null, 'unknown', 'bad']) {
    const net = fixture().network;
    if (parent) net.nodes.push({ ...N.baseNode(), id: 'bad', parent, kind: 'group' });
    const original = structuredClone(net);
    assert.throws(() => N.assign(net, 'a', 'bad'), E.ValidationError);
    assert.deepEqual(net, original);
  }
});

test('NET-02 matrix header and dimensions are validated before committing', () => {
  require('../dist/network-forms.js');
  const net = N.empty();
  const old = { document: global.document, FormData: global.FormData };
  let commits = 0;
  try {
    global.document = { querySelector: () => null };
    global.FormData = class extends Map {
      constructor(csv) {
        super([
          ['csv', csv],
          ['source', 'verified'],
        ]);
      }
      getAll() {
        return [];
      }
    };
    const forms = LoadCalcNetworkForms(
      { E, textInput: () => '', btn: () => '', L: (en) => en },
      {
        modal() {},
        closeModal() {},
        commit(n) {
          N.clean(n, []);
          commits++;
        },
      },
      { getNet: () => net },
    );
    forms.open('matrix', '');
    for (const csv of ['Ku,20,80\n1,1,2\n2,1,2', 'ne,20,80\n1,1\n2,1,2', 'ne,20,10\n1,1,2\n2,1,2'])
      assert.throws(() => forms.submit(csv), { field: 'matrix' });
    assert.equal(commits, 0);
    forms.submit('ne\t20\t80\n1\t1\t2\n2\t1\t2');
    assert.equal(commits, 1);
  } finally {
    Object.assign(global, old);
  }
});

test('CAL-02 deep local outputs match the bottom-up reference even after ancestor underflow', () => {
  const p = E.defaults(),
    net = (p.network = N.empty());
  p.loads = [{ ...p.loads[0], phase: 'L1', thdi: 25, pf: 0.8 }];
  for (let i = 1; i <= 84; i++)
    net.nodes.push({
      ...N.baseNode(),
      kind: 'group',
      name: 'N',
      id: 'n' + i,
      parent: i === 1 ? 'root' : 'n' + (i - 1),
      kp: 0.01,
      kq: 0.01,
    });
  net.nodes.at(-1).members.push('l1');
  const result = E.calculate(p);
  assert.equal(result.levels.at(-1).pathP, 0);
  let kw = 24,
    kvar = 18;
  for (const g of result.levels.slice().reverse()) {
    kw = (kw * g.kp) / 100;
    kvar = (kvar * g.kq) / 100;
    const kva = Math.hypot(kw, kvar) * Math.hypot(1, 0.25);
    for (const [value, ref] of [
      [g.p, kw],
      [g.q, kvar],
      [g.s, kva],
      [g.amps, (kva * 1000 * Math.sqrt(3)) / 400],
    ]) {
      assert.ok(Number.isFinite(value));
      assert.ok(Math.abs(value - ref) <= Math.abs(ref) * 1e-12 + 10 * Number.MIN_VALUE);
    }
  }
  assert.equal(result.runP, kw);
});

test('MNT-04 add and edit a load atomically with its network assignment', () => {
  const p = fixture(),
    original = structuredClone(p);
  const options = { id: 'new', nodeId: 'g', create: true };
  const next = E.upsertLoad(p, p.loads[0], options);
  assert.equal(N.owner(next.network, 'new'), 'g');
  assert.equal(next.loads.length, 3);
  const before = structuredClone(next);
  const edit = { id: 'new', nodeId: 'root' };
  const changed = E.upsertLoad(next, { ...p.loads[0], kw: 7 }, edit);
  assert.equal(N.owner(changed.network, 'new'), 'root');
  assert.equal(changed.loads[2].kw, 7);
  for (const bad of [options, { ...edit, id: 'missing' }, { ...edit, nodeId: 'missing' }])
    assert.throws(() => E.upsertLoad(next, p.loads[0], bad), E.ValidationError);
  assert.throws(() => E.upsertLoad(next, { ...p.loads[0], kw: -1 }, edit), E.ValidationError);
  assert.deepEqual(p, original);
  assert.deepEqual(next, before);
});
test('MNT-05 matrix parser validates header, shape, axes and values without a DOM', () => {
  const parse = (csv) => N.parseMatrix(csv, 'Source');
  assert.deepEqual(parse(' NE，10，20\r\n1,2,3\n2\t4\t5'), {
    source: 'Source',
    ne: [1, 2],
    ku: [10, 20],
    values: [
      [2, 3],
      [4, 5],
    ],
  });
  for (const csv of [
    'Ku,10,20\n1,2,3\n2,4,5',
    'ne,10,20\n1,2\n2,4,5',
    'ne,10,20\n1,,3\n2,4,5',
    'ne,10,20\n1,2,3\n1,4,5',
    'ne,10,20\n1,NaN,3\n2,4,5',
  ])
    assert.throws(() => parse(csv), { field: 'matrix' });
});
