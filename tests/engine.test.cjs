const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
const load = (extra = {}) => ({
  id: 'test',
  name: 'Test',
  type: 'general',
  kw: 80,
  qty: 1,
  pf: 0.8,
  efficiency: 100,
  demand: 100,
  step: 1,
  start: 'direct',
  ...extra,
});
const p = (loads, extra = {}) => ({ ...E.defaults(), loads, ...extra });
const methodKeys = new Set(Object.values(E.methods).flatMap((rule) => rule.keys));
for (const [method, rule] of Object.entries(E.methods)) {
  test(method + ' validates its limits, removes unrelated fields and preserves trial inputs', () => {
    const raw = load({ method });
    for (const key of methodKeys) raw[key] = Math.max(1, E.fields[key].min);
    for (const key of rule.keys) {
      const { min, max } = E.fields[key];
      for (const value of [min, max]) {
        const project = E.normalize(p([{ ...raw, [key]: value }]));
        assert.equal(project.loads[0][key], value);
        assert.deepEqual(E.readProject(E.exportProject(project)).project, project);
      }
      for (const value of [min - 1, max + 1, undefined]) {
        assert.throws(() => E.normalize(p([{ ...raw, [key]: value }])), E.ValidationError);
      }
    }
    const project = E.normalize(p([raw]));
    for (const key of methodKeys) assert.equal(Object.hasOwn(project.loads[0], key), rule.keys.includes(key));
    const trials = E.sensitivity(project);
    for (const key of rule.trialKeys({ util: { factor: null } })) {
      assert.ok(
        trials.some((t) => t.subjectId === raw.id && t.key === key),
        key,
      );
    }
  });
}

test('sample localization changes only names and location and returns independent projects', () => {
  const english = E.defaults();
  assert.deepEqual(E.defaults('en'), english);
  assert.equal(english.name, 'Industrial Park · Standby Power');
  const chinese = E.defaults('zh');
  const names = { l1: '应急照明', l2: '办公及控制系统', l3: '消防泵', l4: '通风风机', l5: 'UPS 电源' };
  const expected = {
    ...english,
    name: '工业园区备用供电 · 示例',
    location: '中国上海',
    loads: english.loads.map((row) => ({ ...row, name: names[row.id] ?? row.name })),
  };
  assert.deepEqual(chinese, expected);
  chinese.loads[0].kw = 1;
  assert.deepEqual(E.defaults('zh'), expected);
  assert.deepEqual(E.defaults(), english);
});

test('schedule edits and calculation results use their own engine registry', () => {
  const rule = (kw) => ({ fixed: { equipment: false, keys: [], calculate: () => ({ p: kw }) } });
  const first = E.createEngine(rule(7));
  const second = first.createEngine(rule(11));
  const initial = p([], { stepCount: 2 });
  const input = load({ method: 'fixed' });
  const options = { create: true, id: 'custom' };
  const added = first.upsertLoad(initial, input, options);
  const moved = first.moveStep(added, 1, 2);
  assert.equal(added.loads[0].step, 1);
  assert.equal(moved.loads[0].step, 2);
  assert.deepEqual(second.removeLoad(moved, 'custom'), initial);
  const result = first.calculate(moved);
  near(result.runP, 7);
  near(second.calculate(moved).runP, 11);
  assert.equal(first.matchRows(moved, result).length, 1);
  assert.throws(() => second.matchRows(moved, result), { field: 'method' });
  assert.throws(() => E.upsertLoad(initial, input, options), E.ValidationError);
  assert.throws(() => first.removeLoad(initial, 'missing'), first.ValidationError);
});

