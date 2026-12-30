'use strict';
// Source-based one-input scenarios, independent of the original ±10% trials.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const near = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const direct = { pointEfficiency: 80, efficiencySource: 'manufacturer' };
const fan = { shaftSource: 'fan', flowM3h: 32400, pressurePa: 800, drivenEfficiency: 80 };
const current = { shaftSource: 'current', runAmps: 8, ratedAmps: 16 };
const load = (point, id = 'a') => ({
  id, name: 'Motor', type: 'motor', start: 'direct', step: 1, kw: 18, qty: 2, efficiency: 90, pf: 0.7,
  motorPoint: { ratedPf: 0.8, ...point },
});
const project = (...loads) => ({ ...E.defaults(), stepCount: 1, loads });
const ranges = (point) => E.inputRanges(project(load(point)));
const trial = (r, key) => r.trials.find((t) => t.key === key);
function bounds(r, lo, nominal, hi) {
  near(r.low, lo);
  near(r.nominal, nominal);
  near(r.high, hi);
}

// Per fan 9 m³/s × 800 Pa = 7.2 kW. Two units at 80% × 80% draw 22.5 kW.
const estimated = { ...fan, ...direct, drivenEfficiencySource: 'estimated' };
const r = ranges(estimated);
assert.deepEqual(r.trials.map((t) => [t.key, t.pct]), [
  ['shaftLoad', 20], ['drivenEfficiency', 10], ['pointEfficiency', 1],
]);
bounds(r.trials[0], 18, 22.5, 27);
bounds(r.trials[1], 22.5 / 1.1, 22.5, 25);
bounds(r.trials[2], 22.5 / 1.01, 22.5, 22.5 / 0.99);
for (const t of r.trials) {
  near(t.width, t.high - t.low);
  near(t.inputLow, t.base * (1 - t.pct / 100));
  near(t.inputHigh, t.base * (1 + t.pct / 100));
}
bounds(r, 18, 22.5, 27);
assert.equal(r.dominant.key, 'shaftLoad');
assert.equal(r.thresholdPct, 15);
assert.equal(r.sensitive, true);
assert.equal(r.partial, false);
assert.equal(r.limited, false);
near(r.deviationPct, 20);
console.log('Fan one-at-a-time kW', r.trials.map((t) => [t.key, t.low, t.nominal, t.high]));

const pump = { shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000, drivenEfficiency: 80 };
const base = 2 * 9.80665 / 0.8 / 0.8;
const rated = ranges({ ...pump, ...direct, drivenEfficiencySource: 'manufacturer' });
bounds(rated, base * 0.9, base, base * 1.1);
assert.equal(trial(rated, 'shaftLoad').pct, 10);
assert.equal(trial(rated, 'drivenEfficiency').pct, 3);
bounds(trial(rated, 'drivenEfficiency'), base / 1.03, base, base / 0.97);
const measured = ranges({ ...pump, ...direct, drivenEfficiencySource: 'measured' });
assert.equal(trial(measured, 'shaftLoad').pct, 10);
const missing = ranges({ ...pump, ...direct });
assert.equal(trial(missing, 'shaftLoad').pct, 20);
assert.ok(missing.partial && missing.rows[0].missing.includes('drivenEfficiency'));

const torque = ranges({ ...direct, shaftSource: 'torque', torqueNm: 90, rpm: 1000 });
const p = 2 * 3 * Math.PI / 0.8;
bounds(torque, p * 0.98, p, p * 1.02);
const slip = ranges({ ...direct, shaftSource: 'slip', syncRpm: 1500, rpm: 1470, fullSlip: 4, slipDuty: 'fixedCage' });
bounds(slip, 19.125, 22.5, 25.875);
near(slip.deviationPct, 15);
assert.equal(slip.sensitive, false);
const reverse = ranges({ shaftSource: 'input', measuredKw: 9.95, efficiencySource: 'noLoad', noLoadKw: 0.6 });
const split = (x) => 2 * (18 * x + 0.6 + 1.4 * x * x);
bounds(trial(reverse, 'shaftLoad'), split(0.45), 19.9, split(0.55));
assert.equal(trial(reverse, 'shaftLoad').pct, 10);
assert.equal(trial(ranges({ ...current, ...direct }), 'shaftLoad').pct, 30);

// A 50 hp MotorMaster+ row has an analytical shape, independent of engine lookup.
const curve = { ...fan, flowM3h: 32400 * 37.285 / 18, drivenEfficiencySource: 'manufacturer',
  efficiencySource: 'curve', poles: 4 };
const shape = (x) => 1.088803 / (0.029753 + x) - 0.064058;
const input = (x) => 2 * 37.285 * shape(1) / (0.9 * shape(x));
const mm = E.inputRanges(project({ ...load(curve), kw: 37.285 }));
bounds(trial(mm, 'shaftLoad'), input(0.45), input(0.5), input(0.55));
bounds(trial(mm, 'drivenEfficiency'), input(0.5 / 1.03), input(0.5), input(0.5 / 0.97));
bounds(trial(mm, 'pointEfficiency'), input(0.5) / 1.03, input(0.5), input(0.5) / 0.97);
const ie = E.inputRanges(project({ ...load({ ...curve, ratedClass: 'IE3' }), kw: 37, efficiency: 93.9 }));
const ieTrial = trial(ie, 'pointEfficiency');
assert.equal(ieTrial.pct, 5);
assert.equal(ie.trials.filter((t) => t.key === 'pointEfficiency').length, 1);
bounds(ieTrial, ie.nominal / 1.05, ie.nominal, ie.nominal / 0.95);

