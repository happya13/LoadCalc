'use strict';
// Synthetic, independent checks of single-input envelopes. No calibration data.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const R = require('../dist/report-data.js');
const near = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const project = (...loads) => ({ ...E.defaults(), stepCount: 1, loads });
const load = (id, source, extra = {}) => ({
  id, name: 'Load', step: 1, type: 'general', start: 'direct', kw: 20, qty: 1, efficiency: 100, pf: 1,
  source, ...extra,
});
const demand = (source, extra) => load('d', source, { demand: 50, ...extra });
const area = (source) => ({ id: 'w', name: 'Area', step: 1, pf: 1, method: 'area', area: 500, density: 20, source });
const util = (id, source, extra) => load(id, source, { method: 'utilization', utilization: 50, maxFactor: 1.5, ...extra });
const one = (item) => E.projectRanges(project(item));
function trial(r, id, key) {
  const hits = r.trials.filter(t => t.subjectId === id && t.key === key);
  assert.equal(hits.length, 1, id + ' ' + key);
  return hits[0];
}
function bounds(r, low, nominal, high) {
  near(r.low, low);
  near(r.nominal, nominal);
  near(r.high, high);
  near(r.width, high - low);
}
for (const [tag, pct, large] of [
  ['[实测]', 5, 5], ['[manufacturer]', 5, 5], ['[规范]', 10, 15], ['[experience]', 20, 25],
]) {
  const d = one(demand(tag));
  assert.equal(trial(d, 'd', 'demand').pct, pct);
  bounds(d, 10 - pct / 10, 10, 10 + pct / 10);
  const u = one(util('a', tag));
  for (const key of ['utilization', 'maxFactor']) assert.equal(trial(u, 'a', key).pct, pct);
  bounds(u, 15 * (1 - pct / 100), 15, 15 * (1 + pct / 100));
  for (const [building, width] of [
    ['[办公]', pct], ['[residential]', pct], ['[商业]', large], ['[industrial]', large],
  ]) {
    const w = one(area(tag + building));
    assert.equal(trial(w, 'w', 'density').pct, width);
    bounds(w, 10 - width / 10, 10, 10 + width / 10);
    assert.equal(w.sensitive, width > 15);
  }
}
// A generic description (even a negative mention of "standard") is not a source tag.
for (const item of [
  demand(''), demand('教学假设，非规范值'), demand('[实测] [经验]'), area('[厂家]'), area('[工业]'),
]) {
  const gap = one(item);
  near(gap.nominal, 10);
  assert.ok(gap.partial && gap.rows[0].missing.includes(item.method === 'area' ? 'density' : 'demand'));
  assert.deepEqual([gap.low, gap.high, gap.width, gap.dominant, gap.trials.length], [null, null, null, null, 0]);
}
const ref = { key: 'demand', value: 50, name: 'Reference', source: '[measured] snapshot' };
assert.equal(one(demand('[经验]', { references: [ref] })).dominant.pct, 5);
assert.equal(one(demand('[经验]', { demand: 51, references: [ref] })).dominant.pct, 20);
assert.equal(one(demand('[经验]', { references: [{ ...ref, source: 'Unclassified' }] })).low, null);
assert.equal(one(demand('[经验] [Kd:厂家]')).dominant.pct, 5);
const densityRef = { key: 'density', value: 20, name: 'Office', source: '[standard]' };
assert.equal(one({ ...area('[商业]'), references: [densityRef] }).dominant.pct, 15);
assert.equal(one({ ...area('[商业]'), references: [{ ...densityRef, source: '[standard][office]' }] }).low, null);
const split = one(util('a', '[Ku:规范] [Kmax:经验]'));
assert.equal(trial(split, 'a', 'utilization').pct, 10);
assert.equal(trial(split, 'a', 'maxFactor').pct, 20);
const partial = one(util('a', '[Ku:规范]'));
assert.ok(partial.partial && partial.rows[0].missing.includes('maxFactor'));
bounds(partial, 13.5, 15, 16.5);
const clip = one(demand('[经验]', { demand: 95 }));
bounds(clip, 15.2, 19, 20);
assert.ok(clip.limited && clip.sensitive);
const kmax = trial(one(util('a', '[经验]', { maxFactor: 1.05 })), 'a', 'maxFactor');
assert.ok(kmax.limited);
bounds(kmax, 10, 10.5, 12.6);
console.log('Source tiers, building types, snapshots, missing inputs, coefficient limits and 15% threshold OK');

// UPS recharge is added once after Kd. Both Kp factors apply to the entire row.
const path = E.network.empty();
path.nodes[0].kp = 80;
path.nodes.push({ ...path.nodes[0], id: 'p', name: 'Panel', parent: 'root', kind: 'panel', kp: 50, members: ['d'] });
const ups = demand('[经验]', { type: 'ups', efficiency: 80, qty: 2, rechargeKw: 3 });
const supplied = E.projectRanges({ ...project(ups), network: path });
bounds(supplied.rows[0], 26, 31, 36);
bounds(supplied, 10.4, 12.4, 14.4);