test('editing one result cannot alter subsequent motor calculations', () => {
  const project = E.defaults();
  const result = E.calculate(project);
  result.rows[2].start.factor = 9;
  result.rows[2].load.kw = 999;
  assert.equal(project.loads[2].kw, 37);
  assert.equal(E.starts.star.factor, 2);
  assert.ok(Object.isFrozen(E.starts) && Object.isFrozen(E.starts.star));
  near(E.calculate(project).peakS, result.peakS);
});
test('the standalone load function validates inputs and flags high factors without clipping power', () => {
  assert.throws(() => E.loadPower(load({ kw: NaN })), E.ValidationError);
  assert.throws(() => E.loadPower(load({ start: ['direct'] })), E.ValidationError);
  const row = load({ kw: 100, method: 'utilization', utilization: 90, maxFactor: 2 });
  const r = E.calculate(p([row]));
  near(r.runP, 180);
  assert.equal(r.rows[0].checkFactors, true);
  assert.equal(E.loadPower({ ...row, utilization: 50 }).checkFactors, false);
});
test('power triangle sums reactive power rather than adding kVA', () => {
  const r = E.calculate(p([load(), load({ pf: 1, kw: 60 })]));
  near(r.runP, 140);
  near(r.runQ, 60);
  near(r.runS, Math.hypot(140, 60));
});
test('efficiency, quantity and demand scale operating input', () => {
  const l = E.loadPower(load({ kw: 20, qty: 2, efficiency: 80, demand: 50 }));
  near(l.p, 25);
  near(l.s, 31.25);
});
test('motor start uses full rated input even when operating demand is reduced', () => {
  const l = E.loadPower(load({ type: 'motor', kw: 80, demand: 50 }));
  near(l.p, 40);
  near(l.startS, 600);
  near(l.startP, 180);
});
test('sequential direct motor starts reduce the peak compared with simultaneous starts', () => {
  const l = load({ type: 'motor', kw: 20 });
  const simultaneous = E.calculate(p([l, { ...l, id: 'b' }]));
  const sequential = E.calculate(p([l, { ...l, id: 'b', step: 2 }]));
  assert.ok(sequential.peakS < simultaneous.peakS);
  near(sequential.runP, simultaneous.runP);
  assert.deepEqual(
    sequential.steps.map((s) => s.step),
    [1, 2],
  );
});
test('new step is combined with previous running P and Q', () => {
  const a = load({ kw: 10, pf: 1 }),
    b = load({ type: 'motor', kw: 10, step: 3 });
  const r = E.calculate(p([b, a]));
  const start = E.loadPower(b);
  near(r.steps[1].transientS, Math.hypot(10 + start.startP, start.startQ));
});
test('invalid and hostile numeric data is rejected', () => {
  for (const bad of [NaN, Infinity, -1, 0, '20']) assert.throws(() => E.calculate(p([load({ kw: bad })])));
  assert.throws(() => E.calculate(p([load({ pf: 1.1 })])));
  assert.throws(() => E.calculate(p([load({ qty: 1.5 })])));
  assert.throws(() => E.calculate(p([load({ step: 0 })])));
  assert.throws(() => E.calculate(p([load({ start: 'bogus' })])));
});
test('custom motor type uses defined starting method', () => {
  const a = E.loadPower(load({ type: 'custom', customType: 'Compressor', behavior: 'motor', start: 'star' })),
    b = E.loadPower(load({ type: 'motor', start: 'star' }));
  near(a.startS, b.startS);
  near(a.startP, b.startP);
});
test('custom startup multiplier and PF affect the actual power triangle', () => {
  const l = load({
    type: 'custom',
    customType: 'Special equipment',
    behavior: 'general',
    start: 'custom',
    customStart: 'Limited current',
    startFactor: 2.7,
    startPf: 0.65,
    demand: 25,
  });
  E.validateLoad(l);
  const x = E.loadPower(l);
  near(x.startS, 270);
  near(x.startP, 175.5);
  near(Math.hypot(x.startP, x.startQ), 270);
  near(x.p, 20);
});
test('custom fields cannot be omitted, infinite or out of range', () => {
  assert.throws(() => E.validateLoad(load({ type: 'custom' })));
  assert.throws(() => E.validateLoad(load({ start: 'custom' })));
  assert.throws(() =>
    E.validateLoad(load({ start: 'custom', customStart: 'x', startFactor: Infinity, startPf: 0.8 })),
  );
  assert.throws(() =>
    E.validateLoad(load({ start: 'custom', customStart: 'x', startFactor: 2, startPf: 0 })),
  );
});
test('move a load into an occupied step groups starts without losing equipment', () => {
  const before = p([load({ id: 'a', type: 'motor', step: 1 }), load({ id: 'b', type: 'motor', step: 2 })]);
  const after = E.moveLoad(before, 'b', 1);
  assert.equal(after.loads.length, 2);
  assert.equal(before.loads[1].step, 2);
  assert.deepEqual(
    after.loads.map((l) => l.step),
    [1, 1],
  );
  assert.ok(E.calculate(after).peakS > E.calculate(before).peakS);
});
test('moving a complete step preserves group membership and shifts intervening steps', () => {
  const before = p([
    load({ id: 'a', step: 1 }),
    load({ id: 'b', step: 1 }),
    load({ id: 'c', step: 2 }),
    load({ id: 'd', step: 3 }),
  ]);
  const after = E.moveStep(before, 1, 3);
  assert.deepEqual(
    after.loads.map((l) => l.step),
    [3, 3, 1, 2],
  );
  assert.deepEqual(E.moveStep(after, 3, 1).loads, before.loads);
  assert.equal(after.loads.length, before.loads.length);
});
test('move to an invalid or nonexistent step is rejected', () => {
  const before = p([load()], { stepCount: 4 });
  assert.throws(() => E.moveLoad(before, 'test', 5));
  assert.throws(() => E.moveLoad(before, 'unknown', 1));
  assert.throws(() => E.moveStep(before, 0, 2));
  assert.throws(() => E.moveStep(before, 1, 5));
});
test('moving a single load rejects ambiguous IDs until the project is normalized', () => {
  const raw = p([load(), load()]);
  assert.throws(() => E.moveLoad(raw, 'test', 2), { code: 'duplicate' });
  assert.throws(() => E.addStepWithLoad(raw, 'test'), { code: 'duplicate' });
  const moved = E.moveLoad(E.normalize(raw), 'test', 2);
  assert.deepEqual(
    moved.loads.map((l) => l.step),
    [2, 1],
  );
});
test('creating a step moves only the dragged equipment and respects the 20-step limit', () => {
  const before = p([load({ id: 'a' }), load({ id: 'b' })], { stepCount: 2 });
  const after = E.addStepWithLoad(before, 'b');
  assert.equal(after.stepCount, 3);
  assert.deepEqual(
    after.loads.map((l) => l.step),
    [1, 3],
  );
  assert.equal(before.loads[1].step, 1);
  assert.throws(() => E.addStepWithLoad({ ...before, stepCount: 20 }, 'a'));
});
test('deleting an occupied step merges its loads into the adjacent step', () => {
  const before = p([load({ id: 'a', step: 1 }), load({ id: 'b', step: 2 }), load({ id: 'c', step: 3 })], {
    stepCount: 3,
  });
  const middle = E.deleteStep(before, 2);
  assert.equal(middle.stepCount, 2);
  assert.deepEqual(
    middle.loads.map((l) => l.step),
    [1, 1, 2],
  );
  const first = E.deleteStep(before, 1);
  assert.deepEqual(
    first.loads.map((l) => l.step),
    [1, 1, 2],
  );
  assert.equal(first.loads.length, 3);
  assert.throws(() => E.deleteStep({ ...before, stepCount: 1, loads: [load()] }, 1));
});
test('template round-trip retains custom type and starting parameters', () => {
  const t = {
    id: 't1',
    name: 'Custom compressor',
    load: load({
      type: 'custom',
      customType: 'Compressor',
      behavior: 'motor',
      start: 'custom',
      customStart: 'Reduced start',
      startFactor: 2.5,
      startPf: 0.6,
    }),
  };
  const copy = JSON.parse(JSON.stringify([t]));
  assert.deepEqual(E.validateTemplates(copy), [t]);
  assert.throws(() => E.validateTemplates([t, t]));
});
test('normalization infers step count and repairs duplicate unlinked IDs', () => {
  const old = p([load({ id: 'same', step: 2 }), load({ id: 'same', step: 4 })]);
  delete old.stepCount;
  const next = E.normalize(old);
  assert.equal(next.stepCount, 4);
  assert.notEqual(next.loads[0].id, next.loads[1].id);
  near(E.calculate(old).runP, E.calculate(next).runP);
});
test('unlinked load IDs are repaired without stealing valid IDs, linked IDs fail explicitly', () => {
  const raw = p([undefined, ' ', 'a'.repeat(257), 'load-0', 'load-0'].map((id) => load({ id })));
  const clean = E.readProject(raw).project;
  assert.equal(clean.loads[3].id, 'load-0');
  assert.equal(new Set(clean.loads.map((l) => l.id)).size, 5);
  clean.network = E.network.empty();
  assert.deepEqual(E.readProject(E.exportProject(clean)).project.loads, clean.loads);
  for (const id of [undefined, ' ', 'a'.repeat(257), 'dup']) {
    const invalid = p([load({ id: 'dup' }), load({ id })], { network: E.network.empty() });
    assert.throws(() => E.normalize(invalid), E.ValidationError);
  }
});
test('normalized IDs round-trip through a branch and a disabled mode without rewriting valid IDs', () => {
  const boundary = 'a'.repeat(256);
  const invalid = ['a\rb', 'a\nb', 'a\0b'];
  const raw = p([boundary, ...invalid, 'load-1'].map((id) => load({ id })));
  const project = E.normalize(raw);
  assert.equal(project.loads[0].id, boundary);
  assert.equal(project.loads.at(-1).id, 'load-1');
  const ids = project.loads.map((l) => l.id);
  assert.ok(!invalid.some((key) => ids.includes(key)));
  project.network = E.network.empty();
  project.network.nodes.push({
    ...E.network.baseNode(),
    kind: 'panel',
    name: 'Panel',
    id: 'P',
    parent: 'root',
    members: ids,
  });
  const mode = { id: 'm', name: 'Mode', off: [ids[1]] };
  mode.steps = E.network.syncSteps(project.loads, mode);
  project.network.cases.push(mode);
  project.network.active = 'm';
  const restored = E.readProject(E.exportProject(project)).project;
  assert.deepEqual(restored.network.cases[0].steps, [ids.filter((id) => id !== ids[1])]);
  assert.deepEqual(restored, E.normalize(project));
  assert.deepEqual(
    E.calculate(restored).rows.map((row) => row.load.id),
    ids.filter((id) => id !== ids[1]),
  );
  for (const id of invalid) {
    const linked = structuredClone(project);
    linked.loads[1].id = linked.network.nodes[1].members[1] = linked.network.cases[0].off[0] = id;
    assert.throws(() => E.normalize(linked), E.ValidationError);
  }
});
test('automatic stage validation requires loads for sequence/results/report and no confirmation flags', () => {
  for (const stage of ['sequence', 'results', 'report'])
    assert.throws(() => E.validateStage(p([]), stage), { code: 'emptyLoads' });
  assert.doesNotThrow(() => E.validateStage(p([]), 'loads'));
  assert.doesNotThrow(() => E.validateStage(p([load()]), 'report'));
  assert.throws(() => E.validateStage(p([load()], { voltage: 0 }), 'loads'));
});

