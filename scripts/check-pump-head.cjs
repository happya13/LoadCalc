'use strict';
// Independent hydraulic balances. No changes to the teaching fixtures or the main suites.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const reject = (fn, code) => assert.throws(fn, e => e instanceof E.ValidationError && (!code || e.code === code));
const g = 9.80665;
const readings = { inType: 'gauge', inKpa: -20, outType: 'gauge', outKpa: 180,
  basis: 'other', sectionRiseM: 1, inOffsetM: -0.3, outOffsetM: 0.5, lossM: 0.4,
  densitySource: 'water', flowSource: 'measured', inVelocityMs: 1, outVelocityMs: 3,
  inClassPct: 1, inSpanKpa: 100, outClassPct: 1.5, outSpanKpa: 400 };
const point = { shaftSource: 'pump', pumpPressure: readings, flowM3h: 90, fluidDensity: 1000,
  drivenEfficiency: 75, drivenEfficiencySource: 'manufacturer', pointEfficiency: 90,
  efficiencySource: 'manufacturer', ratedPf: 0.8 };
const head = (patch, other) => E.pumpHead({ ...point, pumpPressure: { ...readings, ...patch }, ...other });
const run = (patch, other) => E.motorInput({ kw: 15, qty: 2, ...point, pumpPressure: { ...readings, ...patch }, ...other });
const h = head(), expected = 204 / g + 2.2;
near(h.headM, expected);
near(h.staticM, 1.8);
near(h.velocityM, 4 / g);
near(h.gaugeErrorM, 7 / g);
assert.deepEqual(h.missing, []);
assert.equal(h.partial, false);
near(run().p, 2 * expected * g / 40 / 0.75 / 0.9);
near(head({ inType: 'vacuum', inKpa: 20 }).headM, expected);
near(head({ inType: 'absolute', inKpa: 71.39, atmosphereKpa: 91.39 }).headM, expected);
near(head({ outType: 'absolute', outKpa: 271.39, atmosphereKpa: 91.39 }).headM, expected);
near(head({ inType: 'absolute', outType: 'absolute', inKpa: 71.39, outKpa: 271.39 }).headM, expected);
near(head({ inVelocityMs: 3, outVelocityMs: 1 }).headM, 196 / g + 2.2);
near(head({ densitySource: 'other' }, { fluidDensity: 800 }).headM, 254 / g + 2.2);
assert.ok(head({ densitySource: 'other' }).warnings.includes('waterDensity'));
assert.ok(head({ inKpa: 10 }).warnings.includes('positiveInlet'));
assert.ok(head({ inKpa: -5 }).warnings.includes('checkRange'));
assert.ok(head({ designHeadM: 15 }).warnings.includes('designMismatch'));
assert.ok(!head({ designHeadM: expected / 1.15 }).warnings.includes('designMismatch'));
const noV = { inVelocityMs: undefined, outVelocityMs: undefined };
const pipes = { ...noV, inDiameterMm: 150, outDiameterMm: 125 };
const dv = q => (8 / g) * (q / 3600 / Math.PI) ** 2 * (0.125 ** -4 - 0.15 ** -4);
near(head(pipes).velocityM, dv(90));
assert.equal(head(pipes, { flowM3h: undefined }).velocityM, null);
near(head({ ...pipes, inDiameterMm: 125 }, { flowM3h: undefined }).velocityM, 0);
assert.equal(head(noV).velocityM, null);
for (const key of ['sectionRiseM', 'inOffsetM', 'outOffsetM', 'lossM', 'velocityM', 'fluidDensity']) {
  const patch = key === 'velocityM' ? noV : key === 'fluidDensity' ? { densitySource: 'assumedWater' } : { [key]: undefined };
  assert.ok(head(patch).missing.includes(key));
  reject(() => run(patch), 'pumpPartial');
  assert.equal(run({ ...patch, acceptPartial: true }).shaftConfidence, 'low');
}
reject(() => run({}, { headM: 20 }), 'pumpMixed');
reject(() => run({}, { flowM3h: undefined }));
reject(() => run({}, { shaftSource: 'fan' }));
reject(() => head({ inType: 'absolute', inKpa: 70 }), 'pumpAtmosphere');
for (const patch of [{ inKpa: NaN }, { outKpa: '1' }, { inType: 'vacuum' }, { inType: 'abs' },
  { inType: 'absolute', inKpa: 0, atmosphereKpa: 91 }, { atmosphereKpa: 19 }, { inOffsetM: null },
  { sectionRiseM: Infinity }, { lossM: -1 }, { basis: 'flange' }, { inVelocityMs: -1 },
  { inDiameterMm: 200, outDiameterMm: 200 }, { inVelocityMs: undefined }, { ...pipes, outDiameterMm: 0 },
  { inSpanKpa: undefined }, { outClassPct: 0 }, { acceptPartial: 1 }, { calculatedHead: 9 }])
  reject(() => head(patch));
reject(() => run({ outKpa: -60 }));
console.log('Head balance, signed pressure, bases, actual density, missing evidence and instrument checks OK', h.headM, run().p);

