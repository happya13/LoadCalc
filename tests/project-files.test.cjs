const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const E = require('../dist/engine.js');
const Store = require('../dist/project-store.js');
const Sessions = require('../dist/project-session.js');
const edition = require('../dist/edition.js');

const mib = 1024 * 1024;
const source = readFileSync(require.resolve('../dist/project-files.js'), 'utf8');
function files(confirm) {
  const downloads = [];
  const context = vm.createContext({
    Blob,
    JSON,
    document: { createElement: () => ({ click() { downloads.push(this.href); } }) },
    URL: { createObjectURL: (blob) => blob, revokeObjectURL() {} },
    setTimeout: (fn) => fn(),
  });
  vm.runInContext(source, context);
  return { ...context.LoadCalcFiles(E, (en) => en, confirm), downloads };
}

function projectStore() {
  const records = new Map();
  let sequence = 0;
  const storage = {
    getItem: (key) => records.get(key) ?? null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
  };
  return Store.create(storage, edition, () => String(++sequence));
}

test('project and backup filenames keep the selected name and remove invalid path characters', () => {
  const { projectFileName } = files();
  assert.equal(projectFileName(' 车间 A/B:泵站 '), '车间 A_B_泵站.json');
  assert.equal(projectFileName('A\\B*?\n', true), 'A_B__-backup.json');
  assert.equal(projectFileName('CON'), '_CON.json');
  assert.equal(projectFileName('...'), 'loadcalc-project.json');
  assert.equal(projectFileName('A'.repeat(69) + '🔋尾'), 'A'.repeat(69) + '🔋.json');
});

test('unchanged saves preserve revisions and history, while copies and stale saves remain separate', () => {
  const store = projectStore();
  const first = store.save({ ...E.defaults(), name: 'A' });
  const second = store.save({ ...first.project, name: 'B' }, first);
  for (let i = 0; i <= Store.historyLimit; i++) {
    const again = store.save(structuredClone(second.project), second);
    assert.equal(again.revision, second.revision);
    assert.equal(again.time, second.time);
    assert.deepEqual(again.history.map((v) => v.project.name), ['A']);
  }
  const copy = store.save(second.project);
  assert.notEqual(copy.id, second.id);
  assert.equal(store.select(second.id, first.revision), null);
  assert.equal(store.active().id, copy.id);
  assert.equal(store.select(second.id, second.revision).project.name, 'B');
  const fork = store.save(first.project, first);
  assert.equal(fork.fork, true);
  assert.notEqual(fork.id, first.id);
  assert.equal(store.get(first.id).project.name, 'B');
});

test('draft status follows current edits, handles failures and clears when saved or switched', async () => {
  const store = projectStore();
  const initial = store.save(E.defaults());
  const transitions = [];
  let draft = { ...initial.project, name: '' };
  const session = Sessions.create({
    store, initial, uid: () => 'draft', readDraft: () => draft,
    onBackupState: (state) => transitions.push(state),
  });
  assert.equal(session.backupState, 'idle');
  session.changed();
  assert.equal(session.backup(), false);
  assert.equal(session.backupState, 'failed');
  draft = initial.project;
  session.changed();
  assert.equal(session.backup(), true);
  assert.equal(session.backupState, 'saved');
  assert.equal(session.dirty, true);
  const { record } = await session.save(draft);
  assert.equal(record.revision, initial.revision);
  assert.equal(session.dirty, false);
  assert.equal(session.draftId, null);
  session.changed();
  session.open();
  assert.deepEqual(transitions, ['pending', 'failed', 'pending', 'saved', 'idle', 'pending', 'idle']);
});

