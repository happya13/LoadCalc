'use strict';
// Equal-interval, paired hydraulic or air-power observations only.
const assert = require('node:assert/strict');
const E = require('../dist/engine.js');
const choose = E.representativeDuty;
const near = (x, y) => assert.ok(Number.isFinite(x) && Math.abs(x - y) < 1e-8, x + ' vs ' + y);
const pump = choose('pump', '10,30\r\n30,15\r\n40,10\r\n');
assert.deepEqual([pump.count, pump.line, pump.flowM3h, pump.headM], [3, 3, 40, 10]);
near(pump.meanProduct, 1150 / 3);
near(pump.deviationPct, 100 * (400 - 1150 / 3) / (1150 / 3));
assert.equal(pump.minProduct, 300);
assert.equal(pump.maxProduct, 450);
assert.equal(pump.pressurePa, undefined);
// The product of means would be 26.666... * 18.333..., outside the measured range.
assert.ok((80 / 3) * (55 / 3) > pump.maxProduct);
const fan = choose('fan', ' 7200\t700\n9000\t600\n1.2e4\t500');
assert.deepEqual([fan.line, fan.flowM3h, fan.pressurePa, fan.headM], [2, 9000, 600, undefined]);
near(fan.meanProduct, 5480000);
near(fan.deviationPct, -100 * 80000 / 5480000);
const x = E.motorInput({ shaftSource: 'fan', flowM3h: fan.flowM3h, pressurePa: fan.pressurePa,
  kw: 10, qty: 2, pointEfficiency: 90, drivenEfficiency: 75 });
near(x.shaftKw, 4);
near(x.p, 4 / 0.9);
assert.equal(choose('pump', '10,10\n20,10').line, 1);
assert.equal(choose('pump', '1,0.1\n1,0.2').line, 1);
assert.equal(choose('fan', '2,3\n1,6\n1,6').line, 1);
assert.equal(choose('fan', '1,2\n1,2\n1,6').count, 3);
assert.equal(choose('pump', '1,2\n'.repeat(10000)).count, 10000);
function reject(text, code, line, kind = 'pump', field) {
  assert.throws(() => choose(kind, text), e => e instanceof E.ValidationError &&
    e.code === code && e.line === line && (!field || e.field === field));
}
for (const s of [null, 3, '', '12,20', '1,2\n'.repeat(10001), '1,2\n' + ' '.repeat(1048576)])
  reject(s, 'dutyCount');
for (const row of ['', ' ', '10', '10,5,10', '10\t2\t', '1e,2', '0x10,2', '1,NaN', '1,1e400',
  '1,Infinity', '-1,2', '1,0', '1,-20', '1,', ',1', '0.0000001,2', '1,1000001', '1000000001,1'])
  reject('10,2\n' + row + '\n20,3', 'dutyRow', 2);
reject('Q,H\n10,1', 'dutyRow', 1);
reject('10,3\n10,1000000001', 'dutyRow', 2, 'fan', 'pressurePa');
reject('1,2\n1,3', 'choice', undefined, 'torque');
console.log('Paired duty points, units, first tie, invalid rows, count and size limits OK', pump, fan);
