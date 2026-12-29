const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../dist/measurements.js');
const { scorePairs, scorePowerBands } = require('../scripts/validation-score.cjs');

function simulation(values, interval = 60, duration = values.length * interval) {
  return {
    duration,
    interval,
    bins: values.map((kw, i) => ({
      start: i * interval,
      end: Math.min(duration, (i + 1) * interval),
      kw,
      peakKw: 2 * kw,
      kvar: kw / 2,
    })),
  };
}
const readings = (values) => values.map((kw, i) => ({ start: i * 60, kw }));

test('meter CSV accepts common spreadsheet delimiters, quotes, BOM, CRLF and empty lines', () => {
  for (const d of [',', '，', ';', '\t']) {
    const csv = '\uFEFF"start_s"' + d + ' "kW"\r\n\r\n0' + d + '"0"\r\n"60"' + d + '1.02e2\r\n';
    assert.deepEqual(M.parseCsv(csv), readings([0, 102]));
  }
  assert.deepEqual(M.parseCsv(' start_s , kw \r0.0,.5\r60,1.3'), readings([0.5, 1.3]));
});

test('a row with two empty fields is rejected even when the delimiter is whitespace', () => {
  for (const d of [',', '，', ';', '\t']) {
    const csv = `start_s${d}kw\n0${d}2\n   \n ${d} \n60${d}3`;
    assert.throws(() => M.parseCsv(csv), { code: 'csvRow', line: 4 });
  }
});

test('invalid CSV reports the physical line including blank rows', () => {
  for (const text of ['kw,start_s', 'time,kw', 'start_s,kw,volts', '"start_s,kw'])
    assert.throws(() => M.parseCsv(text), { code: 'csvHeader', line: 1 });
  for (const bad of [
    '60,',
    ',1',
    '60',
    '60,0,',
    '60,1,2',
    '60,1 kW',
    '60;1',
    '60,"2',
    '60,NaN',
    '60,-1',
    '-60,5',
    '0.5,2',
    '1e2,3',
    '60,=1+2',
    '60,0x15',
    '60,1e999',
    '60,2e-999',
    '9007199254740992,1',
  ]) {
    assert.throws(() => M.parseCsv('start_s,kw\r\n0,2\r\n\r\n' + bad), { code: 'csvRow', line: 4 });
  }
  assert.throws(() => M.parseCsv('start_s,kw\n60,2\n\n060,3'), { code: 'csvDuplicate', line: 4 });
  assert.throws(() => M.parseCsv('start_s,kw\n'), { code: 'csvCount' });
  assert.throws(() => M.parseCsv(' '.repeat(M.limits.bytes + 1)), { code: 'csvSize' });
});

test('100000 aligned readings fit, the next reading is rejected', () => {
  const csv = 'start_s,kw\n' + Array.from({ length: 100000 }, (_, i) => i + ',3').join('\n');
  const points = M.parseCsv(csv);
  assert.equal(points.length, 100000);
  const r = M.compare(simulation(Array(100000).fill(2), 1), points);
  assert.equal(r.calibration.factor, 1.5);
  assert.equal(r.calibration.after.wapePct, 0);
  assert.throws(() => M.parseCsv(csv + '\n100000,3'), { code: 'csvCount', line: 100002 });
});

test('partial coverage joins by start and sorts only matched readings without filling missing windows', () => {
  const sim = simulation([20, 700, 40, 60, 5], 60, 250);
  const data = M.parseCsv('start_s,kw\n120,50\n0,15');
  const original = structuredClone({ sim, data });
  const r = M.compare(sim, data);
  assert.deepEqual({ sim, data }, original);
  assert.equal(r.count, 2);
  assert.equal(r.coveragePct, 50);
  assert.equal(r.calibration, null);
  assert.deepEqual(r.rows, [
    { start: 0, predictedKw: 20, measuredKw: 15, adjustedKw: null },
    { start: 120, predictedKw: 40, measuredKw: 50, adjustedKw: null },
  ]);
  assert.equal(r.raw.wapePct, (15 / 65) * 100);
  assert.equal(r.raw.biasKw, -2.5);
  assert.equal(r.raw.maeKw, 7.5);
  assert.equal(r.raw.peakErrorKw, -10);
});

test('off-grid, incomplete and out-of-range readings retain CSV source lines on alignment errors', () => {
  for (const start of [1, 61, 120, 180]) {
    const bad = M.parseCsv('start_s,kw\n\n0,2\n' + start + ',4');
    assert.throws(() => M.compare(simulation([3, 4, 5], 60, 122), bad), { code: 'csvAlignment', line: 4 });
  }
});