test('empty project has no demand or peak', () => {
  const r = E.calculate(p([]));
  for (const key of [
    'connectedKw',
    'runP',
    'runQ',
    'runS',
    'runA',
    'peakA',
    'peakS',
    'maxStepP',
    'steadyKw',
    'steadyKva',
    'pf',
    'units',
  ])
    near(r[key], 0);
  assert.equal(r.peak, null);
  assert.deepEqual(r.steps, []);
});
test('voltage and phases affect current only', () => {
  for (const [phases, voltage] of [
    [3, 400],
    [3, 11000],
    [1, 230],
  ]) {
    const r = E.calculate(p([load({ type: 'motor' })], { voltage, phases }));
    const divisor = voltage * (phases === 1 ? 1 : Math.sqrt(3));
    near(r.runA, 100000 / divisor);
    near(r.peakA, 600000 / divisor);
    near(r.runP, 80);
    near(r.steps[0].transientA, r.peakA);
  }
  for (const phases of [0, 2, '3', null]) assert.throws(() => E.calculate(p([load()], { phases })));
});
test('steady planning reference is independent of starting demand', () => {
  const r = E.calculate(p([load({ type: 'motor', qty: 2, efficiency: 80, demand: 50 })], { targetLoad: 80 }));
  near(r.connectedKw, 200);
  near(r.units, 2);
  near(r.runP, 100);
  near(r.runS, 125);
  near(r.steadyKw, 125);
  near(r.steadyKva, 156.25);
  near(r.peakS, 1500);
  assert.equal(r.rows[0].start.factor, 6);
});
test('prior loads are counted once and the largest kW and kVA events can differ', () => {
  const r = E.calculate(p([load({ type: 'motor', step: 1 }), load({ kw: 150, pf: 1, step: 3 })]));
  assert.equal(r.peak.step, 1);
  near(r.peakS, 600);
  near(r.peakP, 230);
  near(r.maxStepP, 180);
  near(r.steps[1].beforeS, 100);
  near(r.steps[1].transientS, Math.hypot(230, 60));
  assert.equal(r.rows[1].start, null);
});
test('an inrush estimate below final steady kVA is reported separately', () => {
  const r = E.calculate(
    p([
      load({ kw: 100, pf: 1 }),
      load({ step: 2, start: 'custom', customStart: 'x', startFactor: 1, startPf: 0.1 }),
    ]),
  );
  assert.ok(r.peakS < r.runS);
  near(r.peakS, Math.sqrt(22000));
  near(r.runS, Math.hypot(180, 60));
});
test('site and acceptance criteria never fabricate a derating or a voltage dip', () => {
  const a = E.calculate(p([load()], { altitude: 3500, temperature: 50, voltageDip: 5, frequency: 60 }));
  const b = E.calculate(p([load()], { voltageDip: null }));
  const { inputSnapshot: first, ...firstMetrics } = a;
  const { inputSnapshot: second, ...secondMetrics } = b;
  assert.notEqual(first, second);
  assert.deepEqual(firstMetrics, secondMetrics);
  for (const k of ['recommended', 'candidates', 'recommendedByAlternatorBrand', 'derate', 'requiredKva'])
    assert.ok(!(k in a));
});
test('v1 imports retain only load settings and reject unrelated file formats', () => {
  const input = {
    ...E.defaults(),
    engineBrand: 'old',
    alternatorBrand: 'old',
    tier: 'old',
    startSupport: 2.5,
    stepLimit: 50,
    reserve: 100,
  };
  delete input.phases;
  const imported = E.readProject({
    format: 'loadcalc-project',
    version: 1,
    project: input,
    catalog: [{ model: 'old' }],
    customCatalog: true,
    templates: [],
  });
  const exported = E.exportProject(imported.project, imported.templates);
  assert.equal(exported.version, 1);
  assert.equal(exported.format, 'loadcalc-project');
  assert.deepEqual(exported.project, E.defaults());
  assert.deepEqual(E.readProject(JSON.parse(JSON.stringify(exported))), imported);
  assert.doesNotMatch(JSON.stringify(exported), /catalog|brand|startSupport|stepLimit|reserve|tier/i);
  assert.throws(() => E.readProject({ ...exported, format: 'other-project' }), { code: 'format' });
});
test('200 loads across 20 steps work at arbitrary frequency without a product database', () => {
  const loads = Array.from({ length: 200 }, (_, i) => load({ step: (i % 20) + 1, kw: 10000 }));
  const r = E.calculate(p(loads, { frequency: 55, stepCount: 20 }));
  near(r.runP, 2000000);
  near(r.runS, 2500000);
  assert.equal(r.peak.step, 20);
  assert.throws(() => E.calculate(p([...loads, load()], { stepCount: 20 })));
});
test('UPS charging is an extra AC input per unit and is never reduced by demand or efficiency', () => {
  const ups = load({ type: 'ups', qty: 2, kw: 36, efficiency: 90, demand: 50, rechargeKw: 4 });
  const project = E.normalize(p([ups]));
  const r = E.calculate(project);
  near(r.rechargeKw, 8);
  near(r.runP, 48);
  near(r.connectedKw, 88);
  near(r.runS, 60);
  near(r.peakS, 60);
  near(E.calculate(p([{ ...ups, type: 'general' }])).runP, 40);
  assert.throws(() => E.validateLoad({ ...ups, rechargeKw: -5 }));
  assert.deepEqual(E.readProject(E.exportProject(project, [])).project, project);
});
test('known motor line current uses supply phases, voltage, quantity and starting PF', () => {
  const motor = load({ type: 'motor', start: 'current', startAmps: 200, startPf: 0.4, qty: 2, demand: 30 });
  for (const [phases, voltage] of [
    [1, 230],
    [3, 400],
  ]) {
    const r = E.calculate(E.normalize(p([motor], { phases, voltage })));
    near(r.peakA, 400);
    near(r.peakS, Math.sqrt(phases) * voltage * 0.4);
    near(r.peakP, r.peakS * 0.4);
    near(r.runP, 48);
  }
  for (const bad of [
    { type: 'general' },
    { startAmps: 0 },
    { startAmps: Infinity },
    { startPf: undefined },
  ]) {
    assert.throws(() => E.validateLoad({ ...motor, ...bad }));
  }
});
test('simultaneous scenario combines real and reactive contributions without changing the schedule', () => {
  const project = E.defaults(),
    before = JSON.stringify(project),
    r = E.calculate(project);
  const simultaneous = E.calculate({ ...project, loads: project.loads.map((l) => ({ ...l, step: 1 })) });
  near(r.simultaneousS, simultaneous.peakS);
  near(r.simultaneousA, simultaneous.peakA);
  assert.ok(r.simultaneousS > r.peakS);
  assert.equal(JSON.stringify(project), before);
});

