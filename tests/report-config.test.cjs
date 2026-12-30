const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const E = require('../dist/engine.js');
const ReportData = require('../dist/report-data.js');
const edition = require('../dist/edition.js');

function loadBrowser(...reportModules) {
  const browser = vm.createContext({ structuredClone, LoadCalcSettings: {} });
  for (const file of [
    'config/report', 'labels', 'motor-labels', 'network-forms', 'network-ui', 'workspace',
    'engineering-ui', 'report-tables', ...reportModules, 'report',
  ]) {
    const path = join(__dirname, '../dist', file + '.js');
    vm.runInContext(readFileSync(path, 'utf8'), browser, { filename: path });
  }
  return browser;
}
const fullBrowser = loadBrowser('report/basis', 'report/guide', 'report/print');
const defaults = fullBrowser.LoadCalcSettings.report;
const quality = E.readProject(require('../dist/load-quality-example.json')).project;
const timed = E.readProject(require('../dist/time-example.json')).project;

function render({
  view = 'report', lang = 'en', project = quality, features = {}, report = defaults,
  reportSections = [], fullReport, getTrials = () => [], browser = fullBrowser,
} = {}) {
  const result = E.calculate(project);
  const data = view === 'guide' ? null : ReportData.build(project, result);
  const L = (en, zh) => lang === 'zh' ? zh : en;
  const esc = (v) => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
  const ui = {
    E, L, esc, features, config: { report, reportSections },
    ...browser.LoadCalcLabels({ E, L, esc, edition }),
    fmt: (n, d = 1) => Number(n).toFixed(d),
    reportTitle: () => 'Load report',
    dutyOptions: () => [[project.duty, 'Supply']],
    systemLine: () => project.voltage + ' V',
    devices: { guide: () => '' },
  };
  ui.engineering = browser.LoadCalcEngineering(ui);
  ui.distribution = browser.LoadCalcDistribution(ui, { state: () => ({ project, result }) });
  const parts = browser.LoadCalcWorkspace({ project, result }, ui);
  const pages = browser.LoadCalcReport(
    { project, result, data, view, lang, fullReport, trials: { get: getTrials } }, ui, parts,
  );
  return pages[view + 'Page']();
}

test('results, guide and print work without scripts for disabled views', () => {
  const minimal = {
    browser: loadBrowser(),
    features: { analysis: false, guide: false, reporting: false },
  };
  assert.match(render({ ...minimal, view: 'results' }), /Running active power/);
  assert.equal(render({ ...minimal, view: 'guide' }), '');
  assert.equal(render({ ...minimal, view: 'report' }), '');

  const analysis = {
    browser: loadBrowser('report/basis'),
    features: { guide: false, reporting: false },
  };
  assert.match(render({ ...analysis, view: 'results' }), /Calculation basis and scope/);
  const guide = render({
    browser: loadBrowser('report/basis', 'report/guide'),
    view: 'guide', features: { analysis: false, reporting: false },
  });
  assert.match(guide, /MotorMaster\+ estimate/);
  const printed = render({
    browser: loadBrowser('report/basis', 'report/print'),
    view: 'report', features: { analysis: false, guide: false }, fullReport: true,
  });
  assert.match(printed, /Calculation basis and scope/);
  assert.match(printed, /Prepared by/);
  assert.doesNotMatch(printed, /MotorMaster\+ estimate/);
});

test('the default report is standard, explicit format changes win and signatures are plain text', () => {
  const standard = render();
  assert.match(standard, /data-id="standard" aria-pressed="true"/);
  assert.match(standard, /Prepared by ______________/);
  assert.doesNotMatch(standard, /Calculation basis and scope/);
  const report = { ...defaults, defaultFormat: 'full', preparedBy: '<site>', reviewedBy: 'A & B' };
  const full = render({ report });
  assert.match(full, /data-id="full" aria-pressed="true"/);
  assert.match(full, /Calculation basis and scope/);
  assert.match(full, /Prepared by &lt;site&gt;.*Reviewed by A &amp; B/);
  assert.doesNotMatch(render({ report, fullReport: false }), /Calculation basis and scope/);
});

test('print sections are independent and do not remove interactive results or change totals', () => {
  const headings = {
    distribution: 'Distribution totals', starting: 'Starting demand by step',
    composition: 'Load composition', phases: 'Phase currents and harmonics',
    ranges: 'theoretical power range', sensitivity: 'Sensitivity · current mode',
    schedule: 'Load schedule and calculations', review: 'Input review',
    basis: 'Calculation basis and scope', signOff: 'Prepared by',
  };
  assert.deepEqual(Object.keys(defaults.sections).sort(), Object.keys(headings).sort());
  const report = { ...defaults, defaultFormat: 'full' };
  const baseline = render({ report });
  for (const [key, title] of Object.entries(headings)) {
    assert.ok(baseline.includes(title), title);
    const html = render({ report: { ...report, sections: { [key]: false } } });
    assert.ok(!html.includes(title), title);
    assert.match(html, /82\.88/);
    assert.ok(html.includes(key === 'composition' ? headings.schedule : headings.composition));
  }
  report.sections = Object.fromEntries(Object.keys(headings).map((name) => [name, false]));
  const limited = render({ report, getTrials: () => assert.fail('disabled trials') });
  assert.doesNotMatch(limited, /class="chart"|class="sign-off"|trial-pending|see schedule/);
  assert.match(limited, /Voltage and frequency transients not assessed/);
  const results = render({ view: 'results', report });
  assert.match(results, /Starting demand by step/);
  assert.match(results, /Sensitivity · current mode/);
});

