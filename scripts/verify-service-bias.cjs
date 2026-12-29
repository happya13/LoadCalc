'use strict';
// node scripts/verify-service-bias.cjs [evidence directory] [--json]
// Re-score the two archived point exports. Never fit, impute, or pool methods.
const fs = require('node:fs');
const path = require('node:path');
const { scorePowerBands } = require('./validation-score.cjs');
const args = process.argv.slice(2);
const dir = args.find(x => !x.startsWith('--')) ||
  path.join(__dirname, '../output/pump-electric-SiJoM1');
if (!['field-points.csv', 'verify-points.csv'].every(name => fs.existsSync(path.join(dir, name)))) {
  console.error('Supply the directory with the COPASA and Fonseca point exports (field-points.csv and verify-points.csv).');
  process.exit(1);
}

// Both exports use unquoted, comma-free fields. Fail on a different dialect.
function read(file, columns) {
  const text = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, '').trimEnd();
  const [header, ...lines] = text.split(/\r?\n/);
  const keys = header.split(',');
  if (text.includes('"') || new Set(keys).size !== keys.length ||
      !columns.every(k => keys.includes(k))) throw new Error('Unexpected CSV format in ' + file);
  return lines.map((line, i) => {
    const cells = line.split(',');
    if (cells.length !== keys.length) throw new Error(file + ' malformed row ' + (i + 2));
    return { line: i + 2, ...Object.fromEntries(keys.map((k, j) => [k, cells[j].trim()])) };
  });
}
function value(row, key, divisor = 1) {
  if (row[key] === '') return null;
  const x = Number(row[key]);
  if (!Number.isFinite(x) || x < 0) throw new Error('Invalid ' + key + ' on row ' + row.line);
  return x / divisor;
}
const field = read('field-points.csv', ['scenario', 'pump', 'status', 'Q_Ls',
  'reportedPEL_kW', 'estimate_kW', 'shaft_load_pct']);
const lab = read('verify-points.csv', ['analysis', 'page', 'figure', 'role', 'csvRow', 'Q_m3h',
  'reported_P1_W', 'shaft_used_W', 'estimate_P1_W', 'note']);
const methods = {
  primary: { load: 'predicted shaft / 258 kW', applies: r => r.flow > 0,
    reason: 'lower in-service combined efficiency than catalog at given Q,H' },
  '2p_transfer': { load: 'predicted shaft / 7.5 kW', applies: r => r.flow > 0,
    reason: 'lower target combined efficiency than source trial at given Q,H' },
  '4p_motor': { load: 'reported P2 / 5.5 kW', applies: light,
    reason: 'underestimated losses at given P2 below 25% shaft load' },
  '4p_chain': { load: 'predicted shaft / 5.5 kW', applies: light,
    reason: 'underestimated light-load losses, confounded by pump estimation' }
};
function light(r) { return r.loadPct > 0 && r.loadPct < 25; }

function records(method) {
  if (method === 'primary') {
    return field.filter(r => r.scenario === method).map(r => {
      if (!['paired', 'excluded_Q0'].includes(r.status)) throw new Error('Unknown field status');
      return { id: 'field:' + r.line, unit: 'pump-' + (r.pump || 'unknown'), role: r.status,
        flow: value(r, 'Q_Ls'), reference: value(r, 'reportedPEL_kW'),
        estimate: r.status === 'paired' ? value(r, 'estimate_kW') : null,
        loadPct: value(r, 'shaft_load_pct') };
    });
  }
  return lab.filter(r => r.analysis === method || (method === '2p_transfer' && r.analysis === '2p'))
    .map(r => {
      if (!['source', 'target', 'P2_given', 'excluded'].includes(r.role))
        throw new Error('Unknown bench role');
      const shaft = value(r, 'shaft_used_W');
      return { id: 'verify:' + r.line, originalRow: r.csvRow, unit: 'p' + r.page + '-fig' + r.figure,
        role: r.role, note: r.note, flow: value(r, 'Q_m3h'), reference: value(r, 'reported_P1_W', 1000),
        estimate: ['target', 'P2_given'].includes(r.role) ? value(r, 'estimate_P1_W', 1000) : null,
        loadPct: shaft == null ? null : 100 * shaft / (method === '2p_transfer' ? 7500 : 5500) };
    });
}

function analyze(method) {
  const rows = records(method);
  const targets = rows.filter(r => r.role !== 'source');
  if (!targets.length) throw new Error('No candidate rows for ' + method);
  const config = methods[method];
  const postHoc = { direction: 'negative', ...config };
  const groups = [];
  for (const unit of ['all', ...new Set(targets.map(r => r.unit))]) {
    const subset = unit === 'all' ? targets : targets.filter(r => r.unit === unit);
    for (const group of scorePowerBands(subset, postHoc)) groups.push({ unit, ...group });
  }
  return { method, load: config.load, postHoc: config.reason, raw: rows.length,
    source: rows.length - targets.length, candidates: targets.length, rows, groups };
}
const results = Object.keys(methods).map(analyze);
const scope = {
  field: 'COPASA 2007, reported motor input, primary only, no pointwise speed confirmation',
  lab: 'Fonseca 2018, reported P1; page/figure are configurations, not independent motors',
  overlap: 'Four-pole trials reused. No pooled result. Source records excluded from candidate counts.',
  interpretation: 'Post-hoc negative sign checks only. No causal inference about wear or iron losses.',
  flow: 'field L/s, bench m3/h; Q=0 may still have measured P2 and P1',
  otherFieldScenarios: field.filter(r => r.scenario !== 'primary').length,
  otherLabScenarios: lab.filter(r => !Object.hasOwn(methods, r.analysis) && r.analysis !== '2p').length
};
if (args.includes('--json')) {
  console.log(JSON.stringify({ scope, results }, null, 2));
} else {
  const print = (...cells) => console.log(cells.join('\t'));
  const fmt = x => x == null ? 'NA' : x.toFixed(6);
  for (const [name, value] of Object.entries(scope)) print('#', name, value);
  print('method', 'unit', 'axis', 'band', 'paired/candidates', 'sum_ref_kW', 'WAPE_pct',
    'bias_pct', 'mean_delta_kW', '+/-/0', 'direction', 'post_hoc_negative');
  for (const r of results) {
    print('#', r.method, 'rows=' + r.raw, 'source=' + r.source, 'candidates=' + r.candidates,
      r.load, r.postHoc);
    for (const x of r.rows) {
      if (x.flow === 0 || (x.role !== 'source' &&
          [x.flow, x.reference, x.estimate, x.loadPct].some(v => v == null)))
        print('#', x.id, x.unit, x.role, 'Q=' + fmt(x.flow), 'ref_kW=' + fmt(x.reference),
          'estimate_kW=' + fmt(x.estimate), 'load_pct=' + fmt(x.loadPct), x.note);
    }
    for (const g of r.groups) {
      const s = g.score;
      print(r.method, g.unit, g.axis, g.band, g.paired + '/' + g.candidates,
        fmt(s?.total), fmt(s?.wape), fmt(s?.bias), fmt(g.meanDeltaKw),
        s ? [s.positive, s.negative, s.zero].join('/') : 'NA',
        s?.direction || 'NA', g.compatibility);
    }
  }
}