const areaLoad = { id: 'a', name: 'Office', method: 'area', area: 1000, density: 15, pf: 0.8, step: 1 };
const utilLoad = load({
  id: 'b',
  method: 'utilization',
  kw: 30,
  qty: 2,
  efficiency: 75,
  utilization: 50,
  maxFactor: 1.4,
  demand: 10,
  step: 2,
});
test('legacy demand factors and explicit demand method agree across running and startup inputs', () => {
  const legacy = load({ type: 'motor', kw: 18, qty: 2, efficiency: 90, demand: 60 });
  const explicit = E.loadPower({ ...legacy, method: 'demand', utilization: 1, maxFactor: 3 });
  assert.deepEqual(explicit, E.loadPower(legacy));
  near(explicit.p, 24);
  near(explicit.startS, 300);
});
test('utilization factor converts mean to design kW once and does not reduce motor starting current', () => {
  const x = E.loadPower({ ...utilLoad, type: 'motor' });
  near(x.averageKw, 40);
  near(x.p, 56);
  near(x.q, 42);
  near(x.s, 70);
  near(x.startS, 600);
  const ups = E.loadPower({ ...utilLoad, type: 'ups', rechargeKw: 2 });
  near(ups.averageKw, 40);
  near(ups.p, 60);
  near(ups.inputKw, 84);
  assert.ok(!Object.hasOwn(E.cleanLoad(utilLoad), 'demand'));
});
test('area inputs are design watts per m², never equipment counts, nameplates or extra inrush', () => {
  const r = E.calculate(
    p([{ ...load({ type: 'motor', qty: 42, demand: 25 }), ...areaLoad }], { phases: 1, voltage: 230 }),
  );
  near(r.runP, 15);
  near(r.runQ, 11.25);
  near(r.runS, 18.75);
  near(r.peakS, r.runS);
  near(r.peakA, 18750 / 230);
  assert.equal(r.units, 0);
  assert.equal(r.areaCount, 1);
  near(r.connectedKw, 0);
  near(r.areaKw, 15);
  assert.deepEqual(E.cleanLoad({ ...load(), ...areaLoad }), areaLoad);
});
test('mixed calculations sum real and reactive demand and keep methods through project and template round trips', () => {
  const group = load({ id: 'c', method: 'demand', kw: 20, demand: 75, pf: 1, step: 3 });
  const project = E.normalize(p([areaLoad, utilLoad, group]));
  const r = E.calculate(project);
  near(r.runP, 86);
  near(r.runQ, 53.25);
  near(r.runS, Math.hypot(86, 53.25));
  near(r.connectedKw, 100);
  near(r.steps[1].runP, 71);
  near(r.steps[1].transientP, 71);
  assert.equal(r.units, 3);
  assert.equal(r.areaCount, 1);
  const templates = project.loads.map((l, i) => ({ id: String(i), name: l.name, load: l }));
  const saved = JSON.parse(JSON.stringify(E.exportProject(project, templates)));
  assert.deepEqual(E.readProject(saved), { project, templates });
});
test('require valid method-specific inputs', () => {
  for (const l of [
    load({ method: 'other' }),
    load({ method: null }),
    { ...areaLoad, area: 0 },
    { ...areaLoad, density: Infinity },
    { ...areaLoad, pf: 0 },
    { ...utilLoad, utilization: 101 },
    { ...utilLoad, utilization: undefined },
    { ...utilLoad, maxFactor: undefined },
    { ...utilLoad, maxFactor: 0.9 },
  ]) {
    assert.throws(() => E.calculate(p([l])), E.ValidationError);
  }
});

