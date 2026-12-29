'use strict';
// Synthetic integration checks followed by four US DOE handbook calculation examples.
const A = require('node:assert/strict');
const E = require('../dist/engine.js');
const T = require('../dist/time-series.js');
const near = (x, y) => A.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const motor = {
  id: 'motor-1', name: 'Motor', type: 'motor', kw: 18, qty: 2, efficiency: 90, pf: 0.6,
  step: 1, start: 'direct', motorPoint: { shaftLoad: 50, pointEfficiency: 80, ratedPf: 0.8 },
};
const p = { ...E.defaults(), loads: [motor], voltage: 400, stepCount: 1 };
const saved = JSON.stringify(p);
const row = E.loadPower(motor);
near(row.inputKw, 40);
near(row.shaftKw, 18);
near(row.p, 22.5);
near(row.lossKw, 4.5);
near(row.q, 30);
near(row.s, 37.5);
near(row.startS, 300);

const full = E.loadPower({ ...motor, motorPoint: { ...motor.motorPoint, shaftLoad: 100, pointEfficiency: 90 } });
near(full.p, 40);
near(full.startS, 300);
const changed = E.loadPower({ ...motor, pf: 0.75, thdi: 20, pfBasis: 'true' });
near(changed.p, 22.5);
near(changed.s, 30);
near(changed.startS, 300);
near(E.loadPower({ ...motor, start: 'current', startAmps: 100, startPf: 0.35 }, p).startS, (Math.sqrt(3) * 400 * 200) / 1000);
const legacy = { ...motor, demand: 50 };
delete legacy.motorPoint;
near(E.loadPower(legacy).p, 20);
near(E.loadPower({ ...motor, demand: 100 }).p, 22.5);
near(E.loadPower({ ...motor, type: 'custom', customType: 'Machine', behavior: 'motor' }).p, 22.5);

const invalid = (patch) => A.throws(() => E.loadPower({ ...motor, ...patch }), E.ValidationError);
for (const x of [null, false, {}, [], { ...motor.motorPoint, accidental: 1 }]) invalid({ motorPoint: x });
for (const key of ['shaftLoad', 'pointEfficiency', 'ratedPf']) {
  for (const x of [undefined, null, '10', NaN, Infinity, 0, -1, key === 'ratedPf' ? 1.01 : 101])
    invalid({ motorPoint: { ...motor.motorPoint, [key]: x } });
}
invalid({ demand: 50 });
invalid({ type: 'general' });
invalid({ method: 'utilization', utilization: 50, maxFactor: 1 });
invalid({ method: 'area', area: 10, density: 2 });

const result = E.calculate(p);
near(E.methods.demand.calculate(motor, row.inputKw).p, 22.5);
const report = require('../dist/report-data.js').build(p, result);
A.deepEqual(report.assumptions.methods, ['motorPoint']);
near(result.connectedKw, 40);
near(result.runP, 22.5);
near(E.runningKw(p), 22.5);

const net = E.network.empty();
net.nodes[0].kp = 80;
net.nodes[0].kq = 70;
const grouped = E.calculate({ ...p, network: net });
near(grouped.rows[0].localP, 22.5);
near(grouped.runP, 18);
near(grouped.runQ, 21);
near(grouped.rows[0].startS, 300);

const file = E.exportProject(p);
A.equal(file.version, 8);
A.notEqual(file.project.loads[0].motorPoint, motor.motorPoint);
const read = E.readProject(JSON.parse(JSON.stringify(file))).project;
A.deepEqual(read.loads[0].motorPoint, motor.motorPoint);
A.equal(E.removeLoad(read, motor.id).version, 3);
A.throws(() => E.readProject({ ...file, version: 7, project: { ...file.project, version: 7 } }), { code: 'version' });
A.throws(() => E.readProject({ ...file.project, version: 7 }), { code: 'version' });
A.deepEqual(E.readProject(file.project).project, read);
const templates = E.exportTemplates([{ id: 't', name: 'Test', load: motor }]);
A.equal(templates.version, 3);
A.deepEqual(E.readTemplates(templates)[0].load.motorPoint, motor.motorPoint);
A.throws(() => E.readTemplates({ ...templates, version: 1 }), { code: 'version' });

