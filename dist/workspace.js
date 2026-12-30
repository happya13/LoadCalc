'use strict';
// Screen components use one immutable render snapshot. Only the controller handles events.
globalThis.LoadCalcWorkspace = function ({ project, conditionDraft, result, templates, query, simulation }, ui) {
  const {
    E,
    L,
    fmt,
    esc,
    icon,
    btn,
    label,
    select,
    input,
    textInput,
    methodName,
    typeName,
    startName,
    dutyOptions,
  } = ui;
  const { distribution = true, sequencing = true, analysis = true,
    templates: showTemplates = true, simulation: showProfiles = true } = ui.features ?? {};
  function inputSummary(r) {
    const items = [];
    if (r.units || !r.rows.length)
      items.push([L('Equipment full input', '设备满载输入'), fmt(r.connectedKw, 2) + ' kW']);
    if (r.areaCount) items.push([L('Area estimate', '区域估算负荷'), fmt(r.areaKw, 2) + ' kW']);
    const other = otherEstimates(r);
    if (other.length)
      items.push([
        L('Other estimates', '其他估算负荷'),
        fmt(
          other.reduce((p, row) => p + row.p, 0),
          2,
        ) + ' kW',
      ]);
    return items;
  }
  function otherEstimates(r) {
    return r.rows.filter(({ method }) => !E.methods[method].equipment && !E.methods[method].areaEstimate);
  }
  function countSummary(r) {
    const parts = [];
    if (r.units || !r.rows.length) parts.push(`${r.units} ${L(r.units === 1 ? 'unit' : 'units', '台设备')}`);
    if (r.areaCount) parts.push(`${r.areaCount} ${L(r.areaCount === 1 ? 'zone' : 'zones', '个区域')}`);
    const other = otherEstimates(r).length;
    if (other) parts.push(`${other} ${L(other === 1 ? 'entry' : 'entries', '项')}`);
    return parts.join(' · ');
  }
  function loadBasis(l) {
    const rule = E.methods[E.methodOf(l)];
    if (rule.basis) return esc(rule.basis(l));
    if (l.motorPoint) return `${L('Rated shaft', '额定轴功率')} ${l.kw} kW × ${l.qty}`;
    if (rule.equipment) return `${l.kw} kW × ${l.qty}`;
    return methodName(l);
  }
  const motorLabels = LoadCalcMotorLabels(ui);
  function operatingPoint(l, point = E.motorOperatingPoint(l)) {
    const pf = l.pfBasis === 'true' ? L('Running true PF', '运行真实 PF') : L('Running DPF', '运行位移 PF');
    const text = esc(motorLabels.summary(point));
    const estimated = (point.method !== 'direct' && point.pointEfficiency !== null) ||
      ['slip', 'input', 'current', 'design'].includes(point.shaftSource);
    return `${estimated ? `<strong>${text}</strong>` : text} · ${pf} ${l.pf}`;
  }
  function motorPower(point) {
    if (!point) return '';
    return `<small>${L('Running shaft', '运行轴功率')} ${fmt(point.shaftKw, 2)} kW · ${L('Running input', '运行电输入')} ${fmt(point.p, 2)} kW · ${L('Motor losses', '电机损耗')} ${fmt(point.lossKw, 2)} kW</small>`;
  }
  function coefficients(l, point) {
    if (l.motorPoint) {
      const rated = Number.isFinite(l.efficiency) ? l.efficiency + '%' : '—';
      return `${operatingPoint(l, point)}<small>${L('Rated η', '额定效率')} ${rated} · ${L('Rated true PF', '额定真实 PF')} ${l.motorPoint.ratedPf ?? '—'}</small>`;
    }
    const rule = E.methods[E.methodOf(l)];
    if (!rule.equipment) return `PF ${l.pf}`;
    const factors = rule.keys
      .map((key) => {
        const symbol = ui.coefficientSymbols[key] ?? ui.label(key);
        const unit = E.fields[key].unit;
        return `${symbol} ${l[key]}${unit === '%' ? unit : ''}`;
      })
      .join(' · ');
    return `PF ${l.pf} · η ${l.efficiency}%<small>${factors}</small>`;
  }
  function chart() {
    const ss = result.steps;
    if (!ss.length)
      return `<div class="empty">${L('Add a load to see the profile.', '添加负载后查看曲线。')}</div>`;
    const max = Math.max(...ss.map((s) => Math.max(s.runS, s.transientS))) * 1.15;
    const tick = (n) => (n >= 100000 ? Number(n.toPrecision(2)).toExponential(1) : fmt(n, 0));
    return `<div class="chart"><svg viewBox="0 0 650 174" role="img" aria-label="${L('Running and starting apparent power by step', '各步骤运行与启动视在功率')}">${[
      0, 1, 2, 3,
    ]
      .map(
        (
          i,
        ) => `<line x1="43" x2="638" y1="${142 - i * 41}" y2="${142 - i * 41}" stroke="#e9eef2" stroke-dasharray="4 3"/>
        <text x="35" y="${146 - i * 41}" text-anchor="end" fill="#8c9ba5" font-size="9">${tick((max * i) / 3)}</text>`,
      )
      .join('')}${ss
      .map((s, i) => {
        const x = 43 + (595 * (i + 0.5)) / ss.length,
          b = Math.min(28, 595 / ss.length / 3);
        return `<rect x="${x - b - 2}" y="${142 - (s.runS / max) * 123}" width="${b}" height="${(s.runS / max) * 123}" rx="2" fill="#193e62"/>
        <rect x="${x + 2}" y="${142 - (s.transientS / max) * 123}" width="${b}" height="${(s.transientS / max) * 123}" rx="2" fill="#28a0d6"/>
        <text x="${x}" y="165" font-size="10" text-anchor="middle" fill="#7c909e">${ss.length > 10 ? '' : L('Step ', '步骤 ')}${s.step}</text>`;
      })
      .join('')}<text x="0" y="10" font-size="9" fill="#8c9ba5">kVA</text></svg></div>`;
  }
  function summary() {
    const r = result;
    const peakStep = sequencing && r.peak ? `${L('Step', '步骤')} ${r.peak.step} · ` : '';
    return `<aside class="right-column"><section class="card summary-card"><div class="summary">
    <div class="eyebrow">${L('POWER PROFILE', '负载概览')}</div><h2>${L('Running active power', '运行有功功率')}</h2>
    <div class="big-number">${fmt(r.runP, 2)}<small>kW</small></div>
    <div class="summary-grid">
        <div>
        <label>${L('Apparent power', '视在功率')}</label><strong>${fmt(r.runS, 2)} kVA</strong></div>
        <div>
        <label>${L('Power factor', '综合功率因数')}</label><strong>${r.runS ? fmt(r.pf, 3) : '—'}</strong></div></div>
    <div class="summary-list">${[
      ...inputSummary(r),
      [L('Reactive power', '运行无功功率'), fmt(r.runQ, 2) + ' kvar'],
      [L('Maximum line current', '最大运行线电流'), fmt(r.runA, 2) + ' A'],
      [L('Count', '负载规模'), countSummary(r)],
      ...(sequencing ? [[L('Active steps', '有效启动步骤'), r.steps.length]] : []),
    ]
      .map(([t, v]) => `<div><span>${t}</span><b>${v}</b></div>`)
      .join('')}</div></div>
    <div class="peak-box">${L('Starting peak', '启动期间峰值')}<strong>${r.peak ? fmt(r.peakS, 2) + ' kVA' : '—'}</strong>${r.peak ? `${peakStep}${fmt(r.peak.transientA, 2)} A` : project.loads.length ? L('No active loads', '本工况无投入负载') : L('Add your first load', '请先添加负载')}</div>
  </section></aside>`;
  }
  function planningValue(value) {
    const { min, max } = E.fields.targetLoad;
    const target = Number(value);
    if (!(target >= min && target <= max)) return L('Enter ', '请输入 ') + min + '–' + max + '%';
    return L('Planning reference ', '稳态规划参考 ') + fmt(result.runP / (target / 100), 2) + ' kW';
  }
  function projectPage() {
    const p = conditionDraft || project;
    return `<div class="workspace"><form id="conditions-form" novalidate><section class="card">
    <div class="card-head"><h2>${L('Supply settings', '供电参数')}</h2></div>
    <div class="card-body form-grid">${textInput('name', p.name, label('projectName'))}${textInput('code', p.code, L('Project reference', '项目编号'), false, false)}
    ${select('duty', p.duty, dutyOptions())}${select('phases', p.phases, [
      [3, L('Three-phase · line-to-line', '三相（填线电压）')],
      [1, L('Single-phase · supply voltage', '单相（填供电电压）')],
    ])}
    ${input('voltage', p.voltage)}${input('frequency', p.frequency)}
    ${input('targetLoad', p.targetLoad, `<span id="planning-value" aria-live="polite">${planningValue(p.targetLoad)}</span>`)}
    ${input('voltageDip', p.voltageDip ?? '', L('Optional limit only. Dip is not simulated.', '可选，仅记录限值，不模拟骤降'), false)}
    </div></section>
    <section class="card gap-top"><div class="card-head"><h2>${L('Site records', '现场记录')}</h2><span class="card-sub">${L('No automatic derating', '不自动降额')}</span></div>
    <div class="card-body form-grid site-fields">${textInput('location', p.location, L('Location', '项目地点'), false, false)}
    ${input('altitude', p.altitude)}${input('temperature', p.temperature)}
    </div></section></form>${summary()}</div>`;
  }
  function scheduleContents(snapshot = ui.distribution.index()) {
    const { items, nodes, selected } = snapshot;
    const branches = distribution && nodes.size > 1;
    const term = query.trim().toLowerCase();
    const visible = items.filter(({ load: l, node }) =>
      [l.name, l.itemCode, l.zone, ...(distribution ? node.path : [])].some((v) => v?.toLowerCase().includes(term)),
    );
    const total = visible.reduce((sum, x) => sum + (x.row?.p ?? 0), 0);
    const ownerName = (g) => (g.parent ? g.path.slice(1).join(' / ') : L('Project root', '项目直属'));
    const independent = new Set(showProfiles ? project.timeSeries?.profiles.map((profile) => profile.id) : []);
    function cycleMark(id) {
      if (!independent.size) return '';
      const review = simulation.needsReview(id);
      const text = review ? L('Review cycle', '独立周期待复核')
        : independent.has(id) ? L('Independent cycle', '独立周期') : L('Steady', '跟随稳态');
      return `<small class="cycle-mark ${review ? 'review' : ''}">${text}</small>`;
    }
    function row({ load: l, row: r, node: g }) {
      const id = esc(l.id);
      const control = (symbol, a, t) =>
        btn(icon(symbol), a, '', 'icon-btn', `data-id="${id}" title="${t}" aria-label="${t} ${esc(l.name)}"`);
      const path = branches
        ? `<button type="button" class="schedule-path" data-action="locate-node" data-id="${esc(g.id)}" title="${L('Locate in distribution tree', '在配电树中定位')}">${esc(ownerName(g))} ↗</button>`
        : '';
      const reason = ui.distribution.readOnlyReason(l);
      const name = `<strong>${esc(l.name)}${l.phase ? ' · ' + l.phase : ''}</strong>`;
      const entry = reason ? name : `<button type="button" data-action="open-entry" data-id="${id}">${name}</button>`;
      const actions = reason ? `<small class="readonly-note">${reason}</small>` : [
        branches ? btn(L('Move', '移至'), 'net-move', '', 'small', `data-id="${id}" aria-label="${L('Move', '移动')} ${esc(l.name)}"`) : '',
        control('edit', 'edit-load', L('Edit', '编辑')),
        showTemplates ? control('save', 'template-from-load', L('Save as template', '另存为模板')) : '',
        control('trash', 'delete-load', L('Delete', '删除')),
      ].join('');
      const step = sequencing ? `<small>${r ? `${L('Step', '步骤')} ${l.step}` : '—'}</small>` : '';
      return `<tr data-entry="${id}" class="${r ? '' : 'schedule-off'}">
        <td class="schedule-name">${entry}
        <small>${l.itemCode ? esc(l.itemCode) + ' · ' : ''}${methodName(l)}${!E.methods[E.methodOf(l)].equipment ? '' : ' · ' + esc(typeName(l))}</small>${path}</td>
        <td class="schedule-input">${loadBasis(l)}<small>${l.motorPoint ? operatingPoint(l, r?.operatingPoint) : 'PF ' + fmt(l.pf, 3)}</small></td>
        <td class="schedule-contribution">${ui.distribution.power(r, g)}${motorPower(r?.operatingPoint)}${cycleMark(l.id)}</td>
        <td class="schedule-start">${esc(startName(l))}${step}</td>
        <td class="schedule-actions"><div class="row-actions">${actions}</div></td></tr>`;
    }
    const empty = term
      ? (distribution ? L('No matches in this branch.', '当前范围无匹配负载。') : L('No matching loads.', '无匹配负载。'))
      : L('No loads yet.', '暂无负载');
    return `<table class="schedule-table"><thead><tr><th>${branches ? L('Load / node', '负载 / 所属节点') : L('Load', '负载')}</th><th>${L('Inputs', '计算参数')}</th><th>${L('Project kW', '项目贡献')}</th><th>${L('Starting', '启动方式')}</th><th>${L('Actions', '操作')}</th></tr></thead>
        <tbody id="load-rows">${visible.map(row).join('') || `<tr><td colspan="5" class="empty">${empty}${term ? btn(L('Clear search', '清除搜索'), 'clear-search', '', 'small') : ''}</td></tr>`}</tbody></table>
        <div class="table-footer" aria-live="polite"><span>${visible.length} / ${items.length} ${L('entries', '项负载')} · ${visible.filter((x) => x.row).length} ${L('active', '项投入')}</span><span>${term ? L('Matching contribution', '搜索结果贡献') : selected.parent ? L('Branch contribution', '本分支项目贡献') : L('Total running load', '总运行负载')} <strong>${fmt(total, 2)} kW</strong></span></div>`;
  }
  function linkedSchedule() {
    const snapshot = ui.distribution.index(),
      g = snapshot.selected;
    const search = distribution
      ? L('Search loads, IDs or nodes', '搜索负载、编号或节点')
      : L('Search loads or IDs', '搜索负载或编号');
    const title = g.parent
      ? `<span class="scope-ancestors">${g.path.length > 2 ? esc(g.path.slice(1, -1).join(' / ')) + ' / ' : ''}</span>${esc(g.name)}`
      : '';
    const sub = g.parent
      ? `${g.children.length ? L('Includes child nodes · ', '含下级节点 · ') : ''}<span>${L('Node output', '节点输出')} ${fmt(g.p, 2)} kW</span> · <span>${L('Project contribution', '项目贡献')} ${fmt(g.contribution, 2)} kW</span>`
      : '';
    return `${ui.distribution.scheduleTree(snapshot)}
      <section class="card schedule-card">
        ${g.parent ? `<div class="card-head"><div><h2>${title}</h2>
        <p class="card-sub">${sub}</p></div>${btn(L('Show all', '查看全部'), 'scope-loads', '', 'small', 'data-id="root"')}</div>` : ''}
        <div class="toolbar">
        <input type="search" id="load-search" value="${esc(query)}" placeholder="${search}" aria-label="${L('Search loads', '搜索负载')}">${showTemplates ? btn(L('Load templates', '负载模板'), 'templates', 'grid') : ''}${btn(L('Add load', '添加负载'), 'add-load', 'plus', 'primary')}</div>
        <div id="schedule-content">${scheduleContents(snapshot)}</div>
      </section>`;
  }
  function loadsPage() {
    const review = analysis ? ui.engineering.reviewBlock(project, result, null, true) : '';
    const profile = sequencing ? `<div class="card-head">
        <h2>${L('Project starting profile', '全项目启动负载曲线')}</h2>
        <div class="chart-header"><span><i class="legend-dot dark"></i>${L('Running', '运行')}</span><span><i class="legend-dot"></i>${L('Starting', '启动')}</span></div></div>${chart()}` : '';
    const details = review + profile;
    return `<div class="stack">
      <div class="linked-schedule">${linkedSchedule()}</div>
      ${details ? `<div class="workspace"><div class="stack"><section class="card">${details}</section></div>${summary()}</div>` : summary()}
    </div>`;
  }

  function sequenceItem({ load, p }, slots) {
    const options = slots.map((step) => {
      return `<option value="${step}" ${load.step === step ? 'selected' : ''}>${L('Step', '步骤')} ${step}</option>`;
    });
    const id = esc(load.id),
      name = esc(load.name);
    return `<article class="sequence-load" data-drag-load="${id}">
      <button class="drag-handle equipment-handle" type="button" data-load-handle="${id}"
        aria-label="${L('Drag equipment', '拖动设备')} ${name}">${icon('grip')}</button>
      <div><strong>${name}</strong><small>${fmt(p, 2)} kW · ${esc(startName(load))}${load.startSeconds ? ' · +' + (load.startDelay ?? 0) + ' s / ' + (load.startSeconds + (load.secondSeconds ?? 0)) + ' s' : ''}</small></div>
      <label class="move-select"><span>${L('Move to', '移至')}</span>
        <select data-move-load="${id}" aria-label="${L('Move', '移动')} ${name}">${options.join('')}</select>
      </label>
    </article>`;
  }
  function sequenceLane(step, index, slots) {
    const items = result.rows.filter((r) => r.load.step === step);
    const current = result.steps.find((s) => s.step === step);
    const action = (symbol, command, title, disabled, target = step) =>
      btn(
        icon(symbol),
        command,
        '',
        'icon-btn',
        `data-step="${step}" data-target="${target}" ${disabled ? 'disabled' : ''} aria-label="${title} ${step}" title="${title}"`,
      );
    const deleteTitle = items.length
      ? L('Delete step and merge equipment', '删除步骤并合并设备')
      : L('Delete empty step', '删除空步骤');
    const actions = [
      action('up', 'step-up', L('Move step up', '步骤上移'), index === 0, slots[index - 1]),
      action(
        'down',
        'step-down',
        L('Move step down', '步骤下移'),
        index === slots.length - 1,
        slots[index + 1],
      ),
      action('trash', 'delete-step', deleteTitle, slots.length === 1),
    ];
    const placeholder = `<div class="drop-placeholder">${icon('plus')}${L('Drop equipment here', '将设备拖放到此处')}</div>`;
    const footer = current
      ? `<footer>${L('Cumulative running', '累计运行')} <b>${fmt(current.runS)} kVA</b>
        <span>${L('Step peak', '步内峰值')} <b>${fmt(current.transientS)} kVA</b></span></footer>`
      : '';
    return `<section class="sequence-lane" data-drop-step="${step}" aria-label="${L('Step', '步骤')} ${step}">
      <header>
        <button type="button" class="drag-handle step-handle" draggable="true" data-drag-step="${step}"
          aria-label="${L('Drag step', '拖动步骤')} ${step}" title="${L('Drag to reorder step', '拖动调整步骤顺序')}">${icon('grip')}</button>
        <strong>${L('STEP', '步骤')} ${String(step).padStart(2, '0')}</strong>
        <span>${items.length} ${L('entries in step', '项投入')}</span>
        <div class="lane-actions">${actions.join('')}</div>
      </header>
      <div class="step-loads">${items.map((row) => sequenceItem(row, slots)).join('') || placeholder}</div>
      ${footer}
    </section>`;
  }
  function sequencePage() {
    if (!sequencing) return '';
    const slots = E.sequenceSteps(project);
    if (!slots.length)
      return `<div class="workspace"><section class="card empty">${L('No active loads in this mode.', '当前工况无负载投入。')}</section>${summary()}</div>`;
    const full = slots.length >= E.limits.steps;
    const hint = full
      ? L(
          `Limit reached (${E.limits.steps} steps).`,
          `已达 ${E.limits.steps} 步上限`,
        )
      : L(
          'Hold outside a step for 2 seconds to add one',
          '拖到步骤框外停留 2 秒可新增步骤',
        );
    return `<div class="workspace"><div class="stack"><section class="card">
      <div class="card-head"><div><h2>${L('Starting sequence', '启动顺序')}</h2>
        <p class="card-sub">${L('Drag to reorder. Loads in a step start together unless delayed.', '拖动排序。同一步默认同时启动，延时设备除外。')}</p></div>
        ${btn(L('Add step', '新增步骤'), 'add-step', 'plus', 'small', full ? 'disabled' : '')}</div>
      <div class="sequence-board">
        ${slots.map(sequenceLane).join('')}
        <div class="sequence-new-step${full ? ' at-limit' : ''}" aria-live="polite">${icon(full ? 'info' : 'plus')}<span>${hint}</span><i></i></div>
      </div></section></div>${summary()}</div>`;
  }
  function templateCards() {
    if (!showTemplates) return '';
    return templates.length
      ? templates
          .map((t) => {
            const reason = ui.distribution.readOnlyReason(t.load, true);
            const id = `data-id="${esc(t.id)}"`;
            const actions = reason ? `<p class="readonly-note">${reason}</p>` : [
              btn(L('Use template', '使用模板'), 'use-template', 'plus', 'primary small', id),
              btn(L('Edit', '编辑'), 'edit-template', 'edit', 'small', id),
              btn(icon('trash'), 'delete-template', '', 'icon-btn', `${id} aria-label="${L('Delete template', '删除模板')} ${esc(t.name)}"`),
            ].join('');
            return `<article class="template-card">
        <div class="template-symbol">${icon('grid')}</div><span class="draft">${L('MY TEMPLATE', '自定义模板')}</span>
        <h3>${esc(t.name)}</h3><p>${methodName(t.load)} · ${loadBasis(t.load)}</p><p>${esc(startName(t.load))} · ${t.load.motorPoint ? operatingPoint(t.load) : 'PF ' + t.load.pf}</p>
        <div class="actions">${actions}</div></article>`;
          })
          .join('')
      : `<div class="empty full">${L('No saved templates yet.', '暂无自定义模板')}</div>`;
  }
  function quickTemplates() {
    if (!showTemplates) return '';
    const { equipment = E.equipmentDefaults, motorStart = 'direct' } = ui.config?.defaults ?? {};
    const startMethod = motorStart === 'direct' ? L('Direct', '直接启动') : L(...ui.starts[motorStart]);
    const cards = ['lighting', 'motor', 'ups', 'general'].map((type) => {
      const { kw, pf } = equipment[type];
      const start = type === 'motor' ? ' · ' + startMethod + ' ×' + E.starts[motorStart].factor : '';
      return `<button class="template-option" type="button" data-action="builtin-template" data-type="${type}">
        ${icon('grid')}<div><strong>${L(...ui.types[type])}</strong><small>${kw} kW · PF ${pf}${start}</small></div>${icon('plus')}</button>`;
    });
    return `<h3 class="section-label gap-top">${L('Quick start', '快速开始')}</h3><div class="template-grid">${cards.join('')}</div>`;
  }
  function templatesPage() {
    if (!showTemplates) return '';
    return `<div class="stack"><section class="card"><div class="card-head"><div><h2>${L('My templates', '我的模板')}</h2></div><div class="template-tools">
          ${btn(L('Import templates', '导入模板'), 'import-templates', 'folder')}
          ${btn(L('Export templates', '导出模板'), 'export-templates', 'download')}
          ${btn(L('Create template', '创建模板'), 'create-template', 'plus', 'primary')}</div></div><div class="template-cards">${templateCards()}</div></section>
          <section class="card template-quick">${quickTemplates()}</section></div>`;
  }

  return {
    projectPage,
    planningValue,
    quickTemplates,
    loadsPage,
    linkedSchedule,
    scheduleContents,
    sequencePage,
    templateCards,
    templatesPage,
    summary,
    chart,
    countSummary,
    inputSummary,
    loadBasis,
    coefficients,
  };
};
