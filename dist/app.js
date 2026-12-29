(() => {
  'use strict';
  const edition = LoadCalcEdition;
  const storageKey = (key) => edition.storagePrefix + '-' + key;
  // Prefer current data. Never overwrite or remove the previous installation's records.
  function storedValue(key) {
    return (
      localStorage.getItem(storageKey(key)) ?? localStorage.getItem(edition.legacyStoragePrefix + '-' + key)
    );
  }
  const E = LoadCalc,
    $ = (s) => document.querySelector(s),
    esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  let lang = globalThis.navigator?.language?.startsWith('en') ? 'en' : 'zh';
  try {
    const saved = storedValue('language');
    if (['zh', 'en'].includes(saved)) lang = saved;
  } catch {}
  const L = (en, zh) => (lang === 'zh' ? zh : en);
  const fmt = (n, d = 1) =>
    Number(n).toLocaleString(
      lang === 'zh' ? 'zh-CN' : 'en-US',
      n > 0 && n < 10 ** -d ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: d },
    );
  const labels = LoadCalcLabels({ E, L, esc, edition });
  const { label, types, steps } = labels;
  const { icon, btn, input, textInput, select, formValid } = LoadCalcControls({ E, L, esc, label });
  // Local IDs also work on HTTP intranets where randomUUID is unavailable.
  const uid = () => crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');

  let demo = true,
    project = E.defaults(),
    templates = [],
    view = 'project',
    fullReport = false,
    query = '',
    scope = 'root',
    modalState = null,
    conditionDraft = null,
    pendingImport = null,
    damagedTemplates = null,
    importRequest = 0,
    exampleRequest,
    toastTimer;
  if (lang === 'zh') {
    project.name = '工业园区备用供电 · 示例';
    project.location = '中国上海';
    const names = ['应急照明', '办公及控制系统', '消防泵', '通风风机', 'UPS 电源'];
    project.loads.forEach((l, i) => {
      l.name = names[i];
    });
  }
  const library = LoadCalcLibrary({
    L,
    esc,
    btn,
    fmt,
    getLang: () => lang,
    historyLimit: LoadCalcStore.historyLimit,
  });
  let store, initial;
  try {
    store = LoadCalcStore.create(localStorage, edition, uid);
    initial = store.active();
    if (initial) {
      project = structuredClone(initial.project);
      demo = false;
    }
  } catch {
    setTimeout(
      () =>
        toast(
          L(
            'Cannot open the last project. Check Projects for recovery.',
            '上次项目无法打开，请进入「项目管理」检查原始数据。',
          ),
        ),
      250,
    );
  }
  try {
    templates = store.templates();
  } catch (error) {
    setTimeout(() => toast(errorText(error)), 500);
  }
  let result;
  function errorText(e) {
    if (e.field === 'timeSeries') return simulation.message(e);
    if (!store && !(e instanceof E.ValidationError))
      return L('Local storage unavailable. Export JSON.', '本地存储不可用，请导出 JSON。');
    if (e.code === 'templateDamaged')
      return L(
        'Cannot read the template library. Open Projects → Data recovery. You can still export the project alone.',
        '模板库无法读取，请进入「项目管理 → 数据恢复」。仍可单独导出项目 JSON。',
      );
    if (e.code === 'templateConflict')
      return L(
        'The template library changed or is unreadable. Reload before saving.',
        '模板已更改或无法读取，请重新加载后再保存。',
      );
    if (e.name === 'QuotaExceededError' || e.name === 'SecurityError')
      return L('Storage unavailable. Export JSON.', '本地存储不可用，请导出 JSON。');
    if (e instanceof E.ValidationError) {
      if (labels.motorError(e)) return labels.motorError(e);
      const f = label(e.field);
      const planErrors = {
        missingPlan: ['Missing starting plan.', '工况缺少启动计划。'],
        emptyStep: ['Empty step in starting plan.', '工况启动计划含空步骤。'],
        unknownStepLoad: ['Unknown load in starting plan.', '工况启动计划引用了不存在的负载。'],
        inactiveStepLoad: ['Inactive load in starting plan.', '工况启动计划含停用负载。'],
        duplicateStepLoad: ['Duplicate load in starting plan.', '工况启动计划重复引用了负载。'],
        missingStepLoad: ['Active load missing from starting plan.', '工况启动计划遗漏了投入负载。'],
      };
      if (Object.hasOwn(planErrors, e.code)) return L(...planErrors[e.code]);
      if (e.code === 'motorBasis')
        return L(
          'Use the operating point only for motors. Remove any additional load factors.',
          '工作点法仅适用于电机，请移除额外的负载系数。',
        );
      if (e.code === 'inconsistent')
        return e.field === 'phase'
          ? L(
              'Clear L1/L2/L3 assignments before switching to a single-phase supply.',
              '请先将已指定相别的负载改为跟随供电，再切换为单相。',
            )
          : L(
              'True PF × √(1 + THDi²) exceeds 1. Verify PF and THDi.',
              '真实 PF × √(1 + THDi²) 超过 1，请核对 PF 定义及 THDi。',
            );
      if (e.field === 'pfBasis') return L('True PF requires THDi.', '选择真实功率因数时须填写 THDi。');
      if (e.field === 'id' && e.code === 'text' && e.max === 256)
        return L(
          'Use a nonblank load ID of up to 256 characters, without line breaks or NUL.',
          '负载内部编号须为非空文本，最多 256 个字符，不可含换行或空字符。',
        );
      if (e.code === 'range' || e.code === 'integer')
        return L(
          `${f}: enter ${e.code === 'integer' ? 'an integer' : 'a number'} from ${e.min} to ${e.max}.`,
          `${f}：请输入 ${e.min} 到 ${e.max} 的${e.code === 'integer' ? '整数' : '数值'}。`,
        );
      if (e.code === 'version')
        return L(
          'Unsupported project version. Use a compatible LoadCalc version.',
          '项目版本不受支持，请使用兼容的 LoadCalc 版本。',
        );
      if (e.code === 'text')
        return L(`${f}: enter 1–${e.max} characters.`, `${f}：请输入 1–${e.max} 个字符。`);
      if (e.code === 'count')
        return L(`${f}: allowed count is ${e.min}–${e.max}.`, `${f}：数量应为 ${e.min}–${e.max}。`);
      if (e.code === 'duplicate') return L(`${f} must be unique.`, `${f} 不得重复。`);
      return L(`Please check ${f}.`, `请检查${f}。`);
    }
    return e.message || L('Unable to complete this action.', '无法完成此操作。');
  }
  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000);
  }
  async function persistTemplates(next) {
    templates = await store.saveTemplates(next);
  }
  const session = LoadCalcSession.create({
    store,
    initial,
    uid,
    locks: globalThis.navigator?.locks,
    readDraft() {
      const form = $('#conditions-form');
      return form ? readConditions(form) : project;
    },
    onBackupError(error) {
      if (error instanceof E.ValidationError) return false;
      toast(
        L('Draft backup failed. Export JSON to keep your work.', '自动备份失败，请导出 JSON 保留当前项目。'),
      );
      return true;
    },
  });
  function changed() {
    trials.reset();
    project.version = E.versionOf(project);
    session.changed();
  }
  function backupCurrent() {
    if (session.dirty && !session.backup())
      throw new Error(
        L(
          'Unable to back up changes. Check values and storage first.',
          '无法备份当前修改，请检查输入及本地存储。',
        ),
      );
  }
  function leaveCurrent(beforeSwitch) {
    backupCurrent();
    openSession(beforeSwitch?.());
  }
  function openSession(record) {
    session.open(record);
    trials.reset();
    conditionDraft = null;
    query = '';
    scope = 'root';
    distribution.showTree();
    devices.reset();
    simulation.reset();
    view = 'project';
    demo = false;
  }
  async function save(asCopy = false) {
    if (!applyConditions()) return;
    try {
      const snapshot = E.normalize(project);
      if (asCopy) snapshot.name = snapshot.name.slice(0, 105) + L(' · Copy', ' · 副本');
      const { status, record } = await session.save(snapshot, asCopy);
      if (status === 'busy' || status === 'detached') return;
      if (status === 'edited' ? !asCopy && record.fork : asCopy || record.fork) {
        simulation.reset();
        if (status === 'edited' && view === 'simulation') render();
      }
      if (status === 'edited') {
        toast(L('Snapshot saved. Newer edits are still unsaved.', '快照已保存，后续修改仍未保存。'));
        if (record.fork)
          showError(L('A newer version exists. Saved separately.', '已有更新版本，快照已另存为独立项目。'));
        return;
      }
      demo = false;
      project = structuredClone(record.project);
      if (asCopy) view = 'project';
      render();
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
      const entries = store.list();
      damagedTemplates = entries.damagedTemplates;
      return library.render(entries, session.id, session.draftId);
    } catch {
      return `<div class="notice">${L('Storage unavailable. Export JSON from the load analysis page.', '本地存储不可用，请在负载计算页导出 JSON。')}</div>`;
    }
  }
  function storedSnapshot(action, id) {
    if (action === 'recover-snapshot') return store.list().recoverable.find((item) => item.key === id);
    const [key, revision] = id.split(':');
    if (action === 'recover-draft')
      return store.list().drafts.find((d) => d.id === key && d.revision === revision);
    if (action === 'restore-version') return store.get(key)?.history.find((v) => v.revision === revision);
    return store.get(key);
  }
  function openStored(action, id) {
    const item = storedSnapshot(action, id);
    if (!item)
      throw new Error(L('Version unavailable. Reopen Projects.', '该版本已不可用，请重新打开项目管理。'));
    if (action === 'download-project')
      return download(E.exportProject(item.project), 'loadcalc-project.json');
    const opening = action === 'open-project';
    let opened = null;
    leaveCurrent(() => {
      if (opening) opened = store.select(item.id);
      return opened;
    });
    project = opened
      ? structuredClone(opened.project)
      : {
          ...item.project,
          name: item.project.name.slice(0, 105) + L(' · Recovered', ' · 恢复副本'),
        };
    if (!opening) changed();
    render();
    if (opened && !opened.selected)
      toast(
        L(
          'Project opened. The browser could not remember it. Open it from Projects next time.',
          '项目已打开，但浏览器无法记住本次选择。下次请从「项目管理」重新打开。',
        ),
      );
  }
  const { download, readFile } = LoadCalcFiles(E, L, (message) => window.confirm(message));
  function downloadBackup(file, name) {
    download(file, name);
    if (file.templates) {
      const count = file.templates.length;
      toast(L(`Templates in this download: ${count}.`, `本次下载包含 ${count} 个模板。`));
    }
  }
  function exportProject(full = false) {
    if (!applyConditions()) return;
    downloadBackup(
      E.exportProject(project, full ? store.currentTemplates() : undefined),
      project.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 70) + (full ? '-backup.json' : '.json'),
    );
  }
  const phasesName = () => (project.phases === 3 ? L('Three-phase', '三相') : L('Single-phase', '单相'));
  const dutyOptions = () => [
    ['general', L('General supply', '一般供电')],
    ['prime', L('Primary supply', '常用供电')],
    ['standby', L('Backup supply', '备用供电')],
  ];
  const systemLine = () => `${phasesName()} · ${project.voltage} V · ${project.frequency} Hz`;
  const reportTitle = () => L('Electrical Load Report', '电力系统负载报告');
  const devices = LoadCalcDevices.create(edition.devices, { L, esc, fmt, select });
  const ui = {
    E,
    L,
    esc,
    fmt,
    icon,
    btn,
    select,
    input,
    textInput,
    dutyOptions,
    reportTitle,
    systemLine,
    devices,
    ...labels,
  };
  const distribution = LoadCalcDistribution(ui, {
    state: () => ({ project, result, modalState, scope }),
    loadBasis: (l) => workspace().loadBasis(l),
    modal,
    closeModal,
    uid,
    download,
    openLoad,
    refreshTab() {
      $('#page').innerHTML = distribution.page();
      $('#page .net-config .primary')?.focus({ preventScroll: true });
    },
    commit(network, context) {
      const next = { ...project, network };
      project = E.normalize({ ...next, version: E.versionOf(next) });
      const { action, id, target, moved } = context;
      if (action === 'move') followLoad(id);
      else if (
        action === 'attach' ||
        (action === 'child' && view === 'loads') ||
        (action === 'remove-node' && scope === id)
      ) {
        scope = action === 'attach' ? id : target;
        query = '';
      }
      changed();
      render();
      if (action === 'move') revealEntry(id);
      if (action === 'attach') {
        revealEntry(moved[0]);
        toast(
          L(
            `Moved ${moved.length} entries. Totals recalculated.`,
            `已移入 ${moved.length} 项负载，已重新汇总。`,
          ),
        );
      }
    },
  });
  ui.distribution = distribution;
  ui.engineering = LoadCalcEngineering(ui);
  const simulation = LoadCalcSimulation(ui, {
    state: () => ({ project, result }),
    modal,
    closeModal,
    toast,
    download,
    edit(draft) {
      modalState = { kind: 'simulation', draft };
      simulation.dialog(draft);
    },
    commit(config) {
      const next = { ...project };
      if (config) next.timeSeries = config;
      else delete next.timeSeries;
      project = E.normalize({ ...next, version: E.versionOf(next) });
      changed();
      closeModal();
      render();
    },
  });
  const editor = LoadCalcEditor(ui, {
    $,
    modal,
    getState: () => ({ project, modalState }),
  });
  const workspace = () => LoadCalcWorkspace({ project, conditionDraft, result, templates, query }, ui);
  const frame = LoadCalcWorkbench(ui);
  let calculationKey, reportData;
  // Navigation, language and report format changes do not change the electrical inputs.
  function refreshResult(input) {
    const key = JSON.stringify(input);
    if (key === calculationKey) return;
    result = input === project ? E.calculate(input) : E.previewCalculate(input);
    calculationKey = key;
    reportData = null;
  }
  function calculationInput() {
    if (view !== 'project' || !conditionDraft) return project;
    const voltage = Number(conditionDraft.voltage);
    const phases = Number(conditionDraft.phases);
    if (phases === 1 && project.loads.some((l) => l.phase || l.motorPoint?.ratedClass || l.motorPoint?.lineResistance))
      return project;
    if (voltage >= E.fields.voltage.min && voltage <= E.fields.voltage.max)
      return { ...project, voltage, phases };
    return project;
  }
  function cancelImport() {
    exampleRequest?.abort();
    exampleRequest = null;
    return ++importRequest;
  }
  function render() {
    cancelImport();
    stopDrag();
    simulation.stop();
    refreshResult(calculationInput());
    simulation.checkContext();
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title =
      view === 'report'
        ? edition.name + ' · ' + project.name + ' · ' + reportTitle()
        : edition.name + ' | ' + L('Electrical Load Analysis', '电力系统负载计算');
    $('#app').innerHTML = frame({ view, lang, project, dirty: session.dirty, demo }, page());
    if (view === 'simulation') simulation.mount();
    if (devices.has(view))
      devices.mount(view, $('#screening'), { project, load: result, systemLine: systemLine() });
  }
  const trials = LoadCalcTrials.create(E, () => updateTrials());
  function report(parts) {
    if (view === 'report' || view === 'results') reportData ??= LoadCalcReportData.build(project, result);
    return LoadCalcReport({ project, result, view, lang, fullReport, trials, data: reportData }, ui, parts);
  }
  function updateTrials(immediate = false) {
    const pending = $('#trial-pending');
    if (pending) pending.outerHTML = report(workspace()).trialSection(immediate);
  }
  // Browser menu and Ctrl+P must include the trials even if the worker is still busy.
  window.addEventListener('beforeprint', () => {
    if (view === 'report' && fullReport) updateTrials(true);
  });
  function page() {
    if (devices.has(view)) return devices.page();
    const parts = workspace();
    const routes = {
      network: distribution.page,
      project: parts.projectPage,
      loads: parts.loadsPage,
      sequence: parts.sequencePage,
      simulation: simulation.page,
      results: () => report(parts).resultsPage(),
      report: () => report(parts).reportPage(),
      guide: () => report(parts).guidePage(),
      templates: parts.templatesPage,
      library: libraryPage,
    };
    return routes[view]();
  }
  function rawForm(form) {
    return Object.fromEntries(new FormData(form));
  }
  function captureConditions() {
    const f = $('#conditions-form');
    if (!f) return;
    conditionDraft = { ...project, ...rawForm(f) };
  }
  function showError(message) {
    const el = $('#page-error');
    if (el) {
      el.hidden = false;
      el.textContent = message;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else toast(message);
  }
  function readConditions(form) {
    const next = { ...project, ...rawForm(form) };
    for (const k of [...E.siteKeys, 'phases'])
      next[k] = next[k] === '' ? (k === 'voltageDip' ? null : NaN) : Number(next[k]);
    return E.validate(next);
  }
  function applyConditions() {
    const f = $('#conditions-form');
    if (!f) return true;
    try {
      formValid(f);
      const next = readConditions(f);
      if (JSON.stringify(next) !== JSON.stringify(project)) {
        project = next;
        changed();
      }
      conditionDraft = null;
      return true;
    } catch (e) {
      showError(errorText(e));
      return false;
    }
  }
  // Selection and search are view preferences only. Never filter the project used for calculation.
  function followLoad(id) {
    const current = project.loads.find((l) => l.id === id);
    const owner = project.network ? E.network.owner(project.network, id) : 'root';
    const path = [];
    for (
      let g = result.levels.find((g) => g.id === owner);
      g;
      g = result.levels.find((n) => n.id === g.parent)
    )
      path.push(g);
    if (!path.some((g) => g.id === scope)) scope = owner;
    const term = query.trim().toLowerCase();
    if (
      term &&
      ![current.name, current.itemCode, current.zone, ...path.map((g) => g.name)].some((s) =>
        s?.toLowerCase().includes(term),
      )
    )
      query = '';
  }
  function revealEntry(id) {
    const entry = Array.from(document.querySelectorAll('[data-entry],[data-leaf]')).find(
      (el) => (el.dataset.entry ?? el.dataset.leaf) === id,
    );
    if (entry) {
      entry.classList.add('entry-updated');
      entry.scrollIntoView({ block: 'nearest' });
    }
  }
  function showScope(id) {
    scope = id;
    query = '';
    if (view === 'loads') {
      $('.linked-schedule').innerHTML = workspace().linkedSchedule();
      const button = $('.scope-list [aria-pressed=true]');
      if (button && button.offsetWidth) {
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: 'nearest' });
      } else $('#f-loadScope')?.focus({ preventScroll: true });
    } else go('loads');
  }
  function go(target, locate = false) {
    if (!applyConditions()) return;
    try {
      if (steps().some((s) => s[0] === target)) E.validateStage(project, target);
      if (target === 'library') session.backup();
      view = target;
      render();
      if (locate) {
        const node = $('.net-branch[aria-current=true]');
        node?.focus({ preventScroll: true });
        node?.scrollIntoView({ block: 'center' });
      } else window.scrollTo({ top: 0 });
    } catch (e) {
      if (e.code === 'emptyLoads') {
        view = 'loads';
        render();
        showError(L('Add at least one valid load before continuing.', '请先添加至少一项有效负载，再继续。'));
      } else showError(errorText(e));
    }
  }
  function modal(title, body, footer = '') {
    cancelImport();
    const d = $('#modal');
    d.innerHTML = `<div class="modal-head">
        <h2>${title}</h2>
        <div class="modal-controls">
        <button type="button" data-lang="${lang === 'en' ? 'zh' : 'en'}" class="language-mini">${lang === 'en' ? '中文' : 'EN'}</button>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L('Close', '关闭')}">${icon('close')}</button></div></div>${body}${footer}`;
    if (!d.open) d.showModal();
  }
  function closeModal() {
    modalState = null;
    $('#modal').close();
  }
  function openLoad({ nodeId, id = '', templateId = '', templateMode = false, load = null } = {}) {
    const base = load ||
      (templateId
        ? templates.find((t) => t.id === templateId)?.load
        : id
          ? project.loads.find((l) => l.id === id)
          : null) || {
        name: '',
        type: 'motor',
        ...E.equipmentDefaults.motor,
        qty: 1,
        demand: 100,
        step: 1,
        start: 'direct',
      };
    const row = result.rows.find((r) => r.load.id === id);
    modalState = {
      kind: 'load',
      id,
      templateId,
      templateMode,
      inactive: !!id && !row,
      pfEdited: !!load,
      effEdited: !!load,
      draft: {
        ...base,
        step: row?.load.step ?? base.step,
        nodeId:
          nodeId ??
          (id && project.network
            ? E.network.owner(project.network, id)
            : view === 'loads' && !templateMode
              ? scope
              : 'root'),
      },
      templateName: templateId ? templates.find((t) => t.id === templateId)?.name : base.name,
    };
    editor.renderLoadModal();
    if (!base.name) $('#load-form')?.elements[templateMode ? 'templateName' : 'name'].focus();
  }
  function templateDialog() {
    modalState = { kind: 'templates' };
    modal(
      L('Choose a load template', '选择负载模板'),
      `<div class="modal-body">
        <div class="template-toolbar">${btn(L('Create your own template', '创建自定义模板'), 'create-template', 'plus', 'primary')}</div>
        ${templates.length ? `<h3 class="section-label">${L('SAVED TEMPLATES', '已保存模板')}</h3>
        <div class="template-cards modal-template-cards">${workspace().templateCards()}</div>` : ''}
        <h3 class="section-label gap-top">${L('QUICK START', '快速开始')}</h3>
        <div class="template-grid">${['lighting', 'motor', 'ups', 'general'].map((k) => `<button class="template-option" type="button" data-action="builtin-template" data-type="${k}">${icon('grid')}<div><strong>${L(...types[k])}</strong><small>${E.equipmentDefaults[k].kw} kW</small></div>${icon('plus')}</button>`).join('')}</div></div>`,
    );
  }
  const removeNotice = () =>
    L(
      'This item will be removed. Export a backup if you need to retain it.',
      '此项目将被移除。如需保留，请先导出备份。',
    );
  const openNotice = () =>
    L(
      'Opens a separate project. Unsaved changes will be kept as a local draft.',
      '将打开独立项目，当前未保存的修改会保留为本地草稿。',
    );
  const confirmations = {
    'add-step': {
      title: ['Add a starting step', '新增启动步骤'],
      message: () =>
        L(
          'Choose a load to move to the last step in this mode. Its previous step is removed if empty.',
          '请选择移至当前工况末尾的负载。原步骤移空后将自动删除。',
        ),
    },
    'merge-step': {
      title: ['Merge steps in this mode?', '合并当前工况的启动步骤？'],
      message: (step) => {
        const adjacent = step === 1 ? 2 : step - 1;
        return L(
          `Step ${step} will merge with step ${adjacent} in this mode only. Later steps will be renumbered. Starting peaks may change.`,
          `步骤 ${step} 将与步骤 ${adjacent} 合并，后续步骤依次前移。仅修改当前工况，可能改变启动峰值。`,
        );
      },
    },
    'remove-project': {
      title: ['Delete saved project?', '删除已保存项目？'],
      message: () =>
        L(
          'This removes the selected saved project and its version history from this browser. Download JSON first if needed.',
          '将从本机删除所选项目及其全部历史版本。需要保留时请先下载 JSON。',
        ),
    },
    'template-import': {
      title: ['Replace template library?', '替换本地模板库？'],
      message: () =>
        L(
          `Replace ${templates.length} local templates with ${pendingImport.templates.length} imported templates? Export your library first to keep it.`,
          `用导入的 ${pendingImport.templates.length} 个模板替换本地 ${templates.length} 个模板。需要保留原模板时请先导出。`,
        ),
    },
    'restore-templates': {
      title: ['Replace unreadable templates?', '替换无法读取的模板库？'],
      message: () =>
        L(
          `Replace the unreadable library with ${pendingImport.templates.length} templates? This cannot be undone. Download the original data first. The current project will stay unchanged.`,
          `用备份中的 ${pendingImport.templates.length} 个模板替换无法读取的模板库？此操作无法撤销，请先下载原始数据。当前项目保持不变。`,
        ),
    },
    'discard-draft': { title: ['Delete automatic draft?', '删除自动备份草稿？'], message: removeNotice },
    new: { title: ['Start a new project?', '新建项目？'], message: openNotice },
    import: { title: ['Import project?', '导入项目？'], message: openNotice },
    'delete-template': { title: ['Delete this template?', '删除此模板？'], message: removeNotice },
    'delete-load': { title: ['Delete this load?', '删除此负载？'], message: removeNotice },
  };
  function confirm(kind, payload) {
    if (!Object.hasOwn(confirmations, kind)) throw new E.ValidationError('choice', 'action');
    modalState = { kind: 'confirm', action: kind, payload };
    renderConfirm();
  }
  function renderConfirm() {
    const a = modalState.action;
    const title = L(...confirmations[a].title);
    const text = confirmations[a].message(modalState.payload);
    const stepLoad =
      a === 'add-step'
        ? select(
            'stepLoad',
            $('#f-stepLoad')?.value,
            result.rows.map(({ load }) => [load.id, `${L('Step', '步骤')} ${load.step} · ${load.name}`]),
            L('Load', '负载'),
          )
        : '';
    const migration =
      a === 'import' && pendingImport.legacyFormat
        ? `<p class="notice">${L('Legacy file. Check units and coefficients before saving.', '旧格式文件，请核对单位及系数后再保存。')}</p>`
        : '';
    const incoming = a === 'import' ? pendingImport.templates?.length : 0;
    const templateOption = incoming
      ? `<label><input id="import-templates" type="checkbox" ${templates.length ? '' : 'checked'}> ${L(
          `Replace local templates (${templates.length}) with the file's templates (${incoming})`,
          `用文件中的 ${incoming} 个模板替换本地模板（现有 ${templates.length} 个）`,
        )}</label>`
      : '';
    modal(
      title,
      `<div class="modal-body"><p>${text}</p>${stepLoad}${migration}${templateOption}<div id="modal-error" class="modal-error" role="alert"></div></div>`,
      `<div class="modal-footer">${btn(L('Cancel', '取消'), 'close-modal')}${btn(L('Confirm', '确认'), 'confirm', '', 'primary')}</div>`,
    );
  }
  function setLanguage(value) {
    if (!['en', 'zh'].includes(value)) return;
    captureConditions();
    if (modalState?.kind === 'simulation') modalState.draft = simulation.read();
    if (modalState?.kind === 'load') {
      const f = $('#load-form'),
        raw = rawForm(f);
      modalState.editorMethod = f.elements.method.value;
      modalState.draft = {
        ...modalState.draft,
        ...Object.fromEntries([...f.elements].filter((el) => el.name).map((el) => [el.name, el.value])),
        ...raw,
      };
      modalState.templateName = raw.templateName ?? modalState.templateName;
    }
    lang = value;
    try {
      localStorage.setItem(storageKey('language'), lang);
    } catch {}
    render();
    if (modalState?.kind === 'load') editor.renderLoadModal();
    else if (modalState?.kind === 'simulation') simulation.dialog(modalState.draft);
    else if (modalState?.kind === 'templates') templateDialog();
    else if (modalState?.kind === 'confirm') renderConfirm();
    else if ($('#modal').open) distribution.translateDialog();
  }
  function moveEquipment(id, target) {
    const next = E.moveLoad(project, id, target);
    if (next === project) return;
    project = next;
    changed();
    render();
    toast(L('Equipment moved. Starting demand recalculated.', '设备已移动，启动需求已重新计算。'));
  }
  function createStepFromEquipment(id) {
    const next = E.addStepWithLoad(project, id);
    if (next === project) return toast(L('Already in its own last step.', '该设备已单独位于最后一步。'));
    const reordered = E.sequenceSteps(next).length === E.sequenceSteps(project).length;
    project = next;
    changed();
    render();
    toast(
      reordered
        ? L('Step moved to the end.', '已将该步骤移至末尾。')
        : L('New step created for this equipment.', '已为该设备新建步骤。'),
    );
  }
  function moveGroup(from, to) {
    project = E.moveStep(project, from, to);
    changed();
    render();
    toast(L('Starting group reordered.', '启动分组顺序已更新。'));
  }
  async function modalWrite(operation) {
    const dialog = $('#modal');
    if (dialog.inert) return;
    dialog.inert = true;
    try {
      await operation();
    } catch (err) {
      $('#modal-error').textContent = errorText(err);
    } finally {
      dialog.inert = false;
    }
  }
  async function executeConfirm() {
    const { action, payload } = modalState;
    if (action === 'add-step') {
      const id = $('#f-stepLoad').value;
      closeModal();
      return createStepFromEquipment(id);
    } else if (action === 'merge-step') {
      project = E.deleteStep(project, payload);
      changed();
    } else if (action === 'delete-load') {
      project = E.removeLoad(project, payload);
      changed();
    } else if (action === 'delete-template') {
      await persistTemplates(templates.filter((t) => t.id !== payload));
    } else if (action === 'remove-project') {
      const [id, revision] = payload.split(':');
      if (!(await store.remove(id, revision)))
        throw new Error(L('Project changed. Refresh the list first.', '项目已更新，请重新打开项目管理。'));
      if (session.id === id) {
        session.open();
        changed();
      }
    } else if (action === 'discard-draft') {
      const [id, revision] = payload.split(':');
      if (!store.dropDraft(id, revision))
        throw new Error(L('Draft changed. Refresh the list first.', '草稿已更新，请重新打开项目管理。'));
    } else if (action === 'template-import') {
      await persistTemplates(pendingImport.templates);
      pendingImport = null;
    } else if (action === 'restore-templates') {
      templates = await store.restoreTemplates(pendingImport.templates, payload);
      pendingImport = null;
      toast(L('Template library restored.', '模板库已恢复。'));
    } else if (action === 'new') {
      leaveCurrent();
      project = {
        ...E.defaults(),
        name: L('Untitled project', '未命名项目'),
        code: '',
        location: '',
        duty: 'general',
        voltageDip: null,
        targetLoad: 100,
        loads: [],
        stepCount: 1,
      };
      query = '';
      changed();
      conditionDraft = null;
      view = 'project';
    } else if (action === 'import') {
      backupCurrent();
      if (pendingImport.templates?.length && $('#import-templates').checked)
        await persistTemplates(pendingImport.templates);
      openSession();
      project = pendingImport.project;
      query = '';
      conditionDraft = null;
      changed();
      view = payload === 'simulation' ? 'simulation' : 'project';
      pendingImport = null;
    }
    closeModal();
    render();
  }
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.id === 'sim-form') {
      try {
        simulation.submit();
      } catch (error) {
        $('#modal-error').textContent = simulation.message(error);
      }
      return;
    }
    if (e.target.id === 'conditions-form') {
      go('loads');
      return;
    }
    if (e.target.id === 'net-form') {
      try {
        distribution.submit(e.target);
      } catch (err) {
        $('#modal-error').textContent = errorText(err);
      }
      return;
    }
    if (e.target.id !== 'load-form') return;
    try {
      formValid(e.target);
      const s = modalState,
        data = E.cleanLoad(editor.read(e.target));
      if (s.templateMode) {
        const name = rawForm(e.target).templateName.trim(),
          entry = { id: s.templateId || uid(), name, load: { ...data, id: uid(), step: 1 } };
        const next = s.templateId
          ? templates.map((t) => (t.id === s.templateId ? entry : t))
          : [...templates, entry];
        return modalWrite(async () => {
          await persistTemplates(next);
          closeModal();
          render();
          toast(
            L(
              'Template saved. It is available after reopening the browser.',
              '模板已保存，重新打开浏览器后仍可使用。',
            ),
          );
        });
      } else {
        const id = s.id || uid();
        const previous = project.loads.find((load) => load.id === id);
        const reviewCycle =
          previous &&
          project.timeSeries?.profiles.some((profile) => profile.id === id) &&
          (['kw', 'qty', 'efficiency'].some((key) => previous[key] !== data[key]) ||
            E.pointKeys.some((key) => ['drivenCondition', 'minFlowM3h'].includes(key) ? false :
              ['pumpPressure','pumpFlow','pumpCurve'].includes(key)
              ? JSON.stringify(previous.motorPoint?.[key]) !== JSON.stringify(data.motorPoint?.[key])
              : previous.motorPoint?.[key] !== data.motorPoint?.[key]) ||
            (data.motorPoint && previous.pf !== data.pf));
        project = distribution.editLoad(data, e.target.elements.nodeId?.value, id);
        followLoad(id);
        changed();
        closeModal();
        render();
        revealEntry(id);
        toast(
          reviewCycle
            ? L('Load saved. Review the cycle inputs. They are unchanged.', '负载已保存。周期输入保持原值，请复核。')
            : L('Load saved. Demand recalculated.', '负载已保存，已重新计算。'),
        );
      }
    } catch (err) {
      $('#modal-error').textContent = errorText(err);
    }
  });
  document.addEventListener('input', (e) => {
    e.target.removeAttribute('aria-invalid');
    if (e.target.closest('#load-form')) editor.onInput(e.target);
    if (e.target.id === 'attach-search') distribution.syncMode();
    if (e.target.id === 'load-search') {
      query = e.target.value;
      $('#schedule-content').innerHTML = workspace().scheduleContents();
    }
    if (e.target.closest('#conditions-form')) {
      changed();
      $('.project-strip>span').textContent = L('Unsaved changes', '有未保存的更改');
    }
  });
  document.addEventListener('change', (e) => {
    try {
      if (e.target.name === 'loadScope') {
        showScope(e.target.value);
        return;
      }
      if (e.target.name === 'activeCase') {
        if (applyConditions()) {
          project = E.normalize({ ...project, network: { ...project.network, active: e.target.value } });
          changed();
          render();
        } else e.target.value = project.network.active;
        return;
      }
      if (e.target.closest('#net-form')) {
        distribution.syncMode();
        return;
      }
      if (e.target.closest('#load-form')) return editor.onChange(e.target);
      if (e.target.closest('#conditions-form') && ['phases', 'voltage'].includes(e.target.name)) {
        const form = e.target.form;
        if (form.elements.phases.value === '1' && project.loads.some((l) => l.motorPoint?.ratedClass || l.motorPoint?.lineResistance)) {
          form.elements.phases.value = '3';
          throw new E.ValidationError(project.loads.some((l) => l.motorPoint?.ratedClass) ? 'motorRating' : 'motorTest', 'motorPoint');
        }
        if (form.elements.phases.value === '1' && project.loads.some((l) => l.phase)) {
          form.elements.phases.value = '3';
          throw new E.ValidationError('inconsistent', 'phase');
        }
        if (form.elements.voltage.validity.valid) {
          refreshResult({
            ...project,
            phases: Number(form.elements.phases.value),
            voltage: Number(form.elements.voltage.value),
          });
          $('.right-column').outerHTML = workspace().summary();
          $('.project-strip>span').textContent = L('Unsaved changes', '有未保存的更改');
        }
      }
      if (e.target.dataset.moveLoad) moveEquipment(e.target.dataset.moveLoad, Number(e.target.value));
    } catch (err) {
      showError(errorText(err));
    }
  });
  async function openExample(action) {
    const token = cancelImport();
    const timed = action === 'time-example';
    const target = timed ? 'simulation' : 'network';
    const file = timed
      ? 'time-example.json'
      : action === 'quality-example' ? 'load-quality-example.json' : 'load-network-example.json';
    const controller = new AbortController();
    exampleRequest = controller;
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(file, { signal: controller.signal });
      if (!response.ok) throw new Error('Example unavailable');
      const data = await response.json();
      if (token !== importRequest || view !== target || modalState) return;
      pendingImport = E.readProject(data);
      confirm('import', target);
    } catch {
      if (token === importRequest)
        showError(L('Cannot load the example. Check the site files and retry.', '无法加载示例，请检查站点文件后重试。'));
    } finally {
      clearTimeout(timer);
      if (exampleRequest === controller) exampleRequest = null;
    }
  }
  function openBuiltin(type) {
    openLoad({
      load: {
        name: L(...types[type]),
        type,
        ...E.equipmentDefaults[type],
        qty: 1,
        demand: 100,
        step: 1,
        start: type === 'motor' ? 'star' : 'direct',
      },
    });
  }
  function chooseFile(mode) {
    cancelImport();
    if (mode === 'import' && !applyConditions()) return;
    const input = $('#file-input');
    input.dataset.mode = mode;
    input.value = '';
    input.click();
  }
  function navigateStep(offset) {
    const flow = steps();
    const current = flow.findIndex(([id]) => id === view);
    const target = flow[current + offset];
    if (target) go(target[0]);
  }
  function deleteStep(step) {
    const occupied = result.rows.some((r) => r.load.step === step);
    if (occupied && project.network?.cases.length) return confirm('merge-step', step);
    project = E.deleteStep(project, step);
    changed();
    render();
    toast(
      occupied
        ? L('Step deleted. Equipment moved to the adjacent step.', '步骤已删除，设备已并入相邻步骤。')
        : L('Empty step deleted.', '已删除空步骤。'),
    );
  }
  function openExisting({ id }) {
    openLoad({ id });
  }
  function storedAction({ action, id }) {
    openStored(action, id);
  }
  function confirmAction({ action, id }) {
    confirm(action, id);
  }

  // Each action receives its button's dataset. Browser events stay out of project operations.
  const actions = {
    'report-format'({ id }) {
      fullReport = id === 'full';
      $('#page').innerHTML = page();
      $('#page [aria-pressed="true"]').focus({ preventScroll: true });
    },
    'scope-loads': ({ id }) => showScope(id),
    'locate-node'({ id }) {
      scope = id;
      query = '';
      distribution.showTree();
      go('network', true);
    },
    'clear-search'() {
      query = '';
      const field = $('#load-search');
      field.value = '';
      $('#schedule-content').innerHTML = workspace().scheduleContents();
      field.focus();
    },
    'network-example': ({ action }) => openExample(action),
    'quality-example': ({ action }) => openExample(action),
    'time-example': ({ action }) => openExample(action),
    'retry-trials'() {
      trials.reset();
      render();
    },
    'close-modal': closeModal,
    confirm: () => modalWrite(executeConfirm),
    next: () => navigateStep(1),
    back: () => navigateStep(-1),
    print: () => window.print(),

    new() {
      if (applyConditions()) confirm('new');
    },
    save: () => save(),
    'save-copy': () => save(true),
    export: () => exportProject(),
    backup: () => exportProject(true),
    import: ({ action }) => chooseFile(action),
    'open-project': storedAction,
    'download-project': storedAction,
    'recover-draft': storedAction,
    'recover-snapshot': storedAction,
    'restore-version': storedAction,
    'discard-draft': confirmAction,
    'remove-project': confirmAction,
    'recover-raw': ({ id }) => download(store.recover(id), 'loadcalc-recovery.json'),
    'recover-template-raw': () => download(damagedTemplates, 'loadcalc-templates-original.json'),
    'restore-templates': () => chooseFile('restore-templates'),

    'add-load': () => openLoad(),
    'edit-load': openExisting,
    'open-entry': openExisting,
    'delete-load': confirmAction,
    templates() {
      if (applyConditions()) templateDialog();
    },
    'import-templates': ({ action }) => chooseFile(action),
    'export-templates': () => downloadBackup(E.exportTemplates(store.currentTemplates()), 'loadcalc-templates.json'),
    'create-template': () => openLoad({ templateMode: true }),
    'edit-template': ({ id }) => openLoad({ templateMode: true, templateId: id }),
    'template-from-load': ({ id }) =>
      openLoad({ templateMode: true, load: project.loads.find((l) => l.id === id) }),
    'delete-template': confirmAction,
    'use-template'({ id }) {
      const template = templates.find((t) => t.id === id);
      openLoad({ load: { ...template.load, step: 1 } });
    },
    'builtin-template': ({ type }) => openBuiltin(type),

    'add-step'() {
      if (E.sequenceSteps(project).length >= E.limits.steps) return;
      if (project.network?.cases.length) return confirm('add-step');
      project.stepCount++;
      changed();
      render();
    },
    'step-up': ({ step, target }) => moveGroup(+step, +target),
    'step-down': ({ step, target }) => moveGroup(+step, +target),
    'delete-step': ({ step }) => deleteStep(Number(step)),
  };
  document.addEventListener('click', (event) => {
    try {
      const language = event.target.closest('[data-lang]');
      if (language) return setLanguage(language.dataset.lang);
      const nav = event.target.closest('[data-view]');
      if (nav) return go(nav.dataset.view);
      const data = event.target.closest('[data-action]')?.dataset;
      if (!data) return;
      if (data.action.startsWith('sim-')) return simulation.handle(data);
      if (data.action.startsWith('net-')) return distribution.handle(data.action.slice(4), data.id);
      if (Object.hasOwn(actions, data.action)) actions[data.action](data);
    } catch (err) {
      if ($('#modal').open && $('#modal-error')) $('#modal-error').textContent = errorText(err);
      else showError(errorText(err));
    }
  });
  $('#file-input').addEventListener('change', async (e) => {
    const input = e.target;
    if (!input.files[0]) return;
    const token = cancelImport();
    try {
      const mode = input.dataset.mode;
      const restoring = mode === 'restore-templates';
      const file = await readFile(input.files[0], restoring ? 'import-templates' : mode);
      if (token !== importRequest) return;
      if (file.kind === 'parameters') return distribution.importParameters(file.data);
      pendingImport = file.data;
      if (restoring) confirm('restore-templates', damagedTemplates);
      else confirm(file.kind);
    } catch (err) {
      if (token === importRequest) toast(errorText(err));
    }
  });
  const stopDrag = bindLoadCalcDrag({
    canAddStep: () =>
      (project.network?.cases.length ? result.steps.length : project.stepCount) < E.limits.steps,
    createStepFromEquipment,
    moveEquipment,
    moveGroup,
    showError,
    errorText,
  });
  $('#modal').addEventListener('cancel', (event) => {
    if (event.target.inert) return event.preventDefault();
    modalState = null;
  });
  window.addEventListener('pagehide', () => {
    cancelImport();
    if (session.dirty) session.backup();
  });
  window.addEventListener('beforeunload', (e) => {
    if (session.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  render();
})();
