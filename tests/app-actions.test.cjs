const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

function actions() {
  const context = vm.createContext({ AbortController, setTimeout, clearTimeout });
  for (const file of ['dialogs', 'files', 'messages', 'projects', 'templates']) {
    const path = join(__dirname, '../dist/app', file + '.js');
    vm.runInContext(readFileSync(path, 'utf8'), context, { filename: path });
  }
  return context;
}

function fixture() {
  const modal = { showModal() { this.open = true; }, close() { this.open = false; } };
  const nodes = { '#modal': modal, '#modal-error': {} };
  const ui = {
    $: (selector) => nodes[selector], L: (en) => en, btn: (text) => text, icon: () => '',
    features: { projects: true, templates: true, distribution: true },
    errorText: (error) => error.message,
  };
  const session = { backup: () => true };
  const context = actions();
  const dialogs = context.LoadCalcDialogs(ui, { beforeOpen() {}, getLang: () => 'en', session, errorText: ui.errorText });
  return { context, dialogs, ui, session, modal, nodes };
}

test('the current dialog owns an import and a closed dialog cannot reapply it', async () => {
  const { context, dialogs, ui, session, modal, nodes } = fixture();
  const applied = [];
  const data = { project: { name: 'Test' }, templates: [{}] };
  const files = { readFile: () => ({ kind: 'import', data }) };
  const templates = { items: [], replace: () => applied.push('templates') };
  const transfers = context.LoadCalcFileActions(ui, {
    dialogs, files, templates, openSession: (p) => applied.push(p.name),
  });
  session.backup = () => false;
  await transfers.read({ files: [{}], dataset: {} });
  assert.match(modal.innerHTML, /import-templates/);
  nodes['#import-templates'] = { checked: false };
  await dialogs.actions['discard-changes']();
  assert.deepEqual(applied, []);
  await dialogs.actions.confirm();
  assert.match(modal.innerHTML, /Draft backup failed/);
  assert.doesNotMatch(modal.innerHTML, /checked/);
  session.backup = () => true;
  await dialogs.actions.confirm();
  await dialogs.actions.confirm();
  assert.deepEqual(applied, ['Test']);
  assert.equal(dialogs.state, null);
  assert.equal(modal.open, false);
  await transfers.read({ files: [{}], dataset: {} });
  assert.match(modal.innerHTML, /checked/);
  dialogs.close();
  await dialogs.actions.confirm();
  assert.deepEqual(applied, ['Test']);
});

test('a failed template write is retryable and never opens a partial project', async () => {
  const { context, dialogs, ui, modal, nodes } = fixture();
  let attempts = 0;
  let opened = 0;
  const templates = {
    items: [],
    async replace() {
      if (++attempts === 1) throw new Error('Storage full');
    },
  };
  const data = { project: {}, templates: [{}] };
  const transfers = context.LoadCalcFileActions(ui, {
    dialogs, templates, files: { readFile: () => ({ kind: 'import', data }) },
    openSession: () => opened++,
  });
  await transfers.read({ files: [{}], dataset: {} });
  nodes['#import-templates'] = { checked: true };
  await dialogs.actions.confirm();
  assert.equal(opened, 0);
  assert.equal(modal.open, true);
  assert.equal(modal.inert, false);
  assert.equal(nodes['#modal-error'].textContent, 'Storage full');
  await Promise.all([dialogs.actions.confirm(), dialogs.actions.confirm()]);
  assert.equal(attempts, 2);
  assert.equal(opened, 1);
});

test('late file reads and cancelled example fetches never replace the active dialog', async () => {
  const { context, dialogs, ui } = fixture();
  const pending = [];
  const files = { readFile: () => new Promise((resolve) => pending.push(resolve)) };
  const opened = [];
  const transfers = context.LoadCalcFileActions(ui, {
    files, dialogs, getState: () => ({ view: 'network' }), openSession: (p) => opened.push(p.name),
  });
  const input = { files: [{}], dataset: {} };
  const first = transfers.read(input);
  const second = transfers.read(input);
  pending[1]({ kind: 'import', data: { project: { name: 'Second' } } });
  await second;
  pending[0]({ kind: 'import', data: { project: { name: 'First' } } });
  await first;
  await dialogs.actions.confirm();
  assert.deepEqual(opened, ['Second']);

  let aborted = false;
  context.fetch = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('Cancelled')); });
  });
  const request = transfers.actions['network-example']({ action: 'network-example' });
  transfers.cancel();
  await request;
  assert.equal(aborted, true);
  assert.equal(dialogs.state, null);
});

test('a stored record is rechecked after a failed draft backup', async () => {
  const { context, dialogs, ui, session, nodes } = fixture();
  context.LoadCalcLibrary = () => ({});
  context.LoadCalcStore = { historyLimit: 5 };
  let revision = 'original';
  const store = { get: () => ({ id: 'record', revision }), select: () => assert.fail('stale selection') };
  const projects = context.LoadCalcProjectActions(ui, {
    session, store, dialogs, getState: () => ({ view: 'library' }), render() {},
  });
  session.backup = () => false;
  projects.actions['open-project']({ action: 'open-project', id: 'record:original' });
  revision = 'updated';
  session.backup = () => true;
  await dialogs.actions.confirm();
  assert.match(nodes['#modal-error'].textContent, /changed or was removed/);
  dialogs.close();
  assert.equal(dialogs.state, null);
});
