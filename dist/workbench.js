'use strict';
// File actions affect a whole project. Workflow buttons only change the current view.
globalThis.LoadCalcWorkbench = function (ui) {
  const { L, esc, icon, btn, wordmark, steps, distribution, devices, features, access } = ui;
  const printButton = () => btn(L('Print / Save PDF', '打印 / 保存 PDF'), 'print', 'download', 'primary');
  const newButton = () => btn(L('New project', '新建项目'), 'new', 'plus');

  function projectActions(view, flow) {
    const actions = [];
    if (view === 'project') actions.push(newButton());
    if (view !== 'library') {
      actions.push(`<details class="project-files"><summary class="btn">${icon('folder')}${L('File', '文件')}${icon('down')}</summary>
        <div class="file-options">
        ${view === 'project' ? '' : newButton()}
        ${btn(L('Import project', '导入项目'), 'import', 'folder')}
        ${features.projects ? btn(L('Export JSON', '导出 JSON'), 'export', 'download') : ''}
        ${features.templates ? btn(L('Backup with templates', '含模板备份'), 'backup', 'grid') : ''}
        </div></details>`);
    }
    actions.push(features.projects
      ? btn(L('Save project', '保存项目'), 'save', 'save', 'save-project')
      : btn(L('Export JSON', '导出 JSON'), 'export', 'download', 'save-project'));
    if (view === 'project') actions.push(btn(L('Next · ', '下一步 · ') + flow[1][1], 'next', 'arrow', 'primary'));
    if (view === 'report') actions.push(printButton());
    return `<div class="actions project-actions">${actions.join('')}</div>`;
  }

  function navLabel(title, short) {
    return short ? `<span class="wide-label">${esc(title)}</span><span class="compact-label">${esc(short)}</span>` : esc(title);
  }
  function header(nav, current, lang) {
    const links = nav.map(([id, title, short]) => {
      const active = id === current ? 'class="active" aria-current="page"' : '';
      return `<button data-view="${id}" ${id === 'project' ? 'data-resume' : ''} aria-label="${esc(title)}" ${active}>${navLabel(title, short)}</button>`;
    });
    const languages = ['en', 'zh'].map((id) =>
      `<button data-lang="${id}" class="${lang === id ? 'active' : ''}" aria-pressed="${id === lang}">${id === 'en' ? 'EN' : '中文'}</button>`,
    );
    return `<header class="brand-header">${wordmark()}
      <nav aria-label="${L('Main navigation', '主导航')}">${links.join('')}</nav>
      <div class="language-switch">${languages.join('<span>/</span>')}</div>
    </header>`;
  }

  function saveStatus(dirty, demo, backup) {
    if (!features.projects) return L('Session only · Export JSON to keep changes', '仅本次会话 · 请导出 JSON 留存');
    if (!dirty) return demo ? L('Sample project', '示例项目') : L('Saved in this browser', '已保存到此浏览器');
    if (backup === 'saved') return L('Unsaved · draft backed up', '未保存 · 草稿已备份');
    if (backup === 'failed') return L('Unsaved · draft not backed up', '未保存 · 草稿未备份');
    return L('Unsaved changes', '有未保存的更改');
  }

  function projectStatus({ project, dirty, demo, backup, showModes }) {
    return `<div class="project-strip">
      <div><h2>${esc(project.name)}</h2><span class="project-code">${esc(project.code)}</span></div>
      <span><span class="supply-line">${esc(ui.systemLine())}</span>${showModes ? '' : ` · ${esc(distribution.current())}`}
        <i class="dirty-dot ${dirty ? 'unsaved' : ''}"></i><span class="save-state" role="status">${saveStatus(dirty, demo, backup)}</span></span>
    </div>`;
  }

  function workflow(flow, index) {
    const short = { project: 'Project', loads: 'Loads', sequence: 'Starts', results: 'Analysis', report: 'Report' };
    const buttons = flow.map(([id, title], i) => {
      const current = i === index ? 'class="active" aria-current="step"' : '';
      return `<button data-view="${id}" ${current}>
        <span>${String(i + 1).padStart(2, '0')}</span><b>${navLabel(title, L(short[id], ''))}</b></button>`;
    });
    return `<nav class="workflow" aria-label="${L('Analysis steps', '计算步骤')}">${buttons.join('')}</nav>`;
  }

  function footer(flow, index) {
    const actions = [];
    if (index > 0) actions.push(btn(L('← Back', '← 上一步'), 'back'));
    if (flow[index][0] === 'results') {
      if (features.simulation) actions.push(`<button class="btn" data-view="simulation">${L('Load profiles', '时序仿真')}</button>`);
      actions.push(devices.links());
    }
    const next = flow[index + 1];
    if (next) actions.push(btn(L('Next', '下一步') + ' · ' + next[1], 'next', 'arrow', 'primary'));
    else if (flow[index][0] === 'report') actions.push(printButton());
    return `<div class="workflow-footer"><div class="actions">${actions.join('')}</div></div>`;
  }

  function frame(state, content) {
    const { view, lang, project, resume, review } = state;
    const flow = steps();
    const index = flow.findIndex(([id]) => id === view);
    const inFlow = index >= 0;
    const nav = [
      ['project', L('Load analysis', '负载计算'), L('Loads', '计算')],
      ['network', distribution.title(), L('Distribution', '配电')],
      ['simulation', L('Load profiles', '时序仿真'), L('Profiles', '时序')],
      ...devices.nav(),
      ['library', L('Projects', '项目管理'), L('Projects', '项目')],
      ['templates', L('Templates', '负载模板'), L('Templates', '模板')],
      ['guide', L('Guide', '计算说明'), L('Guide', '帮助')],
    ].filter(([id]) => access.view(id));
    const current = inFlow ? 'project' : view;
    const title = inFlow ? flow[index][1] : nav.find(([id]) => id === view)[1];
    const showModes = features.distribution &&
      (view === 'network' || view === 'simulation' || (project.network && (inFlow || devices.has(view))));
    const returnTo = flow.find(([id]) => id === resume) ?? flow[0];
    return `${header(nav, current, lang)}
      <main class="workbench">
        <div class="heading">${projectStatus({ ...state, showModes })}${projectActions(view, flow)}</div>
        ${inFlow ? workflow(flow, index) : `<div class="tool-context"><h1>${esc(title)}</h1>
          <button data-view="${returnTo[0]}">← ${L('Back to ', '返回')}${returnTo[1]}</button></div>`}
        ${showModes ? distribution.bar(view) : ''}
        ${state.retained ? `<p class="cycle-alert" role="status">${esc(state.retained)}</p>` : ''}
        ${features.simulation && review && view !== 'simulation' ? `<button class="cycle-alert" data-view="simulation">${L('Independent cycles unchanged · Review inputs →', '独立周期仍沿用原值 · 前往复核 →')}</button>` : ''}
        <div id="page-error" class="inline-error" role="alert" hidden></div>
        <div id="page" tabindex="-1" aria-label="${esc(title)}">${content}</div>
        ${inFlow ? footer(flow, index) : ''}
      </main>
      <footer class="site-footer">${wordmark()}</footer>`;
  }
  return { frame, saveStatus };
};