test('project, backup and template imports require a numeric v1 at every level', () => {
  const project = E.defaults();
  const backup = E.exportProject(project, []);
  const library = E.exportTemplates([]);
  assert.deepEqual([project.version, backup.version, backup.project.version, library.version], [1, 1, 1, 1]);
  for (const version of [undefined, null, 0, 2, 15, '1', true, 1.5]) {
    const invalid = { ...project, version };
    assert.throws(() => E.readProject(invalid), { code: 'version' });
    assert.throws(() => E.readProject({ ...backup, version }), { code: 'version' });
    assert.throws(() => E.readProject({ ...backup, project: invalid }), { code: 'version' });
    assert.throws(() => E.readTemplates({ ...backup, project: invalid }), { code: 'version' });
    assert.throws(() => E.readTemplates({ ...library, version }), { code: 'version', field: 'templates' });
  }
  assert.deepEqual(E.readProject(project).project, project);
  assert.throws(() => E.readProject({ ...project, templates: [] }), { code: 'format' });
});

test('project-only JSON excludes local templates, explicit backups preserve them', () => {
  const project = E.defaults();
  const templates = [{ id: 't', name: 'One', load: project.loads[0] }];
  assert.ok(!Object.hasOwn(E.exportProject(project), 'templates'));
  assert.deepEqual(E.readProject(E.exportProject(project, templates)).templates, templates);
});

