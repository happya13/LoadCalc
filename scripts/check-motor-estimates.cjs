'use strict';
// Independent acceptance probes, separate from the original v8 tests and their fixtures.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const T = require('../dist/time-series.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);
const rated = { kw: 37.285, qty: 1, efficiency: 90.67706510740008, poles: 4 };
const curve = (shaftLoad, patch) => E.motorInput({ ...rated, shaftLoad, efficiencySource: 'curve', ...patch });
const reject = (fn) => assert.throws(fn, E.ValidationError);
// EnergyPlus 24.1 Engineering Reference, Air System Fans, Table 7. 4 poles, 50 hp.
// Derived from eta_max=0.9129, which is NOT the efficiency at 100% load.
for (const [load, expected] of [[25, 87.36355905], [50, 90.89038404], [75, 91.21825456], [100, rated.efficiency]]) {
  const x = curve(load);
  near(x.pointEfficiency, expected);
  near(x.p, x.shaftKw + x.lossKw);
  assert.deepEqual(x.curveHp, [50]);
  console.log('4-pole 50 hp: load %, efficiency %, input kW', load, x.pointEfficiency, x.p);
}
near(curve(100, { efficiency: 92 }).pointEfficiency, 92);
assert.equal(curve(50, { poles: undefined }).assumedPoles, true);
assert.ok(curve(25).warnings.includes('lowLoad'));
assert.ok(curve(50, { start: 'vfd' }).warnings.includes('vfd'));
for (const poles of [2, 3, 6, 8]) reject(() => curve(50, { poles }));
for (const kw of [0.7, 95]) reject(() => curve(50, { kw }));
for (const load of [0, -1, 101]) reject(() => curve(load));
reject(() => curve(50, { efficiency: 100 }));
reject(() => curve(50, { pointEfficiency: 86 }));
reject(() => curve(50, { noLoadAmps: 2, lineResistance: 0.8 }));
const midpoint = curve(50, { kw: 0.7457 * Math.sqrt(25 * 50), efficiency: 91 });
assert.deepEqual(midpoint.curveHp, [25, 50]);
const f = (x) => x * (1.113006 / (0.0399945 + x) - 0.076604);
near(midpoint.pointEfficiency, 91 * f(0.5) / f(1));
// Synthetic balanced three-phase test, resistance measured line-to-line.
const motor = {
  id: 'm', name: 'Motor', kw: 18, qty: 2, efficiency: 90, type: 'motor', pf: 0.7, step: 1, start: 'direct',
  motorPoint: { shaftLoad: 50, efficiencySource: 'noLoad', noLoadKw: 0.6, noLoadAmps: 10,
    lineResistance: 0.4, ratedPf: 0.8, poles: 4 },
};
const make = (point) => ({ ...motor, motorPoint: { ...motor.motorPoint, ...point } });
const x = E.motorOperatingPoint(motor);
near(x.copperKw, 0.06);
near(x.constantKw, 0.54);
near(x.p, 19.9);
near(x.curveCheckKw, curve(50, { kw: 18, qty: 2, efficiency: 90 }).p);
assert.equal(E.motorOperatingPoint(make({ poles: 2 })).curveCheckKw, undefined);
near(E.motorInput({ kw: 18, qty: 2, shaftLoad: 0, noLoadKw: 0.6 }).p, 1.2);
near(x.lossKw, 1.9);
near(E.motorOperatingPoint(make({ shaftLoad: 0 })).p, 1.2);
assert.equal(E.motorOperatingPoint(make({ shaftLoad: 0 })).pointEfficiency, null);
near(E.motorOperatingPoint(make({ shaftLoad: 100 })).p, 40);
near(E.loadPower(motor).startS, 300);
console.log('Per motor copper, other no-load losses / row input, losses kW', x.copperKw, x.constantKw, x.p, x.lossKw);
for (const patch of [{ noLoadKw: 2.1 }, { noLoadKw: 0 }, { lineResistance: 6 }, { noLoadAmps: undefined },
  { noLoadKw: undefined }, { confidence: 'high' }, { pointEfficiency: 92 }]) reject(() => E.loadPower(make(patch)));
