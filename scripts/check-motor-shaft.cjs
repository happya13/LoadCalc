'use strict';
// Developer probes separate from the original test suites and teaching fixtures.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const T = require('../dist/time-series.js');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' vs ' + b);
const reject = (fn) => assert.throws(fn, E.ValidationError);
const base = { kw: 18, qty: 2, efficiency: 90, poles: 4 };
const direct = { efficiencySource: 'manufacturer', pointEfficiency: 80 };
const pump = { shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000, drivenEfficiency: 80 };
const fan = { shaftSource: 'fan', flowM3h: 32400, pressurePa: 800, drivenEfficiency: 80 };
const slip = { shaftSource: 'slip', syncRpm: 1500, rpm: 1470, fullSlip: 4, slipDuty: 'fixedCage' };
const torque = { shaftSource: 'torque', torqueNm: 90, rpm: 1000 };
const current = { shaftSource: 'current', runAmps: 8, ratedAmps: 16 };
const design = { shaftSource: 'design', shaftLoad: 50 };
const reverse = { shaftSource: 'input', measuredKw: 9.95, efficiencySource: 'noLoad', noLoadKw: 0.6 };
const manual = { shaftLoad: 50 };
const run = (point, patch) => E.motorInput({ ...base, ...direct, ...point, ...patch });
const motor = (point) => ({ id: 'a', name: 'Motor', type: 'motor', start: 'direct', pf: 0.7, step: 1,
  kw: 18, qty: 2, efficiency: 90, motorPoint: { ratedPf: 0.8, ...point } });