test('sparse load and template arrays produce validation errors before serialization', () => {
  const project = p(Array(1));
  for (const read of [E.validate, E.normalize, E.exportProject])
    assert.throws(() => read(project), { code: 'format', field: 'load' });
  for (const read of [E.validateTemplates, E.exportTemplates, (items) => E.exportProject(E.defaults(), items)])
    assert.throws(() => read(Array(1)), { code: 'format', field: 'templates' });
});

test('v1 projects, template libraries and backups preserve pump records at every level of detail', () => {
  const pump = {
    shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000,
    drivenEfficiency: 80, efficiencySource: 'manufacturer', pointEfficiency: 90, ratedPf: 0.8,
  };
  const dutySelection = { total: 3, line: 2, zeroLines: [1], flowM3h: 360, headM: 10 };
  const basic = E.defaults();
  const template = (id, point) => ({
    id, name: 'Pump', load: load({ id, type: 'motor', motorPoint: { ...pump, ...point } }),
  });
  for (const point of [
    {},
    { drivenEfficiencySource: 'measured' },
    { drivenCondition: 'inService' },
    { minFlowM3h: 100 },
    { dutySelection, minFlowM3h: 100 },
  ]) {
    const entry = template('selected', point);
    const templates = [template('plain', {}), entry];
    const file = E.exportProject(p([entry.load]));
    const library = E.exportTemplates(templates);
    const backup = E.exportProject(basic, templates);
    assert.deepEqual([file.version, file.project.version, library.version, backup.version, backup.project.version],
      [1, 1, 1, 1, 1]);
    const stored = E.readProject(file).project.loads[0].motorPoint;
    for (const [key, value] of Object.entries(point)) assert.deepEqual(stored[key], value);
    assert.deepEqual(E.readTemplates(library)[1].load.motorPoint, stored);
    assert.deepEqual(E.readTemplates(backup), library.templates);
    assert.deepEqual(E.readProject(JSON.parse(JSON.stringify(backup))), { project: basic, templates: library.templates });
  }
  const selected = template('selected', { dutySelection });
  const backup = E.exportProject(p([selected.load]), [template('service', { drivenCondition: 'aged' })]);
  assert.equal(backup.version, 1);
  assert.deepEqual(E.readProject(backup).project, backup.project);
});

