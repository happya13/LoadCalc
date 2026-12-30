const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appendFileSync, readFileSync, existsSync, mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { create } = require('../dist/configuration.js');
const { build, publicSource, readSettings, collectAssets, plan, describe } = require('../scripts/build-profile.cjs');
const E = require('../dist/engine.js');
const base = require('../dist/edition.js');
const dist = join(__dirname, '..', 'dist');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const settings = () => readSettings(dist, html);
const context = {};
runInNewContext(readFileSync(join(dist, 'feature-access.js'), 'utf8'), context);

test('the default deployment retains the base edition, language preference and complete workflow', () => {
  const { edition, features, steps, defaults } = create(base, settings(), E);
  assert.equal(edition.name, base.name);
  assert.equal(edition.storagePrefix, base.storagePrefix);
  assert.equal(edition.legacyStoragePrefix, base.legacyStoragePrefix);
  assert.deepEqual(edition.devices, base.devices);
  assert.equal(edition.language, 'auto');
  assert.deepEqual(Array.from(steps), E.stages);
  assert.ok(Object.values(features).every(Boolean));
  assert.deepEqual(defaults.equipment, E.equipmentDefaults);
  assert.equal(defaults.newProject('Test').targetLoad, 100);
});

test('profile overrides drive views and dispatch from a common policy', () => {
  const options = settings();
  options.app.profile = 'lite';
  const lite = create(base, options, E);
  const access = context.LoadCalcAccess(lite);
  assert.deepEqual(Array.from(lite.steps), ['project', 'loads', 'results']);
  for (const id of ['network', 'selector', 'capacity', 'report', 'sequence', 'templates', 'simulation', 'toString'])
    assert.equal(access.view(id), false, id);
  for (const id of ['net-move', 'locate-node', 'add-step', 'backup', 'use-template', 'print', 'sim-export'])
    assert.equal(access.action(id), false, id);
  for (const id of ['edit-load', 'add-load', 'export', 'import']) assert.ok(access.action(id), id);
  assert.equal(lite.features.measurements, false);
  options.features = { simulation: true, projects: false, sequencing: true };
  options.workflow = ['project', 'loads', 'results', 'sequence'];
  const custom = create(base, options, E);
  assert.deepEqual(custom.steps, options.workflow);
  assert.equal(custom.features.measurements, true);
  assert.equal(context.LoadCalcAccess(custom).view('library'), false);
  assert.equal(context.LoadCalcAccess(custom).action('save'), false);
});

test('new projects and equipment use overrides without modifying the sample or sharing mutable loads', () => {
  const options = settings();
  Object.assign(options.app, { storagePrefix: 'factory', name: 'My Tool', logo: 'loadcalc.svg' });
  options.defaults.project.voltage = 380;
  options.defaults.equipment.motor = { kw: 11 };
  const { edition, defaults } = create(base, options, E);
  assert.equal(edition.legacyStoragePrefix, 'factory');
  assert.equal(defaults.newProject('Demo').voltage, 380);
  defaults.newProject('A').loads.push({});
  assert.deepEqual(defaults.newProject('B').loads, []);
  assert.deepEqual(defaults.equipment.motor, { ...E.equipmentDefaults.motor, kw: 11 });
  assert.equal(E.defaults().voltage, 400);
  assert.equal(E.equipmentDefaults.motor.kw, 15);
});

test('bad deployments point to the field and never silently switch profiles', () => {
  const cases = [
    [(s) => { s.app.profile = 'constructor'; }, /app.profile/],
    [(s) => { s.app.logo = 'https:\/\/example.com/logo.png'; }, /app.logo/],
    [(s) => { s.app.storagePrefix = ''; }, /storagePrefix/],
    [(s) => { s.features.report = true; }, /features.report/],
    [(s) => { s.features.reporting = 'false'; }, /features.reporting/],
    [(s) => { s.features = { measurements: true, simulation: false }; }, /requires simulation/],
    [(s) => { s.workflow.push('loads'); }, /workflow/],
    [(s) => { s.workflow = ['project', 'loads', 'report', 'sequence']; }, /results/],
    [(s) => { s.defaults.equipment.motor = { pf: 4 }; }, /motor.pf/],
    [(s) => { s.defaults.project.phases = 2; }, /project.phases/],
    [(s) => { s.defaults.demand = Infinity; }, /demand/],
    [(s) => { s.defaults.motorStart = 'custom'; }, /motorStart/],
    [(s) => { s.report.sections.fake = false; }, /sections.fake/],
    [(s) => { s.report.defaultFormat = 'all'; }, /defaultFormat/],
    [(s) => { s.report.preparedBy = 'x'.repeat(121); }, /preparedBy/],
    [(s) => { s.plugins[0].scripts = ['../bad.js']; }, /scripts/],
    [(s) => { s.plugins[0].version = 2; }, /version/],
    [(s) => { s.plugins.push(s.plugins[0]); }, /plugins.capacity/],
    [(s) => { s.reportSections = [{ id: 'custom', title: ['A', 'B'] }]; }, /custom.rows/],
  ];
  for (const [edit, error] of cases) {
    const options = settings();
    edit(options);
    assert.throws(() => create(base, options, E), error);
  }
});