test('direct API checks duplicates, window layout, finite numbers and numeric range', () => {
  const sim = simulation([1, 2]);
  for (const point of [undefined, {}, { start: '60', kw: 1 }, { start: 0, kw: -2 }, { start: 0, kw: NaN }])
    assert.throws(() => M.compare(sim, [point]), { code: 'csvRow' });
  assert.throws(() => M.compare(sim, []), { code: 'csvCount' });
  assert.throws(() => M.compare(sim, readings([3]).concat(readings([4]))), { code: 'csvDuplicate' });
  assert.throws(() => M.compare(sim, readings([1e308, 1e308])), { code: 'numericRange' });
  for (const patch of [
    { interval: 0 },
    { duration: 59 },
    { bins: sim.bins.slice(1) },
    { bins: [...sim.bins].reverse() },
    { bins: [sim.bins[0], { ...sim.bins[1], end: 119 }] },
    { bins: [null, null] },
    { bins: simulation([Infinity, 0]).bins },
  ])
    assert.throws(() => M.compare({ ...sim, ...patch }, readings([1])), { code: 'invalidSimulation' });
});

test('comparison and export reject a window whose peak falls below its mean', () => {
  const sim = simulation([10]);
  sim.bins[0].peakKw = 9;
  assert.throws(() => M.compare(sim, readings([10])), { code: 'invalidSimulation' });
  assert.throws(() => M.exportCsv(sim), { code: 'invalidSimulation' });
  sim.bins[0].peakKw = 10;
  assert.equal(M.compare(sim, readings([10])).raw.maeKw, 0);
});

test('calibration distinguishes a true zero from a positive value rounded down to zero', () => {
  const meter = readings([1e-200, 1e-200, 0, 1]);
  const zero = M.compare(simulation([1, 1, 0, 1]), meter);
  assert.equal(zero.rows[2].adjustedKw, 0);
  assert.throws(() => M.compare(simulation([1, 1, 1e-200, 1]), meter), { code: 'numericRange' });
});

test('calibration fits only chronological training energy and tests against a separate later period', () => {
  const sim = simulation([10, 5, 5, 10, 15, 20, 25]);
  const data = readings([10, 20, 10, 20, 30, 40, 50]).reverse();
  const copy = structuredClone({ sim, data });
  const { rows, calibration: c } = M.compare(sim, data);
  assert.deepEqual({ sim, data }, copy);
  assert.equal(c.trainingCount, 4);
  assert.equal(c.validationCount, 3);
  assert.equal(c.factor, 2);
  assert.deepEqual(
    rows.map((r) => r.adjustedKw),
    [20, 10, 10, 20, 30, 40, 50],
  );
  assert.deepEqual(c.before, { wapePct: 50, biasKw: -20, maeKw: 20, peakErrorKw: -25 });
  assert.deepEqual(c.after, { wapePct: 0, biasKw: 0, maeKw: 0, peakErrorKw: 0 });
  data[0].kw = 999;
  const changed = M.compare(sim, data);
  assert.equal(changed.calibration.factor, c.factor);
  assert.ok(changed.calibration.after.wapePct > 0);
});

test('zero totals disable undefined metrics or fit, and validation can reveal worse errors', () => {
  const sim = simulation([1, 2, 3, 4]);
  const zeros = M.compare(sim, readings([0, 0, 0, 0]));
  assert.equal(zeros.raw.wapePct, null);
  assert.equal(zeros.raw.maeKw, 2.5);
  assert.equal(zeros.calibration, null);
  const noFit = M.compare(simulation([0, 0, 1, 1]), readings([1, 1, 1, 1]));
  assert.equal(noFit.calibration, null);
  const validation = M.compare(sim, readings([2, 4, 0, 0])).calibration;
  assert.equal(validation.trainingCount, 2);
  assert.equal(validation.after.wapePct, null);
  assert.ok(validation.after.maeKw > validation.before.maeKw);
});

test('offline scoring keeps large representable percentages distinct from undefined scores', () => {
  const rows = [{ estimate: 1e307, reference: 2e307 }];
  const score = scorePairs(rows);
  assert.equal(score.wape, 50);
  assert.equal(score.bias, -50);
  assert.equal(score.maxAbsPct, 50);
  const all = scorePowerBands(rows).find((group) => group.axis === 'all');
  assert.deepEqual(JSON.parse(JSON.stringify(all.score)), score);
  const zero = scorePairs([{ estimate: 1, reference: 0 }]);
  assert.equal(zero.wape, null);
  assert.equal(zero.bias, null);
  assert.equal(zero.maxAbsPct, null);
});