const project = (patch, other, kw = 15) => ({ ...E.defaults(), stepCount: 1, loads: [{
  id: 'm', name: 'Pump', type: 'motor', start: 'direct', pf: 0.8, step: 1, kw, qty: 2, efficiency: 92,
  motorPoint: { ...point, pumpPressure: { ...readings, ...patch }, ...other },
}] });
const p = project(pipes), copy = JSON.stringify(p);
const file = E.exportProject(p), imported = E.readProject(JSON.parse(JSON.stringify(file))).project;
assert.equal(file.version, 12);
assert.equal(imported.loads[0].motorPoint.headM, undefined);
const lib = E.exportTemplates([{ id: 't', name: 'Pump', load: p.loads[0] }]);
assert.equal(lib.version, 7);
assert.deepEqual(E.readTemplates(lib)[0].load.motorPoint, imported.loads[0].motorPoint);
reject(() => E.readTemplates({ ...lib, version: 6 }), 'version');
reject(() => E.readProject({ ...file, version: 11, project: { ...imported, version: 11 } }), 'version');
const manual = project({}, { headM: head(pipes).headM, pumpPressure: undefined });
assert.equal(E.exportProject(manual).version, 11);
const result = E.calculate(imported);
near(result.runP, E.calculate(manual).runP);
near(result.peakS, E.calculate(manual).peakS);
const bands = E.projectRanges(imported, result);
assert.deepEqual(bands, E.inputRanges(imported, result));
assert.equal(bands.partial, false);
const trial = (bands, key) => bands.trials.find(t => t.key === key);
assert.equal(trial(bands, 'shaftLoad'), undefined);
for (const [key, delta] of [['inGauge', 1], ['outGauge', 6]]) {
  const t = trial(bands, key);
  assert.equal(t.absoluteKpa, delta);
  near(t.high - t.low, 2 * 2 * delta / 40 / 0.75 / 0.9);
}
const q = trial(bands, 'flowM3h');
assert.equal(q.pct, 10);
for (const [flow, value] of [[81, q.low], [99, q.high]])
  near(value, 2 * flow / 3600 * (200 + g * (2.2 + dv(flow))) / 0.75 / 0.9);
const fixed = trial(E.projectRanges(project({ flowSource: 'estimated' })), 'flowM3h');
assert.equal(fixed.pct, 20);
near(fixed.high, 1.2 * fixed.nominal);
assert.equal(trial(E.projectRanges(project({ inKpa: 0 })), 'inGauge').base, 0);
const vacuum = trial(E.projectRanges(project({ inType: 'vacuum', inKpa: 0.1 })), 'inGauge');
assert.ok(vacuum.limited);
near(vacuum.inputLow, 0);
const partial = project({ ...noV, inSpanKpa: undefined, inClassPct: undefined, sectionRiseM: undefined,
  densitySource: 'assumedWater', flowSource: 'unknown', acceptPartial: true });
const r = E.projectRanges(partial);
assert.ok(E.audit(partial).issues.some(issue => issue.key === 'pumpReadings'));
const defaults = project({ ...noV, flowSource: undefined, densitySource: undefined, acceptPartial: true },
  { fluidDensity: undefined });
const saved = E.exportProject(defaults);
assert.equal(saved.project.loads[0].motorPoint.pumpPressure.densitySource, 'assumedWater');
assert.equal(saved.project.loads[0].motorPoint.pumpPressure.flowSource, 'unknown');
assert.equal(saved.project.loads[0].motorPoint.fluidDensity, 1000);
assert.equal(JSON.stringify(E.exportProject(E.readProject(saved).project)), JSON.stringify(saved));
assert.ok(r.partial);
assert.deepEqual(r.rows[0].missing.sort(), ['fluidDensity', 'flowSource', 'inGauge', 'sectionRiseM', 'velocityM'].sort());
assert.equal(trial(r, 'inGauge'), undefined);
for (const x of [p, partial]) assert.ok(E.sensitivity(x).every(t => Number.isFinite(t.impact)));
// Larger outlet bore. Q H(Q) reaches an interior maximum at Q = 96.
const reverse = { ...pipes, inDiameterMm: 125, outDiameterMm: 150, inKpa: 0, outKpa: 3 * g * dv(96),
  sectionRiseM: 0, inOffsetM: 0, outOffsetM: 0, lossM: 0, flowSource: 'estimated' };
const max = run(reverse, { flowM3h: 96 });
const flow = trial(E.projectRanges(project(reverse)), 'flowM3h');
near(flow.high, max.p);
assert.ok(flow.high > run(reverse, { flowM3h: 108 }).p && flow.high > flow.nominal);
const clipped = trial(E.projectRanges(project(reverse, {}, max.shaftKw / 2 * 0.998)), 'flowM3h');
assert.ok(clipped.limited && clipped.inputHigh < 96);
near(clipped.high, max.p * 0.998);
file.project.loads[0].motorPoint.pumpPressure.inKpa = 1;
assert.equal(JSON.stringify(p), copy);
console.log('v12/v7, manual v11, unchanged startup, absolute gauge bands, flow trials, interior maximum and clipping OK',
  bands.nominal, bands.low, bands.high, clipped.inputHigh);