const next = structuredClone(p);
next.loads[0].motorPoint.pointEfficiency = 85;
A.throws(() => E.matchRows(next, result), E.ValidationError);
const keys = E.sensitivity(p).map((t) => t.key);
for (const key of ['shaftLoad', 'pointEfficiency', 'ratedPf']) A.ok(keys.includes(key), key);
A.ok(!keys.includes('demand'));

const cfg = { duration: 3600, interval: 900, profiles: [] };
near(T.simulate(p, cfg).energyKwh, 22.5);
cfg.profiles.push({ id: motor.id, offset: 0, states: [{ name: 'Measured row', kw: 8, pf: 0.8, seconds: 100 }] });
const timed = E.readProject(E.exportProject({ ...p, timeSeries: cfg })).project;
A.equal(timed.version, 8);
near(T.simulate(timed, timed.timeSeries).energyKwh, 8);
A.equal(JSON.stringify(p), saved);

// Measured starting current supplies its own kVA base, even if rated PF is unavailable.
const measured = {
  ...motor, start: 'current', startAmps: 100, startPf: 0.35,
  motorPoint: { shaftLoad: 50, pointEfficiency: 80 },
};
const measuredProject = E.readProject(E.exportProject({ ...p, loads: [measured] })).project;
near(E.calculate(measuredProject).rows[0].startS, (Math.sqrt(3) * 400 * 200) / 1000);
A.ok(!E.sensitivity(measuredProject).some((t) => t.key === 'ratedPf'));
A.throws(() => E.loadPower({ ...measured, motorPoint: { ...measured.motorPoint, ratedPf: 0 } }, p), E.ValidationError);

const modes = E.network.empty();
modes.nodes[0].kp = 80;
modes.cases = [
  { id: 'on', name: 'Running', off: [], steps: [[motor.id]] },
  { id: 'off', name: 'Stopped', off: [motor.id], steps: [] },
];
modes.active = 'on';
const linked = E.readProject(E.exportProject({ ...timed, network: modes })).project;
near(E.calculate(linked).runP, 18);
near(T.simulate(linked, cfg).energyKwh, 8);
linked.network.active = 'off';
near(E.calculate(linked).runP, 0);
near(T.simulate(linked, cfg).energyKwh, 0);
A.equal(E.removeLoad(linked, motor.id).version, 7);

// US DOE, Determining Electric Motor Load and Efficiency, Attachment C, p. 14.
// The 40 hp ODP, 1,800 rpm row gives typical efficiencies, without operating PF.
const points = [
  [25, 86.3, 8.640787949015064],
  [50, 89, 16.757303370786516],
  [75, 90, 24.85666666666667],
  [100, 90.1, 33.1054384017758],
];
for (const [shaftLoad, pointEfficiency, expected] of points) {
  const at = E.motorInput({ kw: 29.828, qty: 1, shaftLoad, pointEfficiency });
  near(at.p, expected);
  near(at.shaftKw + at.lossKw, at.p);
  console.log('DOE 40 hp ODP: load %, efficiency %, electrical kW', shaftLoad, pointEfficiency, at.p);
}
for (const patch of [{ qty: 0 }, { kw: -1 }, { shaftLoad: 0 }, { pointEfficiency: undefined }]) {
  A.throws(() => E.motorInput({ kw: 18, qty: 2, shaftLoad: 50, pointEfficiency: 80, ...patch }), E.ValidationError);
}

console.log('Motor kW: rated input / shaft / running input / losses', row.inputKw, row.shaftKw, row.p, row.lossKw);
console.log('Running kvar / kVA / starting kVA', row.q, row.s, row.startS);
console.log('Independent motor checks: input guards, PF, THDi, start, groups, v8, templates, trials, cycles OK');