test('the entry point declares ownership once for new optional scripts and styles', () => {
  const options = settings();
  options.app.profile = 'lite';
  const config = create(base, options, E);
  const sample = '<script src="extra.js" data-feature="sequencing"></script>' +
    '<link data-feature="projects" href="local.css" rel="stylesheet">';
  const site = collectAssets(sample, config);
  assert.equal(site.assets.has('extra.js'), false);
  assert.equal(site.assets.has('local.css'), true);
  assert.doesNotMatch(site.index, /extra.js/);
  assert.throws(() => collectAssets(sample.replace('sequencing', 'typing-error'), config), /typing-error.*extra.js/);
  assert.throws(() => collectAssets('<script src="../outside.js"></script>', config), /Invalid asset/);
});

test('five public builds retain notices, prune inactive assets and never overwrite a prior build', (t) => {
  const target = mkdtempSync(join(tmpdir(), 'loadcalc-test-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  const source = publicSource(join(__dirname, '..'));
  const seen = new Set();
  for (const id of ['full', 'lite', 'electrical', 'generator', 'energy', 'lite']) {
    const output = build(source, target, id);
    assert.ok(!seen.has(output));
    seen.add(output);
    const site = join(output, 'dist');
    const content = readFileSync(join(site, 'index.html'), 'utf8');
    assert.equal(readSettings(site, content).app.profile, id);
    for (const [, path] of content.matchAll(/(?:href|src)="([^"]+)"/g)) assert.ok(existsSync(join(site, path)), path);
    for (const [original, copy] of [['LICENSE', 'LICENSE.txt'], ['THIRD_PARTY.md', 'THIRD_PARTY.txt']])
      assert.deepEqual(readFileSync(join(output, original)), readFileSync(join(site, copy)));
    assert.equal(existsSync(join(site, 'plugins/capacity.js')), id === 'generator');
    assert.equal(existsSync(join(site, 'network-forms.js')), id !== 'lite');
    assert.equal(existsSync(join(site, 'simulation-ui.js')), ['full', 'energy'].includes(id));
    assert.equal(existsSync(join(site, 'sequence-drag.js')), !['lite', 'energy'].includes(id));
    assert.equal(existsSync(join(site, 'app/sequence.js')), !['lite', 'energy'].includes(id));
    for (const path of ['editor/motor-point.js', 'editor/pump.js', 'editor/duty-picker.js',
      'report/print.js', 'app/templates.js']) assert.equal(existsSync(join(site, path)), id !== 'lite', path);
    assert.ok(existsSync(join(site, 'editor/equipment.js')));
    assert.ok(existsSync(join(site, 'motor-model.js')));
    assert.deepEqual(require(join(site, 'edition.js')).devices, []);
  }
  assert.throws(() => build(source, target, '../invalid'), /app.profile/);
  const full = [...seen][0];
  appendFileSync(join(full, 'dist/config/app.js'), "LoadCalcSettings.app.logo = './loadcalc.svg';\n");
  const branded = build(full, target, 'lite');
  assert.ok(existsSync(join(branded, 'dist/loadcalc.svg')));
  appendFileSync(join(full, 'dist/config/features.js'),
    'Object.assign(LoadCalcSettings.features, { projects: false, guide: false, measurements: false });\n');
  const preview = plan(full, 'energy');
  assert.match(describe(preview), /Workflow · project → loads → results → report/);
  for (const file of ['app/projects.js', 'library.js', 'report/guide.js', 'simulation/measurements-ui.js', 'time-example.csv'])
    assert.equal(preview.assets.has(file), false, file);
  for (const file of ['simulation/csv-jobs.js', 'meter-worker.js', 'report/print.js', 'app/templates.js'])
    assert.equal(preview.assets.has(file), true, file);
  appendFileSync(join(full, 'dist/index.html'), '<script src="missing.js"></script>');
  assert.throws(() => plan(full, 'energy'), /Missing profile asset · missing.js/);
});