const project = (point) => ({ ...E.defaults(), loads: [motor(point)], stepCount: 1 });
const cases = [
  [pump, 'mediumHigh', 9.80665 / 0.8], [fan, 'mediumHigh', 9], [slip, 'medium', 9],
  [torque, 'high', 3 * Math.PI], [current, 'low', 9], [design, 'low', 9], [manual, 'unknown', 9],
];
for (const [point, confidence, shaft] of cases) {
  const result = run(point);
  near(result.shaftLoad, 100 * shaft / 18);
  near(result.shaftKw, 2 * shaft);
  near(result.p, 2 * shaft / 0.8);
  near(result.p, result.shaftKw + result.lossKw);
  assert.equal(result.shaftSource, point.shaftSource ?? 'unknown');
  assert.equal(result.shaftConfidence, confidence);
  assert.equal(result.confidence, 'high');
  assert.equal(result.efficiencySource, 'manufacturer');
  console.log(result.shaftSource, result.shaftLoad, result.shaftKw, result.p, result.shaftConfidence);
}
for (const point of [reverse, ...cases.map(([p]) => ({ ...p, ...direct }))]) {
  const model = project(point);
  const before = JSON.stringify(model);
  const file = E.exportProject(model);
  const stored = file.project.loads[0].motorPoint;
  assert.equal(file.version, point.shaftSource ? 10 : 9);
  assert.deepEqual(E.readProject(JSON.parse(JSON.stringify(file))).project, file.project);
  const lib = E.exportTemplates([{ id: 't', name: 'Template', load: motor(point) }]);
  assert.equal(lib.version, point.shaftSource ? 5 : 4);
  assert.deepEqual(E.readTemplates(lib)[0].load.motorPoint, stored);
  const result = E.calculate(file.project);
  const x = result.rows[0].operatingPoint;
  if (point.shaftSource) {
    assert.equal(stored.shaftConfidence, x.shaftConfidence);
    assert.equal(stored.shaftLoad, point.shaftLoad);
    reject(() => E.readProject({ ...file, version: 9, project: { ...file.project, version: 9 } }));
    reject(() => E.readTemplates({ ...lib, version: 4 }));
    reject(() => E.cleanLoad(motor({ ...stored, shaftConfidence: 'forged' })));
  }
  near(E.previewCalculate(file.project).runP, x.p);
  near(result.rows[0].startS, 300);
  assert.ok(E.sensitivity(file.project).every((t) => Number.isFinite(t.impact)));
  near(T.simulate(model, { duration: 3600, interval: 900, profiles: [] }).energyKwh, x.p);
  assert.equal(JSON.stringify(model), before);
}
const oldPoint = { pointEfficiency: 80, shaftLoad: 50 };
assert.equal(E.exportProject(project(oldPoint)).version, 8);
assert.equal(E.exportProject(project({ ...pump, pointEfficiency: 80 })).version, 10);
assert.equal(E.calculate(project({ ...pump, pointEfficiency: 80 })).rows[0].operatingPoint.confidence, 'unknown');
assert.equal(E.motorOperatingPoint(motor(reverse)).shaftConfidence, 'mediumLow');
near(E.motorOperatingPoint(motor(reverse)).shaftLoad, 50);
near(E.motorOperatingPoint(motor(reverse)).p, 19.9);
for (const curve of [{ efficiencySource: 'curve' }, { efficiencySource: 'noLoad', noLoadKw: 0.6 }]) {
  for (const shaftLoad of [0.01, 25, 50, 95, 100]) {
    const forward = E.motorInput({ ...base, ...curve, shaftLoad });
    const recovered = E.motorInput({ ...base, ...curve, shaftSource: 'input', measuredKw: forward.p / 2 });
    near(recovered.shaftLoad, shaftLoad);
    near(recovered.p, forward.p);
  }
}
const storedFan = E.cleanLoad(motor({ ...direct, ...fan }));
near(E.loadPower({ ...storedFan, kw: 36 }).operatingPoint.shaftLoad, 25);
near(E.loadPower({ ...storedFan, motorPoint: { ...storedFan.motorPoint, flowM3h: 16200 } }).p, 11.25);
assert.ok(E.sensitivity(project({ ...fan, ...direct })).some((t) => t.key === 'flowM3h'));
const trial = E.sensitivity(project({ ...slip, ...direct })).find((t) => t.key === 'runningSlip');
near(trial.base, 2);
near(Math.abs(trial.value - trial.base), 0.2);
near(Math.abs(trial.changes[0]), 2.25);
for (const [point, bad] of [
  [pump, { flowM3h: 0 }], [pump, { headM: -1 }], [pump, { fluidDensity: undefined }],
  [pump, { drivenEfficiency: 101 }], [fan, { pressurePa: 0 }], [fan, { headM: 10 }],
  [fan, { shaftLoad: 50 }], [torque, { torqueNm: 180 }], [torque, { rpm: NaN }],
  [slip, { start: 'vfd' }], [slip, { fullSlip: 0 }], [slip, { fullSlip: undefined }],
  [slip, { rpm: 1500 }], [slip, { rpm: 1439 }], [slip, { rpm: 1501 }],
  [slip, { slipDuty: 'synchronous' }], [slip, { slipDuty: undefined }], [slip, { frequency: 60 }],
  [current, { ratedAmps: 0 }], [current, { runAmps: 17 }], [design, { shaftLoad: 110 }],
  [manual, { torqueNm: 100 }], [manual, { shaftSource: 'invalid' }],
  [manual, { shaftSource: 'input', shaftLoad: undefined, measuredKw: 12 }],
]) reject(() => run(point, bad));
for (const measuredKw of [0.1, 20.01]) reject(() => E.motorOperatingPoint(motor({ ...reverse, measuredKw })));
reject(() => E.calculate({ ...project({ ...slip, ...direct }), frequency: 60 }));
const sixty = project({ ...slip, syncRpm: 1800, rpm: 1764, ...direct });
near(E.calculate({ ...sixty, frequency: 60 }).runP, 22.5);
reject(() => E.calculate(sixty));
const atRating = { ...slip, syncRpm: 3000, rpm: 2934, fullSlip: (3000 - 2934) / 3000 * 100 };
assert.equal(run(atRating, { poles: 2, frequency: 50 }).shaftLoad, 100);
assert.equal(run(slip, { rpm: 1484.85, fullSlip: 1.01 }).shaftLoad, 100);
assert.equal(run(current, { runAmps: 0.69, ratedAmps: 0.69 }).shaftLoad, 100);
reject(() => run(atRating, { poles: 2, frequency: 50, rpm: 2933.99999 }));
for (const [kw, shaftLoad] of [[2.2, 100], [40, 0.01]]) {
  const row = { kw, qty: 1, efficiency: 87.3, efficiencySource: 'noLoad', noLoadKw: 0.034 };
  const measuredKw = E.motorInput({ ...row, shaftLoad }).p;
  assert.equal(E.motorInput({ ...row, shaftSource: 'input', measuredKw }).shaftLoad, shaftLoad);
}
console.log('Shaft evidence, separate efficiency, inverse check, bounds, v8–v10, templates, start, cycles and sensitivity OK');
