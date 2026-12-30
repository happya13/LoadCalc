const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const make = (loads, extra = {}) => ({
  ...E.defaults(),
  loads: loads.map((l, i) => ({
    ...E.defaults().loads[1],
    name: 'Entry ' + i,
    id: 'id' + i,
    kw: 10,
    pf: 1,
    ...l,
  })),
  ...extra,
});
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} vs ${b}`);
const motor = { type: 'motor', start: 'current', startAmps: 100, startPf: 0.8, startSeconds: 5 };
test('sensitivity distinguishes same-name nodes, even after renaming or reordering', () => {
  const p = make([{ kw: 24 }, { kw: 18 }]);
  p.network = E.network.empty();
  for (const load of p.loads) {
    p.network.nodes.push({
      ...E.network.baseNode(),
      id: load.id,
      kind: 'panel',
      parent: 'root',
      members: [load.id],
      name: 'Panel',
      kp: 90,
    });
  }
  const trials = () => E.sensitivity(p).filter((t) => t.key === 'kp');
  const same = trials();
  assert.equal(same.length, 2);
  assert.equal(new Set(same.map((t) => t.name)).size, 2);
  assert.deepEqual(
    same.map((t) => t.subjectId),
    ['id0', 'id1'],
  );
  near(Math.abs(same[0].changes[0]), 2.16);
  near(Math.abs(same[1].changes[0]), 1.62);
  p.network.nodes[1].name = 'Other';
  p.network.nodes.reverse();
  const values = (t) => [t.subjectId, t.changes];
  assert.deepEqual(trials().map(values), same.map(values));
});
test('tied panels keep the same eight visible trials after the distribution tree is reordered', () => {
  const p = make(Array.from({ length: 18 }, () => ({})));
  p.network = E.network.empty();
  for (let i = 0; i < 9; i++) {
    p.network.nodes.push({
      ...E.network.baseNode(),
      id: 'panel-' + i,
      kind: 'panel',
      parent: 'root',
      members: p.loads.slice(2 * i, 2 * i + 2).map((l) => l.id),
      name: 'Panel',
      kp: 90,
    });
  }
  function visible() {
    const trials = E.sensitivity(p);
    const panels = trials.filter((t) => t.subjectType === 'node' && t.key === 'kp');
    assert.equal(new Set(panels.map((t) => t.subjectId)).size, 9);
    assert.equal(panels.length, 9);
    return trials.slice(0, 8).map((t) => t.subjectId);
  }
  const initial = visible();
  assert.equal(initial.length, 8);
  p.network.nodes.reverse();
  assert.deepEqual(visible(), initial);
});
test('sensitivity joins by load ID regardless of row order and rejects mismatched results', () => {
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  const r = E.calculate(p);
  const baseline = E.sensitivity(p, r);
  assert.equal(baseline.length, 28);
  assert.deepEqual(E.sensitivity(p, { ...r, rows: [...r.rows].reverse() }), baseline);
  for (const rows of [r.rows.slice(1), [r.rows[1], ...r.rows.slice(1)]])
    assert.throws(() => E.sensitivity(p, { ...r, rows }), E.ValidationError);
  const raw = make([{ id: undefined }]);
  assert.deepEqual(E.sensitivity(raw, E.calculate(raw)), E.sensitivity(raw)); // API-05
  assert.ok(E.sensitivity(raw).length);
});
test('unbalanced loads retain kW, use phase voltage and vector neutral current', () => {
  const r = E.calculate(
    make([
      { phase: 'L1', kw: 50 },
      { phase: 'L2', kw: 25 },
      { phase: 'L3', kw: 15 },
    ]),
  );
  const unit = (1000 * Math.sqrt(3)) / 400;
  near(r.runP, 90);
  near(r.runS, 90);
  near(r.runA, 50 * unit);
  near(r.phaseData.neutral, Math.sqrt(50 ** 2 + 25 ** 2 + 15 ** 2 - 50 * 25 - 25 * 15 - 15 * 50) * unit);
  near(r.phaseData.imbalance, 200 / 3);
  const b = E.calculate(make([{ phase: 'L1' }, { phase: 'L2' }, { phase: 'L3' }]));
  near(b.phaseData.neutral, 0);
  near(b.phaseData.imbalance, 0);
  assert.throws(() => E.calculate(make([{ phase: 'L2' }], { phases: 1 })), { field: 'phase' });
});
test('THDi corrects true PF once and RMS current includes harmonic content', () => {
  const a = E.calculate(make([{ pf: 0.8, thdi: 75 }]));
  near(a.runQ, 7.5);
  near(a.runS, 15.625);
  near(a.pf, 0.64);
  near(a.phaseData.phases[0].thdi, 75);
  const b = E.calculate(make([{ pf: 0.64, thdi: 75, pfBasis: 'true' }]));
  near(b.runS, a.runS);
  near(b.runQ, a.runQ);
  assert.throws(() => E.calculate(make([{ pf: 0.95, thdi: 75, pfBasis: 'true' }])), { code: 'inconsistent' });
  assert.throws(() => E.calculate(make([{ thdi: -2 }])), { field: 'thdi' });
});
test('balanced and L-N mixed with harmonics agree in hierarchy, statistics and startup', () => {
  const p = make([
    { thdi: 30, pf: 0.9, phase: 'L3' },
    { pf: 0.7, thdi: 50 },
  ]);
  p.network = E.network.empty();
  p.network.nodes.push({
    ...E.network.baseNode(),
    name: 'A',
    id: 'a',
    parent: 'root',
    kind: 'panel',
    members: ['id1'],
    kp: 80,
    kq: 60,
  });
  const r = E.calculate(p);
  near(r.runS, r.levels[0].s);
  near(r.runA, r.levels[0].amps);
  near(r.runS, r.peakS);
  near(r.runS, E.summarize(r).groups[0].s);
  near(r.levels[1].s, Math.hypot(8, 10 * Math.tan(Math.acos(0.7)) * 0.6) * Math.hypot(1, 0.5));
});
test('non-overlapping motors reduce peak and equal boundaries do not double count', () => {
  const a = E.calculate(make([motor, motor]));
  const b = E.calculate(make([motor, { ...motor, startDelay: 5 }]));
  const start = 100 * 0.4 * Math.sqrt(3);
  near(a.peakS, 2 * start);
  near(b.peakS, Math.hypot(10 + start * 0.8, start * 0.6));
  near(b.simultaneousS, a.peakS);
  assert.equal(b.peak.peakTime, 5);
  assert.equal(b.steps[0].timeline.length, 2);
  near(b.runP, 20);
});
test('simultaneous baseline removes delays and step boundaries but keeps late peaks', () => {
  const staged = { ...motor, secondSeconds: 2, secondAmps: 250, secondPf: 0.7 };
  const project = make([
    { ...staged, step: 1 },
    { ...staged, step: 2, startDelay: 4 },
  ]);
  const r = E.calculate(project);
  const reference = E.calculate(make([staged, staged]));
  near(r.simultaneousS, reference.peakS);
  near(r.simultaneousA, 500);
  near(r.simultaneousS, 500 * 0.4 * Math.sqrt(3));
  assert.equal(project.loads[1].startDelay, 4);
  assert.equal(project.loads[1].step, 2);
});
test('two stages and single phase connection use measured unit currents and independent maxima', () => {
  const x = { ...motor, phase: 'L2', qty: 2, secondSeconds: 1, secondAmps: 140, secondPf: 0.3 };
  const r = E.calculate(make([x]));
  near(r.peakS, (280 * 0.4) / Math.sqrt(3));
  near(r.peakA, 280);
  near(r.peakP, ((200 * 0.4) / Math.sqrt(3)) * 0.8);
  near(r.peak.transientP, r.peakS * 0.3);
  assert.equal(r.peak.peakTime, 5);
  assert.throws(() => E.calculate(make([{ ...x, secondAmps: undefined }])), { field: 'secondAmps' });
  assert.throws(() => E.calculate(make([{ startSeconds: 5 }])), { field: 'startSeconds' });
});
test('review warns without deleting plausible duplicates, rejects identical declared equipment IDs', () => {
  const p = make([
    { name: 'Room', zone: 'A', method: 'area', area: 100, density: 10 },
    { name: 'B', zone: 'a', demand: 80 },
    { name: 'B', zone: 'a', demand: 80 },
  ]);
  p.network = E.network.empty();
  p.network.nodes[0].kp = 90;
  p.network.nodes.push({
    ...E.network.baseNode(),
    name: 'A',
    id: 'a',
    parent: 'root',
    kind: 'panel',
    members: ['id1'],
    kp: 90,
  });
  const check = E.audit(p);
  const keys = check.issues.map((x) => x.key);
  for (const key of ['duplicate', 'zone', 'stack', 'demandPath', 'areaPath'])
    assert.ok(keys.includes(key), key);
  assert.equal(check.status, 'review');
  assert.equal(E.calculate(p).rows.length, 3);
  assert.throws(() => E.validate(make([{ itemCode: ' A-10' }, { itemCode: 'a-10' }])), { code: 'duplicate' });
});
test('sensitivity recalculates one input at a time and leaves project untouched', () => {
  const p = make([
    { demand: 80, pf: 0.9, phase: 'L2', thdi: 35 },
    { ...motor, startDelay: 3 },
  ]);
  const saved = JSON.stringify(p);
  const t = E.sensitivity(p);
  const d = t.find((v) => v.key === 'demand');
  near(Math.abs(d.changes[0]), 0.8);
  assert.ok(t.some((x) => x.key === 'startAmps'));
  assert.ok(t.every((x, i) => !i || x.impact <= t[i - 1].impact));
  assert.equal(JSON.stringify(p), saved);
});
test('lightweight trials agree with full calculations across all modes and starting stages', () => {
  const p = E.readProject(require('../dist/load-quality-example.json')).project;
  for (const c of p.network.cases) {
    p.network.active = c.id;
    const r = E.calculate(p);
    const trial = E.electrical.trialMetrics(r.rows, p);
    for (const k of ['runP', 'runS', 'peakS', 'runA']) near(trial[k], r[k]);
    for (const t of E.sensitivity(p, r)) {
      const next = structuredClone(p);
      if (t.subjectType === 'node') {
        const node = next.network.nodes.find((g) => g.id === t.subjectId);
        if (t.key === 'maxFactor') node.mode = 'manual';
        node[t.key] = t.value;
      } else {
        const l = next.loads.find((l) => l.id === t.subjectId);
        const start = r.rows.find((x) => x.load.id === l.id).start;
        if (start?.factor && ['startPf', 'startFactor'].includes(t.key))
          Object.assign(l, {
            start: 'custom',
            customStart: 'Test',
            startPf: start.pf,
            startFactor: start.factor,
          });
        l[t.key] = t.value;
      }
      const check = E.calculate(next);
      ['runP', 'runS', 'peakS', 'runA'].forEach((k, i) => near(check[k] - r[k], t.changes[i]));
    }
  }
});
test('extended data and valid templates round-trip with a guarded version', () => {
  const p = make([
    {
      ...motor,
      itemCode: 'P01',
      zone: 'Room',
      phase: 'L1',
      startDelay: 1,
      thdi: 12,
      secondAmps: 25,
      secondSeconds: 2,
      secondPf: 0.7,
    },
  ]);
  const file = E.exportProject(p);
  assert.equal(file.version, 1);
  assert.deepEqual(E.readProject(file).project.loads, p.loads);
  const t = E.exportTemplates([{ id: 'test', name: 'Test', load: p.loads[0] }]);
  assert.deepEqual(E.readTemplates(t)[0].load, p.loads[0]);
  assert.equal(t.version, 1);
  assert.throws(() => E.readProject({ ...file, version: 2 }), { code: 'version' });
});