// Independent scopes: the root Kmax applies to a and b, not the child panel's own c.
const net = E.network.empty();
Object.assign(net.nodes[0], { mode: 'manual', source: '[规范]', kp: 80, maxFactor: 1.5 });
net.nodes.push({ ...E.network.baseNode(), id: 'p', parent: 'root', kind: 'panel', name: 'Panel', members: ['c'] });
const group = {
  ...project(util('a', '[经验]', { maxFactor: 1.6 }), util('b', '[实测]', { maxFactor: 1.8 }), util('c', '[厂家]')),
  network: net,
};
const manual = E.projectRanges(group);
const shared = trial(manual, 'root', 'maxFactor');
assert.equal(shared.subjectType, 'node');
assert.equal(shared.pct, 10);
bounds(shared, 33.6, 36, 38.4);
assert.equal(manual.trials.filter(t => t.key === 'maxFactor').length, 2);
assert.equal(trial(manual, 'c', 'maxFactor').pct, 5);

// ne = 2, Ku = 50, Kmax = 1.5. At Ku = 45/55 the same table gives 1.6/1.4.
net.nodes[0].mode = 'table';
delete net.nodes[0].maxFactor;
net.parameters.matrix = {
  ne: [1, 3], ku: [40, 60], values: [[1.8, 1.4], [1.6, 1.2]], source: '[experience] test matrix',
};
const table = E.projectRanges(group);
assert.equal(trial(table, 'root', 'maxFactor').pct, 20);
bounds(trial(table, 'root', 'maxFactor'), 31.2, 36, 40.8);
const interp = trial(table, 'root', 'interpolation');
assert.equal(interp.pct, 5);
bounds(interp, 34.8, 36, 37.2);
const ku = trial(table, 'a', 'utilization');
bounds(ku, 0.8 * (18 * 1.6 + 15), 36, 0.8 * (22 * 1.4 + 15));
assert.ok(!ku.switched);
// Neither the source allowance nor the interpolation allowance is stacked.
bounds(table, 31.2, 36, 40.8);
console.log('Group Ku trial kW', ku.low, ku.nominal, ku.high, 'interpolation kW', interp.low, interp.high);
net.parameters.matrix.source = 'Table without an explicit tier';
const unclassified = E.projectRanges(group);
assert.ok(unclassified.partial && !unclassified.trials.some(t => t.subjectId === 'root'));

// On-grid nominal uses the matrix. The lower Ku trial falls outside and uses both row factors.
net.parameters.matrix = {
  ne: [2, 3], ku: [50, 60], values: [[1.5, 1.3], [1.4, 1.2]], source: '[standard]',
};
const grid = E.projectRanges(group);
assert.equal(grid.trials.some(t => t.key === 'interpolation'), false);
const crossing = trial(grid, 'a', 'utilization');
assert.equal(crossing.switched, true);
// Both endpoints give 30.8 kW before adding the child. Include nominal 30 kW in the envelope.
bounds(crossing, 36, 36, 0.8 * (30.8 + 15));
net.parameters.matrix.ku = [55, 60];
const fallback = E.projectRanges(group);
assert.ok(!fallback.trials.some(t => t.subjectId === 'root'));
assert.equal(trial(fallback, 'a', 'maxFactor').pct, 20);
assert.equal(trial(fallback, 'b', 'maxFactor').pct, 5);
assert.equal(trial(fallback, 'a', 'utilization').switched, true);
near(fallback.nominal, 0.8 * (34 + 15));

const motor = load('m', '[经验]', {
  type: 'motor', kw: 10, pf: 0.8,
  motorPoint: { ratedPf: 0.8, shaftSource: 'current', runAmps: 8, ratedAmps: 16,
    pointEfficiency: 80, efficiencySource: 'manufacturer' },
});
const modes = E.network.empty();
modes.cases = [
  { id: 'all', name: 'All', off: [], steps: [['d', 'w', 'm']] },
  { id: 'one', name: 'One', off: ['w', 'm'], steps: [['d']] },
];
modes.active = 'all';
const mixed = { ...project(demand('[厂家]'), area('[经验][工业]'), motor), network: modes };
const result = E.calculate(mixed);
const original = structuredClone({ mixed, result });
const combined = E.projectRanges(mixed, result);
bounds(combined, 23.75, 26.25, 28.75);
assert.equal(combined.dominant.key, 'density');
assert.deepEqual(combined.trials.map(t => t.key), ['density', 'shaftLoad', 'demand', 'pointEfficiency']);
assert.equal(combined.sensitive, false);
assert.ok(combined.rows.find(row => row.subjectId === 'm').sensitive);
assert.deepEqual(E.projectRanges(mixed, { ...result, rows: [...result.rows].reverse() }), combined);
assert.deepEqual(R.build(mixed, result).inputRanges, combined);
assert.deepEqual({ mixed, result }, original);
assert.equal(E.inputRanges(mixed).dominant.key, 'shaftLoad');
modes.active = 'one';
assert.throws(() => E.projectRanges(mixed, result), E.ValidationError);
const only = E.projectRanges(mixed);
bounds(only, 9.5, 10, 10.5);
assert.equal(only.trials.length, 1);
assert.deepEqual(R.build(mixed).inputRanges, only);
assert.equal(E.inputRanges(mixed), null);
console.log('Mixed project kW', combined.low, combined.nominal, combined.high, 'priority', combined.trials.map(t => t.key));