const p = { ...E.defaults(), loads: [motor], stepCount: 1 };
const file = E.exportProject(p);
assert.equal(file.version, 9);
assert.equal(file.project.loads[0].motorPoint.confidence, 'medium');
assert.equal(file.project.loads[0].motorPoint.method, 'lossSplit');
for (const patch of [{ confidence: 'high' }, { method: 'direct' }]) {
  const tampered = structuredClone(file);
  Object.assign(tampered.project.loads[0].motorPoint, patch);
  reject(() => E.readProject(tampered));
}
assert.deepEqual(E.readProject(JSON.parse(JSON.stringify(file))).project, file.project);
reject(() => E.readProject({ ...file, version: 8, project: { ...file.project, version: 8 } }));
const lib = E.exportTemplates([{ id: 't', name: 'One', load: motor }]);
assert.equal(lib.version, 4);
assert.deepEqual(E.readTemplates(lib)[0].load.motorPoint, file.project.loads[0].motorPoint);
near(T.simulate(p, { duration: 3600, interval: 900, profiles: [] }).energyKwh, 19.9);
assert.ok(E.sensitivity(p).every((t) => Number.isFinite(t.impact)));
const manual = { ...motor, motorPoint: { shaftLoad: 50, ratedPf: 0.8, pointEfficiency: 80 } };
assert.equal(E.motorOperatingPoint(manual).efficiencySource, 'unknown');
assert.equal(E.exportProject({ ...p, loads: [manual] }).version, 8);
for (const efficiencySource of ['manufacturer', 'measured', 'nameplate', 'curve']) {
  const mp = { shaftLoad: 50, ratedPf: 0.8, efficiencySource };
  if (efficiencySource !== 'curve') mp.pointEfficiency = 80;
  const l = { ...motor, motorPoint: mp };
  const project = { ...p, loads: [l] };
  const result = E.calculate(project);
  near(result.rows[0].startS, 300);
  assert.equal(result.rows[0].operatingPoint.efficiencySource, efficiencySource);
  assert.equal(E.exportProject(project).version, 9);
  assert.ok(E.sensitivity(project).every((t) => Number.isFinite(t.impact)));
  if (efficiencySource !== 'curve') near(result.runP, 22.5);
  else assert.equal(E.exportProject(project).project.loads[0].motorPoint.pointEfficiency, undefined);
}
const ieMotor = {
  ...motor, kw: 37, efficiency: E.ratedLimit(37, 'IE3', 4, 50, 3),
  motorPoint: { shaftLoad: 32, ratedPf: 0.8, efficiencySource: 'curve', ratedClass: 'IE3', poles: 4 },
};
assert.equal(ieMotor.efficiency, 93.9);
const ie = { ...p, loads: [ieMotor] };
assert.equal(E.calculate(ie).rows[0].operatingPoint.confidence, 'low');
assert.ok(E.sensitivity(ie).every((t) => t.key !== 'efficiency'));
reject(() => E.calculate({ ...ie, frequency: 60 }));
reject(() => E.calculate({ ...ie, phases: 1 }));
reject(() => E.calculate({ ...p, phases: 1 }));
reject(() => E.loadPower({ ...ieMotor, efficiency: 92 }));
for (const args of [[37, 'IE5', 4], [36, 'IE3', 4], [37, 'IE3', 2], [37, 'IE3', undefined]])
  reject(() => E.ratedLimit(...args, 50, 3));
const light = { ...ieMotor, motorPoint: { ...ieMotor.motorPoint } };
delete light.motorPoint.ratedClass;
assert.ok(E.sensitivity({ ...p, loads: [light] }).some((t) => t.key === 'shaftLoad'));
let count = 0;
for (const [poles, hp, eta] of [[8, 1, 66], [4, 1, 77], [4, 5, 84], [4, 10, 87], [4, 25, 89],
  [4, 40, 90.1], [4, 50, 91], [4, 75, 92], [4, 100, 94], [4, 125, 95]]) {
  let previous = 0;
  for (let load = 1; load <= 100; load++) {
    const r = curve(load, { kw: hp * 0.7457, poles, efficiency: eta });
    assert.ok(r.p > previous && r.pointEfficiency > 0 && r.pointEfficiency <= 100);
    if (load === 100) near(r.pointEfficiency, eta);
    previous = r.p;
    count++;
  }
}
console.log('Monotonic input checks', count);
console.log('Estimates: provenance, rated anchor, scope, measured no-load, IE limits, v8/v9, templates, sensitivity, cycles OK');