// A physically truncated range can still exceed the review threshold on one side.
const ceiling = ranges({ ...current, ...direct, runAmps: 16, pointEfficiency: 100 });
bounds(ceiling, 25.2, 36, 36 / 0.99);
assert.ok(ceiling.sensitive && ceiling.limited);
near(trial(ceiling, 'shaftLoad').inputHigh, 100);
near(trial(ceiling, 'pointEfficiency').inputHigh, 100);
const highFan = trial(ranges({ ...estimated, flowM3h: 61560 }), 'drivenEfficiency');
// At 95% shaft load a fan efficiency below 76% would require more than the rated 18 kW per motor.
assert.ok(highFan.limited);
near(highFan.inputLow, 76);
bounds(highFan, 42.75 / 1.1, 42.75, 45);
// Synthetic high efficiency. Both ends are valid, but the path crosses a region above 100%.
const highCurve = { ...current, runAmps: 9.6, efficiencySource: 'curve', poles: 4 };
const clipped = trial(E.inputRanges(project({ ...load(highCurve), kw: 37.285, efficiency: 99.4 })), 'shaftLoad');
assert.ok(clipped.limited && clipped.inputHigh > 60 && clipped.inputHigh < 65);
near(99.4 * clipped.inputHigh / 100 * shape(clipped.inputHigh / 100) / shape(1), 100);
near(clipped.high, 2 * 37.285 * clipped.inputHigh / 100);
// A clipped fan efficiency must also be a usable input to the original process formula.
const edge = { ...load({ ...estimated, pointEfficiency: undefined, flowM3h: 14400, pressurePa: 1000,
  efficiencySource: 'curve', poles: 4 }), kw: 10, qty: 1, efficiency: 99.4 };
const band = trial(E.inputRanges(project(edge)), 'drivenEfficiency');
assert.ok(band.limited && band.inputLow > 72 && band.inputLow < 80);
const checked = E.calculate(project({ ...edge, motorPoint: { ...edge.motorPoint, drivenEfficiency: band.inputLow } }));
near(checked.runP, band.high);
const manualFile = E.exportProject(project(load({ shaftLoad: 50, pointEfficiency: 80 })));
assert.equal(manualFile.version, 1);
const uncovered = E.inputRanges(manualFile.project);
assert.deepEqual([uncovered.low, uncovered.high, uncovered.dominant], [null, null, null]);
assert.equal(uncovered.partial, true);
assert.deepEqual(E.exportProject(manualFile.project), manualFile);
const design = ranges({ ...direct, shaftSource: 'design', shaftLoad: 50 });
assert.ok(design.partial && design.rows[0].missing.includes('shaftLoad'));
assert.equal(design.trials.length, 1);
const idle = ranges({ shaftLoad: 0, efficiencySource: 'noLoad', noLoadKw: 0.6 });
near(idle.nominal, 1.2);
assert.equal(idle.trials.length, 0);
console.log('Slip at 15%, inverse forward check, 50 hp curve, IE limit, clipping and manual inputs OK');

// Same-name motors at distinct Kp, plus an unchanged general load.
const fixed = { id: 'c', name: 'Other', type: 'general', start: 'direct', step: 1, kw: 20,
  qty: 1, efficiency: 100, demand: 100, pf: 1 };
const net = E.network.empty();
net.nodes[0].kp = 80;
net.nodes.push({ ...net.nodes[0], id: 'p', name: 'Panel', parent: 'root', kind: 'panel', kp: 50, members: ['a'] });
net.active = 'both';
net.cases = [
  { id: 'both', name: 'Both', off: [], steps: [['a', 'b', 'c']] },
  { id: 'one', name: 'One', off: ['b'], steps: [['a', 'c']] },
  { id: 'other', name: 'Other', off: ['a', 'b'], steps: [['c']] },
];
const model = { ...project(load(estimated), load({ ...current, ...direct }, 'b'), fixed), network: net };
const result = E.calculate(model);
const before = structuredClone({ model, result });
const both = E.inputRanges(model, result);
// 0.8 × (0.5 × 22.5 + 22.5 + 20), changing only motor b by ±30%.
bounds(both, 37.6, 43, 48.4);
assert.equal(both.dominant.subjectId, 'b');
assert.equal(both.sensitive, false);
assert.equal(both.rows.length, 2);
const b = both.rows.find((z) => z.subjectId === 'b');
bounds(b, 15.75, 22.5, 29.25);
assert.equal(b.sensitive, true);
assert.deepEqual(E.inputRanges(model, { ...result, rows: [...result.rows].reverse() }), both);
assert.deepEqual({ model, result }, before);
assert.equal(E.exportProject(model).version, 1);
net.active = 'one';
assert.throws(() => E.inputRanges(model, result), E.ValidationError);
const one = E.inputRanges(model);
bounds(one, 23.2, 25, 26.8);
assert.ok(one.trials.every((t) => t.subjectId === 'a'));
net.active = 'other';
assert.equal(E.inputRanges(model), null);
console.log('Active mode range kW', both.low, both.nominal, both.high, 'dominant', both.dominant.subjectId);
