'use strict';
globalThis.LoadCalcDistribution = function (ui, actions) {
  const { state, refreshTab, uid, download, openLoad } = actions;
  const { E, L, esc, fmt, btn, select, textInput, label } = ui,
    N = E.network;
  const { distribution = true, analysis = true, reporting = true, sequencing = true,
    motorCalculation = true, simulation = true } = ui.features ?? {};
  const getNet = () => state().project.network ?? N.empty();
  // A disabled editor must not flatten a stored model or orphan its linked profile.
  function readOnlyReason(load, isTemplate = false) {
    if (!load) return '';
    if (!motorCalculation && load.motorPoint)
      return L('Read only. Enable motor operating points to edit.', '只读。启用电机工作点法后可编辑。');
    if (!sequencing && load.startSeconds !== undefined)
      return L('Read only. Enable starting sequences to edit timed starts.', '只读。启用启动顺序后可编辑分段启动。');
    if (!simulation && !isTemplate && state().project.timeSeries?.profiles.some(p => p.id === load.id))
      return L('Read only. Enable simulation to edit this profiled load.', '只读。启用时序仿真后可编辑带周期的负载。');
    return '';
  }
  const manual = () => L('Manual', '手动输入');
  const current = () => state().result.scenario ?? L('All connected', '全部投入');
  const title = () => L('Distribution & modes', '配电与工况');
  const kinds = () => ({
    project: L('Project', '项目'),
    building: L('Building', '建筑'),
    panel: L('Panel', '配电柜'),
    group: L('Equipment group', '设备组'),
  });
  const modes = () => ({
    row: L('Per entry', '逐行输入'),
    manual: L('Group override', '整组指定'),
    table: L('From matrix', '整组查表'),
  });
  const action = (a, id, t, ico = '', cls = 'small') => btn(t, 'net-' + a, ico, cls, `data-id="${esc(id)}"`);
  const route = (id, t, cls = '') =>
    `<button type="button" class="btn ${cls}" data-view="${id}">${t}</button>`;
  const nodeOptions = () => state().result.levels.map((g) => [g.id, g.path.join(' / ')]);
  const ref = (v) => esc(v || manual());
  function sources(l) {
    const refs = (l.references ?? []).map((e) =>
      esc(`${label(e.key)} ${e.value}${E.fields[e.key].unit} · ${e.name} · ${e.source}`),
    );
    if (l.source) refs.push(esc(l.source));
    return refs.join('<br>') || manual();
  }
  const h = (t) => `<h3>${t}</h3>`;
  function sourceHint(forGroup = false) {
    if (!analysis) return '';
    const intro = L(
      'Add [measured], [manufacturer], [standard] or [experience] to the source.',
      '在出处旁标一项 [实测] [厂家] [规范] [经验]。',
    );
    const detail = forGroup
      ? L('Manual Kmax uses the node source. Lookup uses the matrix source.', '手动 Kmax 取节点来源，查表取矩阵来源。')
      : L(
          'You can tag values separately, e.g. [Ku:standard] [Kmax:experience]. For W/m² add [office], [residential], [commercial] or [industrial].',
          '可分写 [Ku:规范] [Kmax:经验]。W/m² 另加 [办公] [住宅] [商业] [工业] 之一。',
        );
    return `<details class="full net-note"><summary>${L('Source tags for range estimates', '范围试算的来源标签')}</summary>${intro} ${detail}</details>`;
  }
  const { open, syncMode, submit, translateDialog } = distribution ? LoadCalcNetworkForms(ui, actions, {
    getNet,
    sourceHint,
    kinds,
    modes,
    nodeOptions,
    index,
    action,
    readOnlyReason,
  }) : {};
  let tab = 'tree';
  function bar(view) {
    if (!distribution) return '';
    const { result, project } = state(),
      net = getNet();
    const choices = net.cases.length
      ? select(
          'activeCase',
          net.active,
          net.cases.map((c) => [c.id, c.name]),
          L('Operating mode', '当前工况'),
        )
      : `<strong>${current()}</strong>`;
    const warning = result.levels.some((g) => g.util?.fallback)
      ? fallback()
      : view !== 'sequence' && project.loads.length && !result.rows.length
        ? L('No loads in this mode.', '本工况未投入负载。')
        : '';
    const links = view === 'network'
      ? route('loads', L('Load schedule', '负载清单')) +
        route('results', analysis ? L('View analysis', '查看分析') : L('View results', '查看结果')) +
        (reporting ? route('report', L('Load report', '负载报告')) : '')
      : route('network', title());
    return `<div class="net-bar">${choices}<span>${result.rows.length} / ${project.loads.length} ${L('entries active', '项投入')} · ${view === 'simulation' ? L('Static ', '稳态 ') : ''}${fmt(result.runP, 2)} kW</span>
   ${ui.devices.has(view) ? `<span>${L('Screening uses the current mode only', '选型仅使用当前工况')}</span>` : ''}
   ${warning ? `<b class="net-alert">${warning}</b>` : ''}
   <div class="actions">${links}</div></div>`;
  }
  function fallback() {
    return L(
      'Kmax matrix missing or out of range. Using row values. Review required.',
      'Kmax 缺表或超出范围，已回退至逐行值，请复核。',
    );
  }
  function factor(g) {
    if (!g.util) return '';
    return `${modes()[g.mode]}${g.util.factor === null ? '' : ' × ' + fmt(g.util.factor, 5)}${g.util.fallback ? `<b class="net-alert">${fallback()}</b>` : ''}`;
  }
  // Both views use the same ordering, ownership and current-mode calculation rows.
  function index() {
    const { project, result } = state();
    const nodes = new Map(
      result.levels.map((g) => [g.id, { ...g, items: [], count: 0, on: 0, contribution: 0 }]),
    );
    for (const { load, row, nodeId } of E.matchRows(project, result)) {
      const node = nodes.get(nodeId);
      node.items.push({ load, row, node });
      node.count++;
      if (row) {
        node.on++;
        node.contribution += row.p;
      }
    }
    for (const g of [...nodes.values()].reverse()) {
      if (!g.parent) continue;
      const parent = nodes.get(g.parent);
      parent.count += g.count;
      parent.on += g.on;
      parent.contribution += g.contribution;
    }
    const selected = nodes.get(distribution ? state().scope : 'root') ?? nodes.get('root');
    function collect(node, items) {
      for (const id of node.children) collect(nodes.get(id), items);
      items.push(...node.items);
      return items;
    }
    return { nodes, selected, items: collect(selected, []) };
  }
  function power(row, node) {
    if (!row) return `<span class="load-off">${L('Off', '未投入')}</span>`;
    const multiplier = node.pathP;
    return `<span class="linked-power"><b>${fmt(row.p, 2)} kW</b>${multiplier === 1 ? '' : `<small>${fmt(row.localP, 4)} × ${fmt(multiplier * 100, 4)}%</small>`}</span>`;
  }
  function attachButton(g, compact = false) {
    if (g.items.length === state().project.loads.length) return '';
    if (!motorCalculation || !sequencing || !simulation) {
      const members = new Set(g.items.map(item => item.load.id));
      if (!state().project.loads.some(load => !members.has(load.id) && !readOnlyReason(load))) return '';
    }
    return action(
      'attach',
      g.id,
      compact ? L('Move in', '移入') : L('Move existing loads here', '移入已有负载'),
    );
  }
  function tree() {
    const { nodes, selected } = index();
    function leaf({ load, row, node }) {
      const id = esc(load.id);
      const name = esc(load.name) + ` <small>${load.itemCode ? esc(load.itemCode) + ' · ' : ''}${ui.methodName(load)}</small>`;
      const reason = readOnlyReason(load);
      const entry = reason
        ? `<span>${name}<small>${reason}</small></span>`
        : `<button data-action="edit-load" data-id="${id}">${name}</button>`;
      const move = reason ? '' : action('move', load.id, L('Move', '移至'));
      return `<li class="net-leaf" data-leaf="${id}">${entry}${power(row, node)}${move}</li>`;
    }
    function branch(id) {
      const g = nodes.get(id),
        u = g.util;
      const attrs = `data-node="${esc(id)}"${selected === g ? ' aria-current="true"' : ''} tabindex="-1"`;
      return `<li><div class="net-branch" ${attrs}><div><small>${kinds()[g.kind]} · Kp ${g.kp}% / Kq ${g.kq}%</small><strong>${esc(g.name)}</strong>
      <span>${L('Node output', '节点输出')} ${fmt(g.p, 2)} kW　${fmt(g.q, 2)} kvar　${fmt(g.s, 2)} kVA</span>
      ${id !== 'root' ? `<small>${L('Project contribution', '项目贡献')} ${fmt(g.contribution, 2)} kW</small>` : ''}
      ${u ? `<small>ne ${fmt(u.ne, 3)} · KuΣ ${fmt(u.ku, 2)}% · Kmax ${factor(g)}</small>` : ''}</div>
      <div class="actions">${btn(`${L('View loads', '查看清单')} · ${g.count}`, 'scope-loads', '', 'small', `data-id="${esc(id)}"`)}${action('node', id, L('Edit', '编辑'))}${action('child', id, L('Child', '子节点'), 'plus')}${action('load', id, L('Add load', '添加负载'), 'plus')}${attachButton(g, true)}${id !== 'root' ? action('remove-node', id, L('Delete', '删除')) : ''}</div></div>
      <ul>${g.children.map(branch).join('')}${g.items.map(leaf).join('')}</ul></li>`;
    }
    const notes = [];
    if (nodes.size > 1) notes.push(L('The schedule includes child nodes.', '清单包含下级节点。'));
    if ([...nodes.values()].some((g) => g.on && g.pathP !== 1))
      notes.push(L('Load contribution = local kW × cumulative Kp.', '单项贡献 = 折算前有功 × 累计 Kp。'));
    return `${notes.length ? `<p class="net-note">${notes.join(' ')}</p>` : ''}<ul class="net-tree">${branch('root')}</ul>`;
  }
  function scheduleTree({ nodes, selected }) {
    if (!distribution) return '';
    const title = L('Distribution tree', '配电树');
    const all = L('All loads', '全部负载');
    const options = [...nodes.values()].map((g) => [
      g.id,
      (g.parent ? g.path.slice(1).join(' / ') : all) + ' (' + g.count + ')',
    ]);
    return `<aside class="card scope-panel"><div class="scope-title"><strong>${title}</strong>
    ${btn(L('Locate', '定位节点'), 'locate-node', '', 'small', `data-id="${esc(selected.id)}"`)}</div>
    <div class="scope-mobile">${select('loadScope', selected.id, options, L('Show branch and descendants', '查看节点及下级'))}</div>
    <nav class="scope-list" aria-label="${title}">${[...nodes.values()].map((g) => `<button type="button" data-action="scope-loads" data-id="${esc(g.id)}" style="--depth:${Math.min(g.path.length - 1, 6)}" aria-pressed="${g === selected}" title="${esc(g.path.join(' / '))}"><span>${g.parent ? '↳ ' : ''}${g.parent ? esc(g.name) : all}</span><b>${g.count}</b></button>`).join('')}</nav>
    <div class="scope-actions">${action('child', selected.id, L('Child node', '添加子节点'), 'plus')}${action('node', selected.id, L('Edit', '编辑节点'))}${attachButton(selected)}</div>
    </aside>`;
  }

  function scenarioRow(c, active, count, metrics) {
    const current = c.id === active ? ' · ' + L('Current', '当前') : '';
    const power = `${fmt(metrics.runP, 2)} kW · ${fmt(metrics.runS, 2)} kVA`;
    const controls = [
      action('case', c.id, L('Edit loads', '编辑投入')),
      action('copy', c.id, L('Copy', '复制')),
      action('remove-case', c.id, L('Delete', '删除')),
    ].join('');
    return `<div class="net-line">
      <div><strong>${esc(c.name)}${current}</strong>
        <small>${count - c.off.length} / ${count} · ${power}</small></div>
      <div class="actions">${controls}</div>
    </div>`;
  }
  function scenarios() {
    const net = getNet(),
      { result, project } = state();
    const presets = [
      L('Normal', '正常'),
      L('Fire', '消防'),
      L('Emergency', '应急'),
      L('Maintenance', '检修'),
      L('Maximum load', '最大负荷'),
    ];
    const note = sequencing
      ? L('Only saved modes are compared. Each has its own start sequence. New loads are active in all modes.', '只比较已建工况。各工况独立设置启动顺序，新负载默认全部投入。')
      : L('Only saved modes are compared. New loads are active in all modes.', '只比较已建工况，新负载默认全部投入。');
    return `<p class="net-note">${note}</p>
    <div class="actions">${presets
      .filter((n) => !net.cases.some((c) => c.name === n))
      .map((n) => action('preset', n, n, 'plus'))
      .join('')}${action('case', '', L('Custom mode', '自定义工况'), 'plus', 'primary small')}</div>
    ${net.cases.map((c, i) => scenarioRow(c, net.active, project.loads.length, result.comparison[i])).join('')}`;
  }
  function library() {
    const { entries, matrix } = getNet().parameters;
    return `<p class="net-note">${L('Loads keep a copy of each value and source. Matrix edits recalculate all lookup groups.', '负载保留选用时的参数和来源。修改矩阵会重算所有查表组。')}</p>
    <div class="actions">${action('entry', '', L('Add parameter', '新增参数'), 'plus', 'primary small')}${action('matrix', '', L('Edit Kmax matrix', '编辑 Kmax 矩阵'))}${action('import', '', L('Import library', '导入参数库'))}${action('export', '', L('Export library', '导出参数库'))}</div>
    ${entries.map((e, i) => `<div class="net-line"><div><strong>${esc(e.name)} · ${label(e.key)} ${e.value} ${E.fields[e.key].unit}</strong><small>${esc(e.source)}</small></div><div class="actions">${action('entry', i, L('Edit', '编辑'))}${action('remove-entry', i, L('Delete', '删除'))}</div></div>`).join('')}
    ${h('Kmax · ne × KuΣ (%)')}${matrix ? `<p>${esc(matrix.source)}</p><div class="table-wrap"><table><thead><tr><th>ne / KuΣ</th>${matrix.ku.map((k) => `<th>${k}%</th>`).join('')}</tr></thead><tbody>${matrix.ne.map((v, i) => `<tr><td>${v}</td>${matrix.values[i].map((k) => `<td>${k}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${action('remove-matrix', '', L('Remove matrix', '移除矩阵'))}` : L('No matrix loaded. Add your own table or import a library.', '尚未配置矩阵，可粘贴自有表格或导入参数库。')}`;
  }
  function page() {
    if (!distribution) return '';
    return `<section class="card net-config"><div class="card-head"><div class="actions">${[
      ['tree', L('Distribution tree', '配电树')],
      ['cases', L('Operating modes', '运行工况')],
      ['library', L('Engineering references', '工程参数库')],
    ]
      .map(([key, name]) => action('tab', key, name, '', key === tab ? 'primary' : ''))
      .join(
        '',
      )}</div><div class="actions">${btn(L('Distribution example', '打开分层示例'), 'network-example')}${btn(L('Engineering example', '打开精算示例'), 'quality-example')}</div></div><div class="card-body">${{ tree, cases: scenarios, library }[tab]()}</div></section>`;
  }
  function editLoad(load, nodeId, id) {
    const { project, modalState } = state();
    const original = modalState.id && project.loads.find(item => item.id === id);
    const reason = readOnlyReason(original) || readOnlyReason(load);
    if (reason) throw new Error(reason);
    // A hidden selector must leave the base step, mode plan and node ownership intact.
    const data = sequencing ? load : { ...load, step: original?.step ?? 1 };
    const modeStep = sequencing && project.network?.cases.length && !modalState.inactive
      ? load.step : undefined;
    return E.upsertLoad(project, data, {
      id, create: !modalState.id, modeStep, nodeId: distribution ? nodeId : undefined,
    });
  }
  function preview(load, nodeId) {
    const { project, modalState } = state();
    if (!project.network || modalState.templateMode) return '';
    const id = modalState.id || uid();
    const draft = editLoad(load, nodeId, id);
    const net = draft.network;
    const cases = net.cases.filter((c) => c.id === net.active);
    const r = E.previewCalculate({ ...draft, network: { ...net, cases } });
    const row = r.rows.find((x) => x.load.id === id);
    if (!row) return L('Off in this mode', '当前工况未投入');
    const g = r.levels.find((g) => g.id === row.nodeId);
    const details =
      row.method === 'utilization'
        ? `Kmax ${fmt(row.load.maxFactor, 5)} · ${g.util.fallback ? fallback() : ''}`
        : '';
    return `${details}${L('Project contribution', '计入项目')} ${fmt(row.p, 2)} kW · ${fmt(row.q, 2)} kvar · ${fmt(row.s, 2)} kVA${row.checkFactors ? ' · ' + ui.factorWarning() : ''}`;
  }
  function editor(l, isTemplate) {
    const net = getNet();
    return `${distribution && !isTemplate && net.nodes.length > 1 ? select('nodeId', l.nodeId ?? N.owner(net, l.id), nodeOptions(), L('Distribution node', '所属节点')) : ''}
   ${distribution && net.parameters.entries.length ? select('parameter', '', [['', L('Select to apply', '选择参数带入')], ...net.parameters.entries.map((e, i) => [String(i), `${e.name} · ${label(e.key)} ${e.value}${E.fields[e.key].unit}`])], L('Engineering references', '工程参数库')) : ''}
   <div id="applied-refs" class="full net-note" hidden></div>`;
  }
  function sourceField(l) {
    return textInput('source', l.source ?? '', L('Source and revision (optional)', '参数依据及版本（可选）'), true, false, 240) + sourceHint();
  }
  function refreshRefs(f) {
    const draft = state().modalState.draft;
    const refs = (draft.references ?? []).filter(
      (e) => E.methods[f.elements.method.value]?.keys.includes(e.key) && +f.elements[e.key].value === e.value,
    );
    const area = f.querySelector('#applied-refs');
    area.hidden = !refs.length;
    area.innerHTML = sources({ references: refs });
  }
  function applyRef(f) {
    if (!distribution) return;
    const e = getNet().parameters.entries[f.elements.parameter.value];
    if (!e) return;
    const method = E.parameterMethods[e.key];
    const draft = state().modalState.draft;
    f.elements.method.value = method;
    f.elements[e.key].value = e.value;
    draft.references = [...(draft.references ?? []).filter((x) => x.key !== e.key), e];
    f.elements.parameter.value = '';
  }
  function handle(a, id) {
    if (!distribution) return;
    if (a === 'tab') {
      tab = id;
      refreshTab();
      return;
    }
    if (a === 'load') {
      openLoad({ nodeId: id });
      return;
    }
    if (a === 'all' || a === 'none') {
      document.querySelectorAll('#net-form [name=enabled]').forEach((x) => (x.checked = a === 'all'));
      return;
    }
    if (a === 'export') {
      download(
        { format: 'loadcalc-parameters', version: E.fileVersion, parameters: getNet().parameters },
        'loadcalc-parameters.json',
      );
      return;
    }
    if (a === 'import') return actions.chooseFile('parameters');
    open(a, id);
  }
  function importParameters(data) {
    if (!distribution) return;
    if (data?.format !== 'loadcalc-parameters' || data.version !== E.fileVersion)
      throw new Error(L('Invalid parameter library', '参数库格式或版本错误'));
    open('replace', '', N.parameters(data.parameters));
  }
  return {
    readOnlyReason,
    index,
    power,
    scheduleTree,
    showTree() {
      tab = 'tree';
    },
    preview,
    editLoad,
    sources,
    refreshRefs,
    bar,
    title,
    page,
    handle,
    submit,
    editor,
    sourceField,
    applyRef,
    syncMode,
    translateDialog,
    importParameters,
    current,
    factor,
    ref,
  };
};
