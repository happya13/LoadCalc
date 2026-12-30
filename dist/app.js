(() => {
  'use strict';
  function configurationError(error) {
    const app = document.querySelector('#app');
    app.setAttribute?.('role', 'alert');
    app.textContent = '配置加载失败，请检查 dist/config/ · Configuration error · ' + (error?.message ?? 'engine-runtime.js');
  }
  if (!globalThis.LoadCalcRuntime?.engine) return configurationError(globalThis.LoadCalcRuntime?.error);
  let config;
  try {
    config = LoadCalcConfiguration.create(LoadCalcEdition, globalThis.LoadCalcSettings, LoadCalc);
  } catch (error) {
    return configurationError(error);
  }
  const { edition, features } = config;
  const access = LoadCalcAccess(config);
  if (edition.logo) {
    const icon = document.querySelector('link[rel="icon"]');
    icon.removeAttribute('type');
    icon.href = edition.logo;
  }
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
  if (edition.language !== 'auto') lang = edition.language;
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
  const labels = LoadCalcLabels({ E, L, esc, edition, stages: config.steps });
  const { label, steps } = labels;
  const { icon, btn, input, textInput, select, formValid } = LoadCalcControls({ E, L, esc, label });
  let devices;
  try {
    devices = LoadCalcDevices.create(edition.devices, {
      L, esc, fmt, select,
      onError: (id, error) => console.warn('LoadCalc plugin', id, error?.name),
    });
  } catch (error) {
    return configurationError(error);
  }
  // Local IDs also work on HTTP intranets where randomUUID is unavailable.
  const uid = () => crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-');

  let demo = true,
    project = E.defaults(lang),
    view = 'project',
    fullReport = config.report.defaultFormat === 'full',
    query = '',
    scope = 'root',
    toastTimer;
  let store, initial;
  try {
    if (features.projects || features.templates) store = LoadCalcStore.create(localStorage, edition, uid);
    initial = features.projects ? store.active() : null;
    if (initial) {
      project = structuredClone(initial.project);
      demo = false;
    }
  } catch {
    setTimeout(
      () =>
        toast(features.projects
          ? L(
            'Cannot open the last project. Check Projects for recovery.',
            '上次项目无法打开，请进入「项目管理」检查原始数据。',
          ) : L('Local templates unavailable.', '本地模板库不可用。'),
        ),
      250,
    );
  }
  let result;

  function toast(message) {
    $('#toast').textContent = message;
    $('#toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000);
  }
  function showError(message) {
    const el = $('#page-error');
    if (el) {
      el.hidden = false;
      el.textContent = message;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else toast(message);
  }

  const conditions = LoadCalcConditions({ E, L, $, getProject: () => project });
  const session = LoadCalcSession.create({
    store,
    initial,
    draftsEnabled: features.projects,
    uid,
    locks: globalThis.navigator?.locks,
    readDraft: () => conditions.read($('#conditions-form')),
    onBackupState(backup) {
      const status = $('.save-state');
      if (status) status.textContent = saveStatus(session.dirty, demo, backup);
      $('.dirty-dot')?.classList?.toggle('unsaved', session.dirty);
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
    session.changed();
  }
  function commit(next) {
    project = next;
    changed();
    render();
  }
  function openSession(next, record = null, target = 'project') {
    navigation.reset();
    session.open(record);
    trials.reset();
    conditions.reset();
    query = '';
    scope = 'root';
    distribution.showTree();
    devices.reset();
    simulation?.reset();
    project = next;
    view = target;
    demo = false;
    if (!record) changed();
    render();
  }

  const dutyOptions = () => [
    ['general', L('General supply', '一般供电')],
    ['prime', L('Primary supply', '常用供电')],
    ['standby', L('Backup supply', '备用供电')],
  ];
  const { systemLine } = conditions;
  const reportTitle = () => L('Electrical Load Report', '电力系统负载报告');
  const files = LoadCalcFiles(E, L, (message) => window.confirm(message));
  const errorText = LoadCalcErrorText({ E, L, features, ...labels }, {
    hasStore: Boolean(store),
    simulationMessage: (error) => simulation?.message(error),
  });
  const ui = {
    E, config, features, access, devices,
    $, uid, L, esc, fmt, getLang: () => lang,
    icon, btn, select, input, textInput, formValid,
    dutyOptions, reportTitle, systemLine, toast, showError, errorText,
    ...labels,
  };
  const dialogs = LoadCalcDialogs(ui, {
    beforeOpen: () => transfers.cancel(),
    getLang: ui.getLang, session, errorText,
  });
  const { show: modal, close: closeModal } = dialogs;
  const getState = () => ({ project, view, result, scope, modalState: dialogs.state });
  const { download } = files;

  const distribution = LoadCalcDistribution(ui, {
    state: getState,
    loadBasis: (l) => workspace().loadBasis(l),
    modal,
    closeModal,
    uid,
    download,
    openLoad: (options) => loads.open(options),
    chooseFile: (mode) => transfers.choose(mode),
    refreshTab() {
      $('#page').innerHTML = distribution.page();
      $('#page .net-config .primary')?.focus({ preventScroll: true });
    },
    commit(network, context) {
      project = E.normalize({ ...project, network });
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
  const simulation = features.simulation ? LoadCalcSimulation(ui, {
    state: () => ({ project, result }),
    modal,
    closeModal,
    toast,
    download,
    edit(draft) {
      dialogs.begin({ kind: 'simulation', draft });
      simulation.dialog(draft);
    },
    commit(config) {
      const next = { ...project };
      if (config) next.timeSeries = config;
      else delete next.timeSeries;
      project = E.normalize(next);
      changed();
      closeModal();
      render();
    },
  }) : null;
  const projects = features.projects ? LoadCalcProjectActions(ui, {
    store, session, dialogs, files, getState, applyConditions, render, openSession, changed,
    resetSimulation: () => simulation?.reset(),
    saved(record, asCopy) {
      project = structuredClone(record.project);
      demo = false;
      if (asCopy) view = 'project';
      render();
    },
  }) : null;
  const templates = features.templates ? LoadCalcTemplateActions(ui, {
    store, getState, dialogs, render, applyConditions,
    workspace: () => workspace(),
    openLoad: (options) => loads.open(options),
  }) : null;
  const transfers = LoadCalcFileActions(ui, {
    getState, dialogs, files, templates, projects, applyConditions, openSession,
    importParameters: distribution.importParameters,
  });
  const loads = LoadCalcLoadActions(ui, {
    getState, dialogs, templates,
    removeLoad: (id) => commit(E.removeLoad(project, id)),
    applyLoad(next, id) {
      project = next;
      followLoad(id);
      changed();
      closeModal();
      if (view === 'templates') view = 'loads';
      render();
      revealEntry(id);
      toast(
        simulation?.needsReview(id)
          ? L('Applied to schedule. Review the cycle inputs. They are unchanged.', '已应用到清单。独立周期保持原值，请复核。')
          : L('Applied to schedule. Demand recalculated.', '已应用到清单，已重新计算。'),
      );
    },
  });
  const { editor } = loads;
  const sequence = features.sequencing ? LoadCalcSequenceActions(ui, { getState, dialogs, commit }) : null;

  const workspace = () => LoadCalcWorkspace({
    project, conditionDraft: conditions.draft, result, templates: templates?.items ?? [], query, simulation,
  }, ui);
  const { frame, saveStatus } = LoadCalcWorkbench(ui);
  const navigation = LoadCalcNavigation(config.steps);
  let calculationKey, reportData;
  // Navigation, language and report format changes do not change the electrical inputs.
  function refreshResult(input) {
    const key = JSON.stringify(input);
    if (key === calculationKey) return;
    result = E.calculate(input);
    calculationKey = key;
    reportData = null;
  }
  function retainedSettings() {
    const hidden = [];
    if (!features.distribution && project.network) hidden.push(L('distribution', '配电与工况'));
    if (!features.sequencing && (project.stepCount > 1 || project.loads.some((l) => l.startSeconds !== undefined)))
      hidden.push(L('starting sequence', '启动顺序'));
    if (!features.simulation && project.timeSeries) hidden.push(L('load profiles', '时序配置'));
    if (!features.motorCalculation && project.loads.some((l) => l.motorPoint)) hidden.push(L('motor operating points', '电机工作点'));
    return hidden.length
      ? L(`Retained as read-only in this edition · ${hidden.join(', ')}`, `当前版本保留以下只读设置 · ${hidden.join('、')}`)
      : '';
  }
  function render(restoring = false) {
    transfers.cancel();
    sequence?.stopDrag();
    simulation?.stop();
    refreshResult(view === 'project' ? conditions.calculationInput() : project);
    simulation?.checkContext();
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title =
      view === 'report'
        ? edition.name + ' · ' + project.name + ' · ' + reportTitle()
        : edition.name + ' | ' + L('Electrical Load Analysis', '电力系统负载计算');
    navigation.sync(view, restoring);
    $('#app').innerHTML = frame({
      view, lang, project: conditions.draft ? { ...project, ...conditions.draft } : project, dirty: session.dirty, demo,
      backup: session.backupState, resume: navigation.lastStep, review: simulation?.needsReview(),
      retained: retainedSettings(),
    }, page());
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
      simulation: simulation?.page,
      results: () => report(parts).resultsPage(),
      report: () => report(parts).reportPage(),
      guide: () => report(parts).guidePage(),
      templates: parts.templatesPage,
      library: projects?.page,
    };
    return routes[view]();
  }

  function applyConditions() {
    const f = $('#conditions-form');
    if (!f && !conditions.draft) return true;
    try {
      if (f) formValid(f);
      const next = conditions.read(f);
      if (JSON.stringify(next) !== JSON.stringify(project)) {
        project = next;
        changed();
      }
      conditions.reset();
      return true;
    } catch (e) {
      if (!f) {
        view = 'project';
        render();
      }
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
  function go(target, { locate = false, resume = false, restoring = false } = {}) {
    if (!access.view(target)) return false;
    if (target === 'guide' || target === 'library' || target === 'project') {
      // Reading help or opening Projects must not commit or erase a partial form.
      if (session.dirty) conditions.capture();
    } else if (!applyConditions()) return false;
    try {
      if (target !== 'project' && config.steps.includes(target)) E.validateStage(project, target);
      if (target === 'library') session.backup();
      navigation.remember();
      view = target;
      render(restoring);
      if (locate) {
        const node = $('.net-branch[aria-current=true]');
        node?.focus({ preventScroll: true });
        node?.scrollIntoView({ block: 'center' });
      } else navigation.restore(view, resume || restoring);
      return true;
    } catch (e) {
      if (e.code === 'emptyLoads') {
        view = 'loads';
        render();
        showError(L('Add at least one valid load before continuing.', '请先添加至少一项有效负载，再继续。'));
      } else showError(errorText(e));
      return false;
    }
  }
  navigation.onBack((target) => {
    if (!access.view(target)) return false;
    if ($('#modal').open) {
      if ($('#modal').inert || (dialogs.state?.kind === 'load' && !editor.confirmClose())) return false;
      closeModal();
    }
    return go(target, { restoring: true });
  });
  function navigateStep(offset) {
    const flow = steps();
    const current = flow.findIndex(([id]) => id === view);
    const target = flow[current + offset];
    if (target) go(target[0]);
  }

  function setLanguage(value) {
    if (!['en', 'zh'].includes(value)) return;
    conditions.capture();
    const modalState = dialogs.state;
    if (modalState?.kind === 'simulation') modalState.draft = simulation.read();
    if (modalState?.kind === 'load') loads.capture();
    lang = value;
    try {
      localStorage.setItem(storageKey('language'), lang);
    } catch {}
    render();
    if (modalState?.kind === 'load') editor.renderLoadModal();
    else if (modalState?.kind === 'simulation') simulation.dialog(modalState.draft);
    else if (modalState?.kind === 'templates') templates.templateDialog();
    else if (modalState?.kind === 'confirm') dialogs.drawConfirmation();
    else if ($('#modal').open) distribution.translateDialog?.();
  }

  document.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    try {
      if (form.id === 'conditions-form') go('loads');
      if (form.id === 'sim-form') simulation?.submit();
      if (features.distribution && form.id === 'net-form') distribution.submit(form);
      if (form.id === 'load-form') loads.submit(form);
    } catch (error) {
      const format = form.id === 'sim-form' && simulation ? simulation.message : errorText;
      $('#modal-error').textContent = format(error);
    }
  });
  document.addEventListener('input', (e) => {
    e.target.removeAttribute('aria-invalid');
    if (e.target.closest('#load-form')) editor.onInput(e.target);
    if (features.distribution && e.target.id === 'attach-search') distribution.syncMode();
    if (e.target.id === 'load-search') {
      query = e.target.value;
      $('#schedule-content').innerHTML = workspace().scheduleContents();
    }
    if (e.target.closest('#conditions-form')) {
      changed();
      conditions.preview(e.target.form, workspace().planningValue);
    }
  });
  document.addEventListener('change', (e) => {
    try {
      if (features.distribution && e.target.name === 'loadScope') {
        showScope(e.target.value);
        return;
      }
      if (features.distribution && e.target.name === 'activeCase') {
        if (applyConditions()) {
          project = E.normalize({ ...project, network: { ...project.network, active: e.target.value } });
          changed();
          render();
        } else e.target.value = project.network.active;
        return;
      }
      if (features.distribution && e.target.closest('#net-form')) {
        distribution.syncMode();
        return;
      }
      if (e.target.closest('#load-form')) return editor.onChange(e.target);
      if (e.target.closest('#conditions-form') && ['phases', 'voltage'].includes(e.target.name)) {
        const form = e.target.form;
        conditions.checkSupply(form, workspace().planningValue);
        if (form.elements.voltage.validity.valid) {
          refreshResult(conditions.calculationInput());
          $('.right-column').outerHTML = workspace().summary();
        }
      }
      if (sequence && e.target.dataset.moveLoad) sequence.moveEquipment(e.target.dataset.moveLoad, Number(e.target.value));
    } catch (err) {
      showError(errorText(err));
    }
  });

  // Each action receives its button's dataset. Browser events stay out of project operations.
  const actions = {
    ...dialogs.actions,
    ...transfers.actions,
    ...projects?.actions,
    ...templates?.actions,
    ...loads.actions,
    ...sequence?.actions,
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
      go('network', { locate: true });
    },
    'clear-search'() {
      query = '';
      const field = $('#load-search');
      field.value = '';
      $('#schedule-content').innerHTML = workspace().scheduleContents();
      field.focus();
    },
    'retry-trials'() {
      trials.reset();
      render();
    },
    'close-modal'() {
      if (dialogs.state?.kind !== 'load' || editor.confirmClose()) closeModal();
    },
    next: () => navigateStep(1),
    back: () => navigateStep(-1),
    print: () => window.print(),
  };
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const files = $('.project-files[open]');
    if (files) {
      files.open = false;
      files.querySelector('summary').focus();
    }
  });
  document.addEventListener('click', (event) => {
    try {
      const files = $('.project-files[open]');
      if (files && !event.target.closest('.project-files > summary')) files.open = false;
      const language = event.target.closest('[data-lang]');
      if (language) return setLanguage(language.dataset.lang);
      const nav = event.target.closest('[data-view]');
      if (nav) {
        const outside = !config.steps.includes(view);
        const target = outside && nav.dataset.resume !== undefined ? navigation.lastStep : nav.dataset.view;
        return go(target, { resume: outside && target === navigation.lastStep });
      }
      const data = event.target.closest('[data-action]')?.dataset;
      if (!data || !access.action(data.action)) return;
      if (data.action.startsWith('sim-')) return simulation.handle(data);
      if (data.action.startsWith('net-')) return distribution.handle(data.action.slice(4), data.id);
      if (Object.hasOwn(actions, data.action)) actions[data.action](data);
    } catch (err) {
      if ($('#modal').open && $('#modal-error')) $('#modal-error').textContent = errorText(err);
      else showError(errorText(err));
    }
  });
  $('#file-input').addEventListener('change', (event) => transfers.read(event.target));
  $('#modal').addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!event.target.inert) actions['close-modal']();
  });
  window.addEventListener('pagehide', () => {
    transfers.cancel();
    if (session.dirty) session.backup();
  });
  window.addEventListener('beforeunload', (e) => {
    if (session.dirty || (dialogs.state?.kind === 'load' && editor.isDirty())) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  render();
})();