test('offline scoring rejects unrepresentable percentages even when the overall WAPE fits', () => {
  const pair = { estimate: 1, reference: Number.MIN_VALUE };
  assert.throws(() => scorePairs([pair]), RangeError);
  assert.throws(() => scorePairs([pair, { estimate: 2, reference: 2 }]), RangeError);
  assert.throws(() => scorePairs([{ estimate: 1e307, reference: 1 }]), RangeError);
});

test('CSV export keeps missing windows blank and rejects stale or nonnumeric rows', () => {
  const sim = simulation([1, 2, 3, 4, 5, 6], 60, 350);
  const r = M.compare(sim, M.parseCsv('start_s,kw\n0,2\n120,6\n180,8\n240,10'));
  const lines = M.exportCsv(sim, r).trim().split('\r\n');
  assert.equal(lines[0], 'start_s,end_s,kw,kvar,peak_kw,measured_kw,adjusted_kw,split');
  assert.equal(lines[1], '0,60,1,0.5,2,2,2,training');
  assert.equal(lines[2], '60,120,2,1,4,,,');
  assert.equal(lines[4], '180,240,4,2,8,8,8,validation');
  assert.equal(lines[6], '300,350,6,3,12,,,');
  assert.equal(M.exportCsv(sim).split('\r\n')[1], '0,60,1,0.5,2,,,');

  // AUD-03: a valid copy must export identically, but all derived values must still match.
  const original = M.exportCsv(sim, r);
  assert.equal(M.exportCsv(sim, structuredClone(r)), original);
  function rejectChange(change) {
    const copy = structuredClone(r);
    change(copy);
    assert.throws(() => M.exportCsv(sim, copy), { code: 'staleComparison' });
  }
  rejectChange((copy) => {
    copy.rows[0].adjustedKw = 987;
  });
  rejectChange((copy) => {
    copy.calibration.trainingCount = 4;
  });
  rejectChange((copy) => {
    copy.rows[0].adjustedKw = 987;
    copy.calibration.trainingCount = 4;
  });
  rejectChange((copy) => {
    copy.calibration.factor = 3;
  });
  rejectChange((copy) => {
    copy.calibration.validationCount = 0;
  });
  rejectChange((copy) => {
    copy.rows[0].predictedKw = 42;
  });
  rejectChange((copy) => {
    copy.rows[0].measuredKw = 42;
  });
  rejectChange((copy) => {
    copy.rows[1].start = 0;
  });
  rejectChange((copy) => copy.rows.reverse());
  rejectChange((copy) => {
    copy.coveragePct = 100;
  });
  rejectChange((copy) => {
    copy.raw.biasKw = 0;
  });
  rejectChange((copy) => {
    copy.calibration.before.maeKw = 0;
  });
  rejectChange((copy) => {
    copy.calibration.after.wapePct = null;
  });
  rejectChange((copy) => {
    copy.calibration = null;
    for (const row of copy.rows) row.adjustedKw = null;
  });
  assert.equal(M.exportCsv(sim, r), original);
  const zeros = M.compare(sim, readings([0, 0, 0, 0]));
  assert.equal(M.exportCsv(sim, zeros).split('\r\n')[1], '0,60,1,0.5,2,0,,');

  assert.throws(() => M.exportCsv({ ...sim, duration: 351 }, r), { code: 'invalidSimulation' });
  assert.throws(() => M.exportCsv(simulation([1, 2, 4, 4, 5, 6], 60, 350), r), { code: 'staleComparison' });
  r.rows[0].measuredKw = '=1+2';
  assert.throws(() => M.exportCsv(sim, r), { code: 'staleComparison' });
});

test('the packaged teaching example reproduces its held-out comparison through the browser API', () => {
  const { readFileSync } = require('node:fs');
  const { join } = require('node:path');
  const source = (name) => readFileSync(join(__dirname, '..', 'dist', name), 'utf8');
  const globals = { TextEncoder };
  require('node:vm').runInNewContext(source('measurements.js'), globals);
  const meter = globals.LoadCalcMeasurements;
  const { project } = require('../dist/engine.js').readProject(require('../dist/time-example.json'));
  const run = require('../dist/time-series.js').simulate(project, project.timeSeries);
  const r = meter.compare(run, meter.parseCsv(source('time-example.csv')));
  assert.equal(run.energyKwh.toFixed(2), '796.22');
  assert.equal(run.maxDemandKw.toFixed(2), '131.32');
  assert.equal(r.coveragePct, 100);
  assert.equal(r.calibration.trainingCount, 22);
  assert.equal(r.calibration.validationCount, 10);
  assert.equal(r.calibration.before.wapePct.toFixed(2), '4.80');
  assert.equal(r.calibration.after.wapePct.toFixed(2), '1.24');
  assert.equal(meter.exportCsv(run, r).trim().split('\r\n').length, 33);
});

