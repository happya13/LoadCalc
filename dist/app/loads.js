'use strict';
// Bridge the editable form and the project. A modal draft never mutates the live schedule.
globalThis.LoadCalcLoadActions = function (ui, { getState, dialogs, templates, applyLoad, removeLoad }) {
  const { E, $, L, types, config, uid, toast, errorText, distribution, formValid } = ui;
  const editor = LoadCalcEditor(ui, { $, modal: dialogs.show, errorText, getState });
  function newLoad(builtin) {
    const { defaults } = config;
    const type = builtin ?? 'motor';
    return {
      name: builtin ? L(...types[type]) : '',
      type,
      ...defaults.equipment[type],
      qty: 1,
      demand: defaults.demand,
      step: 1,
      start: type === 'motor' ? defaults.motorStart : 'direct',
    };
  }

  function open({ nodeId, id = '', templateId = '', templateMode = false, templateName, load, builtin } = {}) {
    const { project, view, scope, result } = getState();
    const base = id ? project.loads.find((l) => l.id === id) : load ?? newLoad(builtin);
    if (!base || (templateMode && !templates)) return;
    const reason = distribution.readOnlyReason(base, !!templateId || !!load);
    if (reason) return toast(reason);
    const row = result.rows.find((r) => r.load.id === id);
    const owner = id && project.network ? E.network.owner(project.network, id) : null;
    const scoped = (view === 'loads' || view === 'templates') && !templateMode;
    dialogs.begin({
      kind: 'load', id, templateId, templateMode,
      inactive: !!id && !row,
      kwEdited: !!load, pfEdited: !!load, effEdited: !!load,
      draft: { ...base, step: row?.load.step ?? base.step, nodeId: nodeId ?? owner ?? (scoped ? scope : 'root') },
      templateName: templateName ?? base.name,
    });
    editor.renderLoadModal();
    if (!base.name) $('#load-form')?.elements[templateMode ? 'templateName' : 'name'].focus();
  }

  function submit(form) {
    const state = dialogs.state;
    if (state?.kind !== 'load') return;
    formValid(form);
    const data = E.cleanLoad(editor.read(form));
    if (!editor.confirmSave(form, data)) return;
    if (state.templateMode) {
      const name = new FormData(form).get('templateName').trim();
      return templates.save(state.templateId, name, data);
    }
    const id = state.id || uid();
    const project = distribution.editLoad(data, form.elements.nodeId?.value, id);
    applyLoad(project, id);
  }
  function capture() {
    const form = $('#load-form');
    if (!form) return;
    const state = dialogs.state;
    // Keep values of temporarily disabled inputs when switching languages.
    const raw = Object.fromEntries(new FormData(form));
    state.editorMethod = form.elements.method.value;
    state.draft = {
      ...state.draft,
      ...Object.fromEntries([...form.elements].filter((el) => el.name).map((el) => [el.name, el.value])),
      ...raw,
    };
    state.templateName = raw.templateName ?? state.templateName;
  }
  function remove({ id }) {
    const load = getState().project.loads.find((l) => l.id === id);
    if (!load) return;
    const reason = distribution.readOnlyReason(load);
    if (reason) return toast(reason);
    dialogs.remove(['Delete this load?', '删除此负载？'], () => removeLoad(id));
  }
  const edit = ({ id }) => open({ id });
  return {
    open, editor, submit, capture,
    actions: { 'add-load': () => open(), 'edit-load': edit, 'open-entry': edit, 'delete-load': remove },
  };
};
