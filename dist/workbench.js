'use strict';
// Page frame only. Project edits and navigation stay in the application controller.
globalThis.LoadCalcWorkbench = function (ui) {
  const { L, esc, icon, btn, wordmark, steps, systemLine, distribution, devices } = ui;
  const printButton = () => btn(L('Print / Save PDF', '打印 / 保存 PDF'), 'print', 'download', 'primary');

  function projectActions(view) {
    const actions = [];
    if (view === 'project') actions.push(btn(L('New project', '新建项目'), 'new', 'plus'));
    actions.push(
      btn(L('Import', '导入项目'), 'import', 'folder'),
      btn(L('Save project', '保存项目'), 'save', 'save'),
      btn(L('Export JSON', '导出 JSON'), 'export', 'download'),
    );
    if (view === 'project') actions.push(btn(L('Backup with templates', '含模板备份'), 'backup'));
    if (view === 'report') actions.push(printButton());
    return `<div class="actions">${actions.join('')}</div>`;
  }

  function header(nav, current, lang) {
    const links = nav.map(
      ([id, title]) =>
        `<button data-view="${id}" class="${id === current ? 'active' : ''}">${title}</button>`,
    );
    const languages = ['en', 'zh'].map(
      (id) =>
        `<button data-lang="${id}" class="${lang === id ? 'active' : ''}" aria-pressed="${lang === id}">${id === 'en' ? 'EN' : '中文'}</button>`,
    );
    return `<header class="brand-header">${wordmark()}
      <nav aria-label="${L('Main navigation', '主导航')}">${links.join('')}</nav>
      <div class="language-switch" role="group" aria-label="Language / 语言">${languages.join('<span>/</span>')}</div>
    </header>`;
  }

  function projectStatus({ project, dirty, demo }) {
    const status = dirty ? L('Unsaved', '未保存') : demo ? L('Demo', '示例项目') : L('Saved', '已保存');
    return `<div class="project-strip">
      <div>${icon('folder')}<h2>${esc(project.name)}</h2><span>${esc(project.code)}</span></div>
      <span>${systemLine()} <i class="dirty-dot ${dirty ? 'unsaved' : ''}"></i> ${status}</span>
    </div>`;
  }

  function workflow(flow, index) {
    const buttons = flow.map(([id, title], i) => {
      const state = i === index ? 'active' : i < index ? 'past' : '';
      const number = i < index ? '✓' : String(i + 1).padStart(2, '0');
      return `<button data-view="${id}" class="${state}" ${i === index ? 'aria-current="step"' : ''}>
        <span>${number}</span><b>${title}</b></button>`;
    });
    return `<nav class="workflow" aria-label="${L('Analysis steps', '计算步骤')}">${buttons.join('')}</nav>`;
  }

  function footer(flow, index) {
    const actions = [];
    if (index > 0) actions.push(btn(L('← Back', '← 上一步'), 'back'));
    if (flow[index][0] === 'results') {
      actions.push(`<button class="btn" data-view="simulation">${L('Load profiles', '时序仿真')}</button>`);
      actions.push(devices.links());
    }
    const next = flow[index + 1];
    actions.push(
      next ? btn(L('Next', '下一步') + ' · ' + next[1], 'next', 'arrow', 'primary') : printButton(),
    );
    return `<div class="workflow-footer"><div class="actions">${actions.join('')}</div></div>`;
  }

  return function frame(state, content) {
    const { view, lang, project } = state;
    const flow = steps();
    const index = flow.findIndex(([id]) => id === view);
    const inFlow = index >= 0;
    const nav = [
      ['project', L('LOAD ANALYSIS', '负载计算')],
      ['network', distribution.title()],
      ['simulation', L('LOAD PROFILES', '时序仿真'), L('Time-series load simulation', '时序负载仿真')],
      ...devices.nav(),
      ['library', L('PROJECTS', '项目管理'), L('Projects', '项目管理')],
      ['templates', L('MY TEMPLATES', '我的模板'), L('Custom load templates', '自定义负载模板')],
      ['guide', L('CALCULATION GUIDE', '计算说明'), L('Calculation guide', '计算说明')],
    ];
    const current = inFlow ? 'project' : view;
    const [, name, heading = name] = nav.find(([id]) => id === current);
    const showActions = inFlow || view === 'network' || view === 'simulation';
    const showModes = view === 'network' || view === 'simulation' || (project.network && (inFlow || devices.has(view)));
    return `${header(nav, current, lang)}
      <main class="workbench">
        <div class="heading">${inFlow ? projectStatus(state) : `<h2>${heading}</h2>`}${showActions ? projectActions(view) : ''}</div>
        ${inFlow ? workflow(flow, index) : ''}
        ${view === 'simulation' ? projectStatus(state) : ''}
        ${showModes ? distribution.bar(view) : ''}
        <div id="page-error" class="inline-error" role="alert" hidden></div>
        <div id="page">${content}</div>
        ${inFlow ? footer(flow, index) : ''}
      </main>
      <footer class="site-footer">${wordmark()}</footer>`;
  };
};
