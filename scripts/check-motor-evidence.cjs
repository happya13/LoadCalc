'use strict';
// Additional evidence checks, independent of the original suites and fixtures.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
require('../dist/motor-labels.js');
const L = (en) => en;
const labels = globalThis.LoadCalcMotorLabels({ L, fmt: String });
const drive = { kw: 18, qty: 2, efficiency: 90, pointEfficiency: 80, efficiencySource: 'manufacturer' };
const fan = { shaftSource: 'fan', flowM3h: 32400, pressurePa: 800, drivenEfficiency: 80 };
const pump = { shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000, drivenEfficiency: 80 };
const slip = { shaftSource: 'slip', syncRpm: 1500, rpm: 1470, fullSlip: 4, slipDuty: 'fixedCage' };
const current = { shaftSource: 'current', runAmps: 8, ratedAmps: 16 };
const load = (mp) => ({ id: 'x', name: 'B', type: 'motor', kw: 18, qty: 2, efficiency: 90, pf: 0.75,
  start: 'direct', step: 1, motorPoint: { ...mp, pointEfficiency: 80, ratedPf: 0.8, efficiencySource: 'manufacturer' } });
const project = (mp) => ({ ...E.defaults(), loads: [load(mp)], stepCount: 1 });
const reject = (f) => assert.throws(f, E.ValidationError);
for (const p of [pump, fan]) {
  const original = E.motorInput({ ...drive, ...p });
  assert.equal(original.drivenEfficiencySource, 'unknown');
  assert.equal(E.exportProject(project(p)).version, 10);
  assert.equal(E.exportProject(project(p)).project.loads[0].motorPoint.drivenEfficiencySource, undefined);
  for (const drivenEfficiencySource of ['manufacturer', 'measured', 'estimated']) {
    const data = { ...p, drivenEfficiencySource };
    const file = E.exportProject(project(data));
    assert.equal(file.version, 11);
    const copy = E.readProject(JSON.parse(JSON.stringify(file))).project;
    const x = E.calculate(copy).rows[0].operatingPoint;
    assert.equal(x.shaftKw, original.shaftKw);
    assert.equal(x.p, original.p);
    assert.equal(x.drivenEfficiencySource, drivenEfficiencySource);
    assert.equal(x.efficiencySource, 'manufacturer');
    assert.equal(x.confidence, 'high');
    assert.equal(x.shaftConfidence, drivenEfficiencySource === 'estimated' ? 'medium' : 'mediumHigh');
    assert.match(labels.summary(x), /Pump efficiency|Fan efficiency/);
    assert.ok(E.sensitivity(copy).every((t) => Number.isFinite(t.impact)));
    const lib = E.exportTemplates([{ id: 't', name: 'B', load: load(data) }]);
    assert.equal(lib.version, 6);
    assert.deepEqual(E.readTemplates(lib)[0].load.motorPoint, copy.loads[0].motorPoint);
    reject(() => E.readTemplates({ ...lib, version: 5 }));
    reject(() => E.readProject({ ...file, version: 10, project: { ...copy, version: 10 } }));
    console.log(labels.summary(x));
  }
}
for (const drivenEfficiencySource of ['unknown', 'curve', 'invalid', null, ['manufacturer']])
  reject(() => E.cleanLoad(load({ ...pump, drivenEfficiencySource })));
for (const p of [slip, current, { shaftLoad: 45 }])
  reject(() => E.motorInput({ ...drive, ...p, drivenEfficiencySource: 'measured' }));
for (const p of [slip, current]) {
  for (const percent of [25, 49, 50, 51, 90]) {
    const values = p === slip ? { rpm: 1500 - 0.6 * percent } : { runAmps: 16 * percent / 100 };
    const x = E.motorInput({ ...drive, ...p, ...values });
    assert.equal(x.warnings.includes('reviewBelowHalf'), percent < 50);
    if (p === current) assert.ok(x.warnings.includes('currentEstimate'));
    if (p === slip) assert.match(labels.summary(x), /50%/);
    console.log(p.shaftSource, percent, x.warnings.join(','));
  }
}
for (let k = 10; k <= 500; k++) {
  const fullSlip = k / 100;
  const half = 1500 - 1500 * fullSlip / 200;
  for (const offset of [-0.00001, 0, 0.00001]) {
    const x = E.motorInput({ ...drive, ...slip, fullSlip, rpm: half + offset });
    assert.equal(x.warnings.includes('reviewBelowHalf'), offset > 0);
  }
}
console.log('491 full-load slips at half load and on both sides of the review line OK');
for (const config of [{}, { efficiencySource: 'noLoad', noLoadKw: 0.6 }]) {
  const a = { kw: 18, qty: 1, efficiency: 90, poles: 4, ...config };
  const x = E.motorInput({ ...a, shaftSource: 'input', measuredKw: 9.95 });
  assert.ok(x.warnings.includes('inverseEstimate'));
  assert.ok(Math.abs(x.p - 9.95) < 1e-8);
  console.log(x.method, '9.95 kW -> %', x.shaftLoad);
}
console.log('Driven equipment provenance, v10/v11, templates, slip and current warnings, inverse checks OK');