// Use both production scripts in separate realms and detach transferred buffers.
function meterClient() {
  const vm = require('node:vm');
  const { readFileSync } = require('node:fs');
  const script = (name) => readFileSync(require('node:path').join(__dirname, '../dist', name), 'utf8');
  const transfers = [];
  function send(message, transfer = []) {
    transfers.push(Array.from(transfer, (buffer) => buffer.byteLength));
    const data = structuredClone(message, { transfer });
    assert.ok(transfer.every((buffer) => buffer.byteLength === 0));
    return { data };
  }
  class Worker {
    constructor(name) {
      const load = (file) => vm.runInContext(script(file), worker);
      const worker = vm.createContext({
        Float64Array, TextEncoder, importScripts: (...files) => files.forEach(load),
        self: { postMessage: (message, buffers) => {
          const response = send(message, buffers);
          client.alter?.(response.data);
          this.onmessage(response);
        } },
      });
      load(name);
      this.postMessage = (message, buffers) => worker.self.onmessage(send(message, buffers));
    }
    terminate() { client.terminated++; }
  }
  const page = vm.createContext({ Worker, Float64Array, LoadCalcMeasurements: M, setTimeout, clearTimeout });
  vm.runInContext(script('meter-jobs.js'), page);
  const client = { transfers, terminated: 0, run: page.LoadCalcMeterJobs.run };
  return client;
}

test('large meter jobs transfer numeric buffers and preserve optional powers, gaps and calibration', async () => {
  const client = meterClient();
  const sim = simulation(Array(5000).fill(1.25), 1);
  delete sim.bins[1].kvar;
  delete sim.bins[2].peakKw;
  const before = structuredClone(sim);
  for (const text of ['start_s,kw\n3,0\n1,1.11', 'start_s,kw\n4,7\n2,3\n1,1.11\n0,2']) {
    const comparison = await client.run({ operation: 'compare', simulation: sim, text }, new AbortController().signal);
    const expected = M.compare(sim, M.parseCsv(text));
    const csv = await client.run({ operation: 'export', simulation: sim, comparison });
    assert.equal(csv, M.exportCsv(sim, expected));
    assert.deepEqual(structuredClone(comparison), expected);
    const binsBytes = 5000 * 5 * 8, rowsBytes = expected.count * 4 * 8;
    assert.deepEqual(client.transfers.splice(0), [[binsBytes], [rowsBytes], [binsBytes, rowsBytes], []]);
  }
  assert.deepEqual(sim, before);
  assert.equal(await client.run({ operation: 'export', simulation: sim }), M.exportCsv(sim));
  assert.equal(client.terminated, 5);
});

test('meter transport never coerces invalid input to a number or a missing value', async () => {
  const client = meterClient();
  const sim = simulation(Array(5000).fill(1), 1);
  await assert.rejects(client.run({ operation: 'compare', simulation: sim, text: 'start_s,kw\n0,2\n0,3' }),
    { code: 'csvDuplicate', line: 3 });
  const job = { operation: 'export', simulation: sim, comparison: M.compare(sim, readings([0])) };
  for (const patch of [{ start: null }, { kw: '1' }, { kvar: NaN }, { peakKw: null }]) {
    const bad = structuredClone(job);
    Object.assign(bad.simulation.bins[0], patch);
    await assert.rejects(client.run(bad), { code: 'invalidSimulation' });
  }
  for (const patch of [{ measuredKw: null }, { adjustedKw: undefined }, { adjustedKw: NaN }, { predictedKw: 2 }]) {
    const bad = structuredClone(job);
    Object.assign(bad.comparison.rows[0], patch);
    await assert.rejects(client.run(bad), { code: 'staleComparison' });
  }
});

test('meter jobs reject broken response lengths, rows, coverage and incomplete exports', async () => {
  const client = meterClient();
  const job = { operation: 'compare', simulation: simulation(Array(5000).fill(1), 1), text: 'start_s,kw\n0,1\n1,2' };
  for (const change of [
    (v) => { v.count = 1; },
    (v) => { v.coveragePct = 101; },
    (v) => { v.rows = v.rows.slice(1); },
    (v) => { v.rows[4] = 0; },
    (v) => { v.rows[4] = 5001; },
    (v) => { v.rows[2] = -5; },
  ]) {
    client.alter = (data) => change(data.value);
    await assert.rejects(client.run(job), { code: 'meterFailure' });
  }
  for (const change of [() => 'start_s,end_s,', (csv) => csv.slice(0, csv.indexOf('\r\n') + 2)]) {
    client.alter = (data) => { data.value = change(data.value); };
    await assert.rejects(client.run({ operation: 'export', simulation: job.simulation }), { code: 'meterFailure' });
  }
});
