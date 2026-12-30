'use strict';
// A chosen file or example is parsed into a private snapshot. Only confirmation can apply it.
globalThis.LoadCalcFileActions = function (ui, {
  getState, dialogs, files, templates, projects, applyConditions, openSession, importParameters,
}) {
  const { E, $, L, features, config, toast, showError, errorText } = ui;
  const { download, readFile, projectFileName } = files;
  let request = 0;
  let exampleRequest;
  function cancel() {
    exampleRequest?.abort();
    exampleRequest = null;
    return ++request;
  }
  function downloadBackup(file, name) {
    download(file, name);
    if (file.templates) {
      const count = file.templates.length;
      toast(L(`Templates in this download: ${count}.`, `本次下载包含 ${count} 个模板。`));
    }
  }
  function exportProject(full = false) {
    if (!applyConditions()) return;
    const { project } = getState();
    downloadBackup(
      E.exportProject(project, full ? templates.current() : undefined),
      projectFileName(project.name, full),
    );
  }
  const openNotice = () => !features.projects
    ? L('This replaces the current session. Export JSON first to keep your edits.',
        '将替换当前会话，如需保留修改请先导出 JSON。')
    : L(
      'Opens a separate project. The app will try to back up unsaved changes as a local draft first.',
      '将打开独立项目。切换前会先尝试将未保存的修改备份为本地草稿。',
    );
  function templateChoice(count) {
    if (!count) return '';
    if (!templates) return `<p>${L(
      'Only the project will be imported. Keep the original backup for its templates.',
      '仅导入项目。请保留原始备份，以便在启用模板后恢复模板库。',
    )}</p>`;
    const current = templates.items.length;
    // Only a live confirmation can carry a choice across languages or backup retries.
    const checked = $('#modal').open ? $('#import-templates')?.checked : !current;
    return `<label><input id="import-templates" type="checkbox" ${checked ? 'checked' : ''}> ${L(
      `Replace local templates (${current}) with the file's templates (${count})`,
      `用文件中的 ${count} 个模板替换本地模板（现有 ${current} 个）`,
    )}</label>`;
  }
  function confirmImport(data, target = 'project') {
    const count = data.templates?.length;
    dialogs.ask({
      title: ['Import project?', '导入项目？'],
      message: openNotice,
      backup: true,
      fields: () => templateChoice(count),
      async apply() {
        if (templates && count && $('#import-templates')?.checked) await templates.replace(data.templates);
        openSession(data.project, null, target);
      },
    });
  }

  const examples = {
    'time-example': ['simulation', 'time-example.json'],
    'quality-example': ['network', 'load-quality-example.json'],
    'network-example': ['network', 'load-network-example.json'],
  };
  async function openExample({ action }) {
    const [target, file] = examples[action];
    const token = cancel();
    const controller = new AbortController();
    exampleRequest = controller;
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(file, { signal: controller.signal });
      if (!response.ok) throw new Error('Example unavailable');
      const data = await response.json();
      if (token !== request || getState().view !== target || dialogs.state) return;
      confirmImport(E.readProject(data), target);
    } catch {
      if (token === request)
        showError(L('Cannot load the example. Check the site files and retry.', '无法加载示例，请检查站点文件后重试。'));
    } finally {
      clearTimeout(timer);
      if (exampleRequest === controller) exampleRequest = null;
    }
  }

  function choose(mode) {
    cancel();
    const input = $('#file-input');
    input.dataset.mode = mode;
    input.value = '';
    input.click();
  }
  async function read(input) {
    if (!input.files[0]) return;
    const token = cancel();
    const mode = input.dataset.mode;
    const restoring = mode === 'restore-templates';
    if (restoring && (!templates || projects?.damagedTemplates == null)) return;
    try {
      const file = await readFile(input.files[0], restoring ? 'import-templates' : mode);
      if (token !== request) return;
      if (file.kind === 'parameters') {
        if (features.distribution) importParameters(file.data);
      } else if (file.kind === 'template-import') {
        if (!templates) return toast(L('Enable templates to open this file.', '请在启用模板的版本中打开此文件。'));
        templates.importLibrary(file.data.templates, restoring ? projects.damagedTemplates : null);
      } else confirmImport(file.data);
    } catch (error) {
      if (token === request) toast(errorText(error));
    }
  }
  return {
    cancel, choose, read,
    actions: {
      new: () => dialogs.ask({
        title: ['Start a new project?', '新建项目？'],
        message: openNotice,
        backup: true,
        apply: () => openSession(config.defaults.newProject(L('Untitled project', '未命名项目'))),
      }),
      import: () => choose('import'),
      export: () => exportProject(),
      backup: () => exportProject(true),
      'restore-templates': () => choose('restore-templates'),
      'import-templates': () => choose('import-templates'),
      'export-templates': () => downloadBackup(E.exportTemplates(templates.current()), 'loadcalc-templates.json'),
      'network-example': openExample,
      'quality-example': openExample,
      'time-example': openExample,
    },
  };
};