test('report statistics are independent of the UI and handle empty projects', () => {
  const r = E.calculate(E.defaults());
  const stats = E.summarize(r);
  near(
    stats.groups.reduce((n, g) => n + g.p, 0),
    r.runP,
  );
  near(
    stats.groups.reduce((n, g) => n + g.share, 0),
    100,
  );
  near(stats.maxStartStep.startP, r.maxStepP);
  near(stats.reductionPercent, 100 * (1 - r.peakS / r.simultaneousS));
  const empty = E.summarize(E.calculate(p([])));
  assert.deepEqual(empty.groups, []);
  assert.equal(empty.largest, null);
  assert.equal(empty.reductionPercent, 0);
});

test('EXT-01 a second non-equipment method adds no equipment or area counts', () => {
  const engine = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: () => ({ p: 7, averageKw: null }) },
  });
  const r = engine.calculate(p([{ id: 'x', name: 'Estimate', method: 'estimate', pf: 1, step: 1 }]));
  near(r.runP, 7);
  assert.equal(r.units, 0);
  assert.equal(r.areaCount, 0);
  assert.equal(r.areaKw, 0);
  assert.equal(engine.summarize(r).groups[0].units, 1);
});

test('EXT-02 second-stage fields must be complete and timing is motor-only', () => {
  const m = load({ type: 'motor', startSeconds: 2, secondSeconds: 4, secondAmps: 5, secondPf: 0.6 });
  for (const key of ['secondSeconds', 'secondAmps', 'secondPf'])
    assert.throws(() => E.validateLoad({ ...m, [key]: undefined }), { field: key });
  assert.throws(() => E.validateLoad(load({ startDelay: 0 })), { field: 'startSeconds' });
  assert.doesNotThrow(() => E.validateLoad(load({ zone: 'West', itemCode: 'a', thdi: 0 })));
});

test('REV-01 duplicate checks distinguish different coefficients, starts and densities', () => {
  const duplicate = (a, patch) =>
    E.audit(p([a, { ...a, id: 'b', ...patch }])).issues.some((i) => i.key === 'duplicate');
  const a = load({ type: 'motor' });
  assert.ok(duplicate(a, {}));
  for (const patch of [
    { pf: 0.7 },
    { demand: 60 },
    { efficiency: 95 },
    { start: 'star' },
    { startSeconds: 2 },
  ])
    assert.equal(duplicate(a, patch), false);
  assert.equal(duplicate(load({ method: 'area', area: 100, density: 5 }), { density: 7 }), false);
});

test('MNT-03 explicit starts take precedence over preset or ordinary connections', () => {
  assert.equal(E.loadPower(load()).start, null);
  assert.deepEqual(E.loadPower(load({ type: 'motor' })).start, E.starts.direct);
  assert.deepEqual(
    E.loadPower(load({ start: 'custom', customStart: 'a', startFactor: 3, startPf: 0.7 })).start,
    { factor: 3, pf: 0.7 },
  );
  assert.deepEqual(
    E.loadPower(load({ type: 'motor', start: 'current', startAmps: 5, startPf: 0.4 }), E.defaults()).start,
    { amps: 5, pf: 0.4 },
  );
});