function pumps(count) {
  const { dutySelection } = E.representativeDuty(
    'pump', '0,0\n'.repeat(9998) + '360,10\n360,10', undefined, { excludeZeroFlow: true },
  );
  const motorPoint = {
    shaftSource: 'pump', flowM3h: 360, headM: 10, fluidDensity: 1000, drivenEfficiency: 80,
    efficiencySource: 'manufacturer', pointEfficiency: 90, ratedPf: 0.8, dutySelection,
  };
  const base = E.defaults();
  const loads = Array.from({ length: count }, (_, i) => ({ ...base.loads[2], id: 'p' + i, motorPoint }));
  return { ...base, loads };
}

test('60 pumps with 9998 exclusions round-trip without crossing the ordinary file limit', async () => {
  const { download, readFile, downloads } = files();
  const project = E.exportProject(pumps(60));
  assert.ok(new Blob([JSON.stringify(project, null, 2)]).size > 10 * mib);
  const input = new Blob([JSON.stringify(project)]);
  const original = await readFile(input, 'import');
  download(E.exportProject(original.data.project), 'copy.json');
  assert.equal(downloads[0].size, input.size);
  const imported = await readFile(downloads[0], 'import');
  assert.deepEqual(imported.data.project, original.data.project);
});

test('large combined backup needs explicit consent, individual templates still import normally', async () => {
  let prompts = 0;
  const { download, readFile, downloads } = files(() => ++prompts === 1);
  const project = pumps(150);
  const library = project.loads.slice(0, 80).map((load) => ({ id: load.id, name: '水泵', load }));
  const original = E.exportProject(project, library);
  download(original, 'backup.json');
  download(E.exportTemplates(library), 'templates.json');
  const [both, templates] = downloads;
  assert.ok(both.size > 10 * mib && both.size <= 24 * mib);
  const restored = await readFile(both, 'import');
  const standalone = await readFile(templates, 'import-templates');
  assert.equal(prompts, 1);
  assert.equal(restored.data.project.loads.length, 150);
  assert.deepEqual(restored.data.templates, standalone.data.templates);
  assert.deepEqual(restored.data.project, original.project);
  assert.deepEqual(restored.data.templates, original.templates);
  await assert.rejects(readFile(both, 'import'), /cancelled/);
  assert.equal(prompts, 2);
});

test('exact byte boundaries, cancelled reads and parameter limits are checked before parsing', async () => {
  let reads = 0;
  let prompts = 0;
  const { readFile } = files(() => { prompts++; return true; });
  const text = async () => { reads++; return JSON.stringify(E.exportProject(E.defaults())); };
  for (const size of [10 * mib - 1, 10 * mib, 10 * mib + 1, 24 * mib]) {
    await readFile({ size, text }, 'import');
  }
  assert.equal(prompts, 2);
  await assert.rejects(readFile({ size: 24 * mib + 1, text }, 'import'), /24 MiB/);
  await assert.rejects(readFile({ size: 10 * mib + 1, text }, 'parameters'), /10 MiB/);
  await assert.rejects(files().readFile({ size: 10 * mib + 1, text }, 'import'), /cancelled/);
  assert.equal(reads, 4);
  await assert.rejects(readFile({ size: 42, text: async () => { throw new Error(); } }, 'import'), /Cannot read/);
  await assert.rejects(readFile(new Blob(['{']), 'import'), /valid JSON/);
});

test('UTF-8 export limits use encoded size and never truncate raw recovery or CSV strings', async () => {
  const { download, downloads } = files();
  const payload = { text: '泵'.repeat(8 * mib - 4) };
  download(payload, 'copy.json');
  assert.equal(downloads[0].size, 24 * mib - 1);
  payload.text += 'x';
  download(payload, 'copy.json');
  assert.equal(downloads[1].size, 24 * mib);
  payload.text += 'x';
  assert.throws(() => download(payload, 'copy.json'), /24 MiB/);
  assert.equal(downloads.length, 2);
  download('{broken', 'raw.json');
  download('start_s,kw\r\n0,1', 'meter.csv');
  assert.equal(await downloads[2].text(), '{broken');
  assert.equal(await downloads[3].text(), 'start_s,kw\r\n0,1');
});
