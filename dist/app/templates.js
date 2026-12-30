'use strict';
// Only successful store writes replace the local working copy.
globalThis.LoadCalcTemplateActions = function (ui, {
  store, getState, workspace, dialogs, openLoad, render, applyConditions,
}) {
  const { L, btn, uid, toast, errorText, distribution } = ui;
  let templates = [];
  if (store) {
    try {
      templates = store.templates();
    } catch (error) {
      setTimeout(() => toast(errorText(error)), 500);
    }
  }
  async function replace(next) {
    templates = await store.saveTemplates(next);
  }
  function lookup(id) {
    const item = templates.find((t) => t.id === id);
    if (!item) throw new Error(L('Template no longer available.', '模板已不可用，请刷新后重试。'));
    return item;
  }
  function save(templateId, name, data) {
    const entry = { id: templateId || uid(), name, load: { ...data, id: uid(), step: 1 } };
    const next = templateId
      ? templates.map((t) => (t.id === templateId ? entry : t))
      : [...templates, entry];
    return dialogs.write(async () => {
      await replace(next);
      dialogs.close();
      render();
      toast(L('Template saved. It is available after reopening the browser.', '模板已保存，重新打开浏览器后仍可使用。'));
    });
  }
  function remove({ id }) {
    const reason = distribution.readOnlyReason(lookup(id).load, true);
    if (reason) return toast(reason);
    dialogs.remove(['Delete this template?', '删除此模板？'], async () => {
      await replace(templates.filter((item) => item.id !== id));
      render();
    });
  }
  function importLibrary(incoming, original) {
    const restoring = original != null;
    dialogs.ask({
      title: restoring ? ['Replace unreadable templates?', '替换无法读取的模板库？'] : ['Replace template library?', '替换本地模板库？'],
      message: () => restoring
        ? L(
            `Replace the unreadable library with ${incoming.length} templates? This cannot be undone. Download the original data first. The current project will stay unchanged.`,
            `用备份中的 ${incoming.length} 个模板替换无法读取的模板库？此操作无法撤销，请先下载原始数据。当前项目保持不变。`,
          )
        : L(
            `Replace ${templates.length} local templates with ${incoming.length} imported templates? Export your library first to keep it.`,
            `用导入的 ${incoming.length} 个模板替换本地 ${templates.length} 个模板。需要保留原模板时请先导出。`,
          ),
      async apply() {
        if (restoring) {
          templates = await store.restoreTemplates(incoming, original);
          toast(L('Template library restored.', '模板库已恢复。'));
        } else await replace(incoming);
        render();
      },
    });
  }
  function templateDialog() {
    dialogs.begin({ kind: 'templates' });
    dialogs.show(
      L('Choose a load template', '选择负载模板'),
      `<div class="modal-body">
        <div class="template-toolbar">${btn(L('Create your own template', '创建自定义模板'), 'create-template', 'plus', 'primary')}</div>
        ${templates.length ? `<h3 class="section-label">${L('SAVED TEMPLATES', '已保存模板')}</h3>
        <div class="template-cards modal-template-cards">${workspace().templateCards()}</div>` : ''}
        ${workspace().quickTemplates()}</div>`,
    );
  }
  return {
    get items() { return templates; },
    save, replace, importLibrary, templateDialog,
    current: () => store.currentTemplates(),
    actions: {
      templates() {
        if (applyConditions()) templateDialog();
      },
      'create-template': () => openLoad({ templateMode: true }),
      'edit-template'({ id }) {
        const { name, load } = lookup(id);
        openLoad({ templateMode: true, templateId: id, load, templateName: name });
      },
      'template-from-load'({ id }) {
        const load = getState().project.loads.find((l) => l.id === id);
        const reason = distribution.readOnlyReason(load);
        if (reason) return toast(reason);
        if (load) openLoad({ templateMode: true, load });
      },
      'delete-template': remove,
      'use-template': ({ id }) => openLoad({ load: { ...lookup(id).load, step: 1 } }),
      'builtin-template': ({ type }) => openLoad({ builtin: type }),
    },
  };
};
