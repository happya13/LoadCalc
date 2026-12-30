'use strict';
// List selection is optimistic. Always look the revision up again when the user actually opens it.
globalThis.LoadCalcProjectActions = function (ui, {
  store, session, dialogs, files, getState, applyConditions, render, openSession, saved, changed, resetSimulation,
}) {
  const { E, L, features, toast, showError } = ui;
  const library = LoadCalcLibrary({ ...ui, historyLimit: LoadCalcStore.historyLimit });
  let damagedTemplates = null;

  async function save(asCopy = false) {
    if (!applyConditions()) return;
    try {
      const snapshot = E.normalize(getState().project);
      if (asCopy) snapshot.name = snapshot.name.slice(0, 105) + L(' · Copy', ' · 副本');
      const { status, record } = await session.save(snapshot, asCopy);
      if (status === 'busy' || status === 'detached') return;
      const switchedRecord = status === 'edited' ? !asCopy && record.fork : asCopy || record.fork;
      if (switchedRecord) {
        resetSimulation();
        if (status === 'edited' && getState().view === 'simulation') render();
      }
      if (status === 'edited') {
        toast(L('Snapshot saved. Newer edits are still unsaved.', '快照已保存，后续修改仍未保存。'));
        if (record.fork)
          showError(L('A newer version exists. Saved separately.', '已有更新版本，快照已另存为独立项目。'));
        return;
      }
      saved(record, asCopy);
      if (record.fork)
        showError(
          L(
            'Another tab saved a newer version. Your changes were saved separately in Projects.',
            '其他标签页已更新项目。本次修改已另存为独立项目，请在「项目管理」查看。',
          ),
        );
      else if (!record.selected)
        toast(L('Saved. Open it from Projects next time.', '已保存，请从「项目管理」重新打开。'));
      else toast(L('Project saved in this browser.', '项目已保存到此浏览器。'));
    } catch {
      showError(L('Cannot save locally. Export JSON before leaving.', '本地保存失败，请在离开前导出 JSON。'));
    }
  }

  function libraryPage() {
    try {
      const entries = store.list({ includeTemplates: features.templates });
      damagedTemplates = entries.damagedTemplates;
      return library.render(entries, session.id, session.draftId);
    } catch {
      return `<div class="notice">${L('Storage unavailable. Export JSON from the load analysis page.', '本地存储不可用，请在负载计算页导出 JSON。')}</div>`;
    }
  }
  function storedSnapshot(action, id) {
    if (action === 'recover-snapshot') return store.list({ includeTemplates: false }).recoverable.find((item) => item.key === id);
    const [key, revision] = id.split(':');
    if (action === 'recover-draft')
      return store.list({ includeTemplates: false }).drafts.find((d) => d.id === key && d.revision === revision);
    if (action === 'restore-version') return store.get(key)?.history.find((v) => v.revision === revision);
    const record = store.get(key);
    return revision === undefined || record?.revision === revision ? record : null;
  }
  function unavailableVersion() {
    if (getState().view === 'library') render();
    throw new Error(
      L(
        'This version changed or was removed. Check the refreshed list and choose again.',
        '该版本已更新或删除，请核对刷新后的列表再选择。',
      ),
    );
  }
  function open({ action, id }) {
    dialogs.openStored(() => {
      const item = storedSnapshot(action, id);
      if (!item) return unavailableVersion();
      if (action !== 'open-project') {
        openSession({ ...item.project, name: item.project.name.slice(0, 105) + L(' · Recovered', ' · 恢复副本') });
        return;
      }
      const record = store.select(item.id, item.revision);
      if (!record) return unavailableVersion();
      openSession(structuredClone(record.project), record);
      if (!record.selected)
        toast(L(
          'Project opened. The browser could not remember it. Open it from Projects next time.',
          '项目已打开，但浏览器无法记住本次选择。下次请从「项目管理」重新打开。',
        ));
    });
  }
  function downloadProject({ action, id }) {
    const item = storedSnapshot(action, id);
    if (!item) return unavailableVersion();
    files.download(E.exportProject(item.project), files.projectFileName(item.project.name));
  }
  function removeProject({ id }) {
    const [key, revision] = id.split(':');
    dialogs.ask({
      title: ['Delete saved project?', '删除已保存项目？'],
      message: () => L(
        'This removes the selected saved project and its version history from this browser. Download JSON first if needed.',
        '将从本机删除所选项目及其全部历史版本。需要保留时请先下载 JSON。',
      ),
      async apply() {
        if (!(await store.remove(key, revision)))
          throw new Error(L('Project changed. Refresh the list first.', '项目已更新，请重新打开项目管理。'));
        if (session.id === key) {
          session.open();
          changed();
        }
        render();
      },
    });
  }
  function discardDraft({ id }) {
    const [key, revision] = id.split(':');
    dialogs.remove(['Delete automatic draft?', '删除自动备份草稿？'], () => {
      if (!store.dropDraft(key, revision))
        throw new Error(L('Draft changed. Refresh the list first.', '草稿已更新，请重新打开项目管理。'));
      render();
    });
  }
  return {
    page: libraryPage,
    get damagedTemplates() { return damagedTemplates; },
    actions: {
      save: () => save(),
      'save-copy': () => save(true),
      'open-project': open,
      'download-project': downloadProject,
      'recover-draft': open,
      'recover-snapshot': open,
      'restore-version': open,
      'discard-draft': discardDraft,
      'remove-project': removeProject,
      'recover-raw': ({ id }) => files.download(store.recover(id), 'loadcalc-recovery.json'),
      'recover-template-raw': () => files.download(damagedTemplates, 'loadcalc-templates-original.json'),
    },
  };
};