test('feature switches hide optional details while keeping the actual mode, peaks and limits', () => {
  const features = { analysis: false, distribution: false, sequencing: false, reporting: false };
  assert.equal(render({ features }), '');
  const result = E.calculate(quality);
  const html = render({ features, view: 'results', getTrials: () => assert.fail('analysis disabled') });
  assert.ok(html.includes(result.scenario));
  assert.ok(html.includes(result.peakS.toFixed(2)));
  assert.match(html, /82\.88/);
  assert.match(html, /stored sequence/);
  assert.doesNotMatch(html, /Starting demand by step|Step peak|Starting comparison|Motor starting intervals/);
  assert.doesNotMatch(html, /Operating modes|Distribution totals|Input review|Sensitivity|theoretical power range/);
  assert.doesNotMatch(html, /Phase currents and harmonics|Connection and PF inputs|trial-pending|>false</);
  assert.match(html, /Voltage and frequency transients not assessed/);
});

test('a hidden motor editor does not flatten stored operating points', () => {
  const project = E.defaults();
  project.loads[2].motorPoint = { shaftLoad: 80, pointEfficiency: 88, ratedPf: 0.85 };
  const expected = E.calculate(project).runP.toFixed(2);
  const html = render({ project, features: { motorCalculation: false }, fullReport: true });
  assert.match(html, /includes the stored motor operating points/);
  assert.ok(html.includes(expected));
  assert.doesNotMatch(html, /Motor losses|Running shaft|MotorMaster\+ estimate/);
});

test('help and cycle scope adapt independently to available tools', () => {
  const features = { sequencing: false, motorCalculation: false, distribution: false, measurements: false };
  const guide = render({ view: 'guide', features });
  assert.match(guide, /Load profiles/);
  assert.doesNotMatch(guide, /WAPE|Drag cards|MotorMaster\+|Distribution & modes|starting sequence/);
  assert.doesNotMatch(render({ project: timed, features }), /meter comparisons/);
  Object.assign(features, { simulation: false, analysis: false });
  assert.doesNotMatch(render({ view: 'guide', features }), /Load profiles|Engineering checks/);
  assert.match(render({ project: timed, features }), /Operating cycles are excluded/);
  assert.equal(render({ view: 'guide', features: { guide: false } }), '');
});

test('each print plugin receives isolated data and escaped labels, titles and values', () => {
  const inputs = [];
  const project = structuredClone(quality);
  const reportSections = [
    {
      id: 'edit', title: ['<site>', '现场'],
      rows(input) {
        inputs.push(input.lang);
        input.project.loads[0].name = 'MUTATED';
        input.result.rows[0].load.name = 'MUTATED';
        return [['<img>', '<script>']];
      },
    },
    {
      id: 'read', title: ['Check', '核对'],
      rows: ({ project, result }) => [[project.loads[0].name, result.rows[0].load.name], ['Zero', 0]],
    },
  ];
  const options = { project, reportSections };
  render({ ...options, view: 'results' });
  render({ ...options, view: 'guide' });
  render({ ...options, features: { reporting: false } });
  assert.deepEqual(inputs, []);
  const html = render(options);
  assert.match(html, /&lt;site&gt;/);
  assert.match(html, /&lt;img&gt;.*&lt;script&gt;/);
  assert.match(html, /Zero.*>0<\/td>/);
  assert.doesNotMatch(html, /MUTATED|<img>|<script>/);
  assert.match(render({ ...options, lang: 'zh', fullReport: true }), /<h3>核对<\/h3>/);
  assert.deepEqual(inputs, ['en', 'zh']);
  assert.deepEqual(project, quality);
});

test('broken, malformed and asynchronous sections do not interrupt other plugins or expose errors', () => {
  const plugins = [
    () => { throw new Error('private diagnostic'); },
    () => [['bad', NaN]],
    () => [['bad', {}]],
    async () => { throw new Error('private diagnostic'); },
    () => [],
    () => [['Still rendered', 12]],
  ];
  const reportSections = plugins.map((rows, i) => ({ id: 'part-' + i, title: ['Part ' + i, '章节'], rows }));
  const html = render({ reportSections });
  assert.equal(html.match(/This section could not be generated/g).length, 4);
  assert.match(html, /Still rendered/);
  assert.match(html, /82\.88/);
  assert.doesNotMatch(html, /private diagnostic|Part 4|NaN|\[object Object\]/);
});