test('API-04 preview and calculation enforce the same file version', () => {
  const raw = { ...E.defaults(), version: 2 };
  for (const calculate of [E.calculate, E.previewCalculate, E.validate, E.exportProject])
    assert.throws(() => calculate(raw), { code: 'version' });
  assert.deepEqual(E.previewCalculate(E.defaults()), E.calculate(E.defaults()));
  assert.equal(raw.version, 2);
});
test('project editors reject unknown versions before changing a load or its sequence', () => {
  for (const version of [2, 0, '1', 2.5]) {
    const project = p([load(), load({ id: 'other', step: 2 })], { version, stepCount: 2, future: 1 });
    const before = structuredClone(project);
    for (const edit of [
      () => E.upsertLoad(project, load(), { id: 'extra', create: true }),
      () => E.upsertLoad(project, load({ kw: 10 }), { id: 'test' }),
      () => E.removeLoad(project, 'test'),
      () => E.moveStep(project, 1, 2),
      () => E.moveLoad(project, 'test', 1),
      () => E.addStepWithLoad(project, 'test'),
      () => E.deleteStep(project, 1),
    ]) {
      assert.throws(edit, { code: 'version', field: 'project' });
      assert.deepEqual(project, before);
    }
  }
  const advanced = E.upsertLoad(p([load()]), load({ zone: 'East' }), { id: 'test' });
  assert.equal(advanced.version, 1);
  assert.equal(E.upsertLoad(advanced, load(), { id: 'test' }).version, 1);
  assert.equal(E.removeLoad(advanced, 'test').version, 1);
});
test('API-06 invalid active case must never become an all-on power summary', () => {
  const project = p([load()], { network: E.network.empty() });
  project.network.active = 'missing';
  assert.throws(() => E.runningKw(project), { field: 'cases' });
  project.network.cases = [{ id: 'off', name: 'Off', off: ['test'], steps: [] }];
  assert.throws(() => E.runningKw(project), { field: 'cases' });
  project.network.active = 'off';
  assert.equal(E.runningKw(project), 0);
  assert.equal(E.runningKw(project), E.calculate(project).runP);
});
test('MNT-06 step remapping handles both directions, boundaries and unchanged steps', () => {
  const project = p([1, 2, 3, 4].map((step) => load({ id: String(step), step })));
  for (const [from, to, expected] of [
    [1, 4, [4, 1, 2, 3]],
    [4, 1, [2, 3, 4, 1]],
    [2, 2, [1, 2, 3, 4]],
    [3, 2, [1, 3, 2, 4]],
  ])
    assert.deepEqual(
      E.moveStep(project, from, to).loads.map((l) => l.step),
      expected,
    );
  assert.deepEqual(
    project.loads.map((l) => l.step),
    [1, 2, 3, 4],
  );
});
test('REV-02 default zero and explicit zero represent the same electrical specification', () => {
  for (const [item, key] of [
    [load({ type: 'ups' }), 'rechargeKw'],
    [load({ type: 'motor', startSeconds: 3 }), 'startDelay'],
  ]) {
    const duplicate = (value) =>
      E.audit(p([item, { ...item, id: 'b', [key]: value }])).issues.some((i) => i.key === 'duplicate');
    assert.equal(duplicate(0), true);
    assert.equal(duplicate(1), false);
  }
});
test('EXT-06 utilization warnings cannot be emitted by unrelated methods', () => {
  const ext = E.createEngine({
    estimate: { equipment: false, keys: [], calculate: () => ({ p: 10, checkFactors: true }) },
  });
  assert.throws(() => ext.audit(p([load({ method: 'estimate' })])), { code: 'format', field: 'method' });
  const r = E.audit(p([load({ method: 'utilization', utilization: 80, maxFactor: 2 })]));
  assert.ok(r.issues.some((i) => i.key === 'over'));
});
test('EXT-07 shared editor controls cannot be re-registered as method fields', () => {
  for (const keys of [['kw'], ['step'], ['pf'], ['voltage'], ['startDelay'], ['area', 'area']]) {
    assert.throws(
      () => E.createEngine({ extra: { keys, parameters: [], calculate: () => ({ p: 1 }) } }),
      TypeError,
    );
  }
  const ext = E.createEngine({
    extra: { keys: ['area'], parameters: [], equipment: false, calculate: (l) => ({ p: l.area }) },
  });
  assert.equal(ext.methodKeys.filter((k) => k === 'area').length, 1);
});
test('EXT-04 and EXT-05 isolated registry drives area and equipment review semantics', () => {
  const estimate = { equipment: false, keys: [], calculate: () => ({ p: 7, averageKw: null }) };
  const engine = E.createEngine({
    estimate,
    site: { ...estimate, areaEstimate: true },
    appliance: { ...estimate, equipment: true, calculate: (l, base) => ({ p: base, averageKw: null }) },
  });
  assert.ok(Object.isFrozen(engine.methods));
  assert.equal(E.methods.estimate, undefined);
  assert.throws(() => E.createEngine({ area: estimate }), TypeError);
  const item = (method) => load({ id: method, method });
  const issues = (loads) => {
    const network = engine.network.empty();
    network.nodes[0].kp = 80;
    return engine.audit(p(loads, { network })).issues.map((i) => i.key);
  };
  assert.ok(issues([item('site'), item('appliance')]).includes('mixed'));
  assert.ok(!issues([item('site'), item('estimate')]).includes('mixed'));
  assert.ok(issues([item('site')]).includes('areaPath'));
  assert.ok(issues([item('site'), item('appliance')].map((l) => ({ ...l, zone: 'A' }))).includes('zone'));
});
