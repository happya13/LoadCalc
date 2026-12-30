'use strict';
globalThis.LoadCalcEditor = function (ui, { $, modal, getState, errorText }) {
  const {
    E, config, features = {}, L, distribution, engineering, fmt, btn, label, methods, fieldHint,
    motorError, types, starts, input, textInput, select, factorWarning,
  } = ui;
  // UI-only choice. The file stores a motorPoint in place of the generic row coefficient.
  const pointMethod = '_motorPoint';
  const { motorCalculation = true, sequencing = true, simulation = true, templates = true } = features;
  const defaults = config?.defaults ?? {};
  const { motorStart = 'direct', demand = 100 } = defaults;

  function editingRestriction(state) {
    if (state.templateMode && !templates) return L('Templates are disabled.', '当前未启用模板。');
    const load = state.originalLoad ?? state.draft;
    return distribution.readOnlyReason(load, !state.id);
  }
  function normalizeNumbers(data) {
    for (const key of Object.keys(E.fields)) {
      if (key in data) data[key] = data[key] === '' ? NaN : Number(data[key]);
    }
  }
  function loadFormData(form, curve) {
    const { project, modalState } = getState();
    const restriction = editingRestriction(modalState);
    if (restriction) throw new Error(restriction);
    const data = Object.fromEntries(new FormData(form));
    if (!sequencing) data.step = modalState.id ? modalState.originalLoad.step : 1;
    // The file stores the power and efficiency. This selector only guides entry.
    delete data.powerBasis;
    for (const k of ['thdi', 'phase', 'zone', 'itemCode']) {
      if (typeof data[k] === 'string') data[k] = data[k].trim();
      if (data[k] === '') delete data[k];
    }
    if (data.thdi === undefined && data.pfBasis === 'displacement') delete data.pfBasis;
    if (modalState?.draft?.references) data.references = modalState.draft.references;
    if (data.source) data.source = data.source.trim();
    if (data.method === pointMethod) {
      if (!modalState.pointEditor) throw new Error(L('Motor calculation is disabled.', '当前未启用电机工作点计算。'));
      modalState.pointEditor.read(form, data, project, curve);
    }
    normalizeNumbers(data);
    return data;
  }

  function renderLoadModal() {
    const { project, modalState } = getState();
    const s = modalState,
      l = s.draft;
    const reason = editingRestriction(s);
    if (reason) {
      modal(L('Read-only load', '只读负载'), `<div class="modal-body">${reason}</div>`,
        `<div class="modal-footer">${btn(L('Close', '关闭'), 'close-modal')}</div>`);
      return;
    }
    // A language change rebuilds the form. Keep the same comparison baseline.
    s.originalLoad ??= { ...l };
    s.equipmentEditor ??= LoadCalcEquipmentEditor(ui, {
      defaults, pointMethod, sequencing, existing: !!(s.id || s.templateId),
      kwEdited: s.kwEdited, effEdited: s.effEdited, pfEdited: s.pfEdited,
    });
    if (motorCalculation) s.pointEditor ??= LoadCalcMotorPointEditor(ui, {
      savedPoint: s.originalLoad.motorPoint, previewLoad, normalizeNumbers,
    });
    const powerBasis = s.powerBasis ?? (l.efficiency === 100 && !l.motorPoint ? 'input' : 'output');
    const hasCycle = simulation && s.id && project.timeSeries?.profiles.some((p) => p.id === s.id);
    const steps = sequencing ? E.sequenceSteps(project) : [];
    const methodOptions = Object.entries(E.methods).map(([key, rule]) => [key, L(...methods[rule.labelKey])]);
    if (motorCalculation) methodOptions.push([pointMethod, label('motorPoint')]);
    modal(
      s.templateMode
        ? L('Save a reusable template', '保存可复用模板')
        : s.id
          ? L('Edit load', '编辑负载')
          : L('Add load', '添加负载'),
      `<form id="load-form" novalidate>
        <div class="modal-body">
        <section class="load-section" aria-labelledby="load-identify">
        <h3 id="load-identify">${L('Load and calculation method', '负载与计算方法')}</h3>
        <div class="form-grid">${s.templateMode ? textInput('templateName', s.templateName, label('templateName'), true, true, 100) : ''}
      ${textInput('name', l.name, label('name'), true, true, 100)}
      ${select(
        'type',
        l.type ?? 'general',
        Object.entries(types).map(([v, t]) => [v, L(...t)]),
      )}
      ${select(
        'method',
        s.editorMethod ?? (l.motorPoint ? pointMethod : E.methodOf(l)),
        methodOptions,
      )}
      <p class="full net-note" id="method-hint"></p>
      <div class="custom-type-fields full" hidden><div class="form-grid">${textInput('customType', l.customType || '', label('customType'), false, true, 60)}${select(
        'behavior',
        l.behavior || 'general',
        [
          ['general', L('General / no motor inrush', '普通负载 / 无电机浪涌')],
          ['motor', L('Motor / apply starting current', '电机 / 计算启动电流')],
        ],
      )}</div></div>
      ${distribution.editor(l, s.templateMode)}
      ${hasCycle ? `<p class="full net-note">${L(
        'This load has a separate operating profile. Changes here leave its total kW and PF unchanged.',
        '此负载已设置运行周期。修改本行不会更新周期内的总输入功率和功率因数。',
      )}</p>` : ''}
      </div></section>
      <section class="load-section" aria-labelledby="load-rating">
      <h3 id="load-rating">${L('Running load', '运行负荷')}</h3>
      <div class="form-grid">
      ${select('powerBasis', powerBasis, [
        ['output', L('Rated output', '额定输出功率')],
        ['input', L('Full-load electrical input', '满载电输入功率')],
      ], L('Power entered', '功率口径'))}
      ${input('kw', l.kw ?? '', s.equipmentEditor.kwHint())}
      ${input('qty', l.qty ?? 1, L('Units in this row start together.', '本行设备同时启动。'))}
      ${input('efficiency', l.motorPoint?.ratedClass && !s.editorMethod ? '' : l.efficiency ?? 100)}
      ${E.methodKeys.map((key) => input(key, l[key] ?? (key === 'demand' ? demand : ''),
        key === 'utilization' ? L('Enter 80 for Ku = 0.8.', 'Ku = 0.8 时填 80。') : fieldHint(key))).join('')}
      ${s.pointEditor ? s.pointEditor.fields(l) : ''}
      ${input('pf', l.pf, L('0.1–1. Enter 0.85 for 85%.', '取值 0.1–1，85% 填 0.85。'))}
      <div class="ups-fields full" hidden>${input('rechargeKw', l.rechargeKw ?? 0, L('Extra AC input per UPS at the same PF, after demand and efficiency adjustments. Enter 0 if included.', '单台额外回充交流输入，沿用输入功率因数，不再折算系数和效率。已计入填 0。'))}</div>
      </div></section>
      <section class="load-section" aria-labelledby="load-start">
      <h3 id="load-start">${L('Connection and starting', '接线与启动')}</h3>
      <div class="form-grid">
      ${select(
        'start',
        l.start ?? (l.type === 'motor' ? motorStart : 'direct'),
        Object.entries(starts).map(([v, t]) => [v, L(...t)]),
      )}
      ${
        !sequencing ? '' : s.templateMode || s.inactive
          ? '<input name="step" type="hidden" value="1">'
          : select(
              'step',
              l.step,
              (steps.length ? steps : [1]).map((step) => [step, L('Step', '步骤') + ' ' + step]),
            )
      }
      ${engineering.phaseField(l, project, s.templateMode)}
      <div class="custom-start-fields full" hidden>${textInput('customStart', l.customStart || '', label('customStart'), true, true, 60)}${input('startFactor', l.startFactor ?? 3)}</div>
      <div class="current-fields full" hidden>${input('startAmps', l.startAmps ?? '', L('Use one motor’s line current at its actual connection voltage. Verify template data.', '请按实际接线电压填单台线电流。L–N 使用相电压，复用模板时请核对。'))}</div>
      <div class="start-pf-fields full" hidden>${input('startPf', l.startPf ?? '')}</div>
      <details class="full motor-explanation" hidden>
        <summary>${L('Starting current and multipliers', '启动电流与倍数说明')}</summary>
        <p class="net-note">${L(
          'Use known starting current and PF when available. Standard multipliers are estimates. Custom multipliers apply to full-load input kVA.',
          '优先填实测或厂家启动电流与启动功率因数。标准倍数为经验值，自定义倍数按满载输入 kVA 计算。',
        )}</p>
      </details>
      ${engineering.fields(l, s.templateMode)}
      ${distribution.sourceField(l)}</div></section></div>
        <div class="load-preview" tabindex="0" role="region" aria-label="${L('Live preview', '即时预览')}">
          <p id="load-warning" role="status" hidden></p>
          <output id="method-preview" aria-live="polite"></output>
        </div>
        <div class="modal-footer"><div id="modal-error" class="modal-error" role="alert"></div>${btn(L('Cancel', '取消'), 'close-modal')}<button type="submit" class="btn primary">${s.templateMode ? L('Save template', '保存模板') : L('Apply to schedule', '应用到清单')}</button></div></form>`,
    );
    const form = $('#load-form');
    if (!form) return;
    syncForm(form, s);
    s.initialInputs ??= draftKey(form);
  }

  function draftKey(form) {
    const { modalState: s } = getState();
    return JSON.stringify([
      [...new FormData(form)],
      s.draft.references,
      s.pointEditor?.draftKey(),
    ]);
  }
  function isDirty() {
    const { modalState: s } = getState();
    if (s?.kind !== 'load' || s.initialInputs === undefined) return false;
    const form = $('#load-form');
    return !!form && (draftKey(form) !== s.initialInputs || [...form.elements].some(el => el.validity?.badInput));
  }
  function confirmClose() {
    if (!isDirty()) return true;
    const warning = L('Discard unapplied changes to this load?', '确定放弃尚未应用的修改？');
    const note = features.projects === false ? '' :
      L(' The project draft does not include this dialog.', '项目草稿不包含此窗口内的内容。');
    return window.confirm(warning + note);
  }
  function smallPercentages(form) {
    const warnings = [];
    for (const key of ['demand', 'utilization', 'shaftLoad', 'pointEfficiency', 'drivenEfficiency']) {
      const field = form.elements[key];
      if (!field || field.disabled) continue;
      const value = field.valueAsNumber;
      if (!(value > 0 && value <= 1)) continue;
      warnings.push(L(
        `${label(key)} is ${value}% (${fmt(value / 100, 6)}). For ${fmt(value * 100, 4)}% enter ${fmt(value * 100, 4)}.`,
        `${label(key)}按 ${value}%（${fmt(value / 100, 6)}）计算。如需 ${fmt(value * 100, 4)}%，请填 ${fmt(value * 100, 4)}。`,
      ));
    }
    return warnings;
  }
  // Compare the saved data to the prospective save, never to a temporary type switch.
  function removedSettings(data) {
    const { modalState: s } = getState();
    const before = s.originalLoad;
    if ((!s.id && !s.templateId) || !before) return [];
    const removed = [];
    if (before.motorPoint && !data.motorPoint) removed.push(label('motorPoint'));
    if (before.motorPoint?.dutySelection && !data.motorPoint?.dutySelection)
      removed.push(L('zero-flow exclusions', '零流量排除记录'));
    if (before.method === 'utilization' && data.method !== 'utilization') removed.push('Ku / Kmax');
    if (before.demand && before.demand !== 100 && data.demand === undefined) removed.push('Kd');
    if (before.method === 'area' && data.method !== 'area') removed.push(L('area and density', '面积及功率密度'));
    if (data.method === 'area' && before.type) removed.push(L('equipment ratings', '设备额定参数'));
    if (['star', 'soft', 'vfd'].includes(before.start) && !E.electrical.motor(data))
      removed.push(L(...starts[before.start]));
    if (before.rechargeKw && !data.rechargeKw && data.type !== 'ups') removed.push(label('rechargeKw'));
    if (before.startAmps && !data.startAmps) removed.push(label('startAmps'));
    if (before.customStart && !data.customStart) removed.push(label('customStart'));
    if ((before.startSeconds && !data.startSeconds) || (before.secondSeconds && !data.secondSeconds))
      removed.push(L('timed starting stages', '分段启动参数'));
    return removed;
  }
  function confirmSave(form, data) {
    const messages = smallPercentages(form);
    const removed = removedSettings(data);
    if (removed.length) messages.push(L(
      'This change removes ' + removed.join(', ') + '.',
      '本次修改将移除' + removed.join('、') + '。',
    ));
    if (!messages.length) return true;
    return window.confirm([...messages, L('Apply these settings?', '确认应用当前设置？')].join('\n'));
  }
  function updateHints(form) {
    const warning = form.querySelector('#load-warning');
    if (!warning) return;
    const messages = smallPercentages(form);
    warning.hidden = !messages.length;
    warning.textContent = messages.join(' ');
  }
  function rowBasis(load, x) {
    if (load.motorPoint || x.inputKw == null) return '';
    const factors = [];
    if (x.method === 'demand') factors.push(`Kd ${load.demand}%`);
    if (x.method === 'utilization') factors.push(`Ku ${load.utilization}%`, `Kmax ${load.maxFactor}`);
    if (!factors.length) return '';
    const base = fmt(x.inputKw - x.rechargeKw, 3);
    const extra = x.rechargeKw ? ` + ${fmt(x.rechargeKw, 3)} kW` : '';
    return L('Full-load input ', '满载输入 ') + `${base} kW × ${factors.join(' × ')}${extra}\n`;
  }
  function previewLoad(f) {
    const { project, modalState } = getState();
    distribution.refreshRefs(f);
    updateHints(f);
    const preview = f.querySelector('#method-preview');
    preview.removeAttribute?.('data-estimate');
    const { blocked, curve } = modalState.pointEditor?.preview(f) ?? {};
    if (blocked) {
      preview.setAttribute('data-estimate', 'true');
      preview.textContent = blocked;
      return;
    }
    let point;
    try {
      const data = loadFormData(f, curve);
      if (data.motorPoint) {
        point = modalState.pointEditor.describe(data, project);
        if (point.estimate) preview.setAttribute?.('data-estimate', 'true');
      }
      const load = E.cleanLoad({ ...data, name: 'Preview' });
      if (!modalState.templateMode && project.phases === 1 && load.phase)
        throw new E.ValidationError('inconsistent', 'phase');
      const x = E.loadPower(load, project);
      const average = x.averageKw == null ? '' : `${L('Mean', '平均有功')} ${fmt(x.averageKw, 2)} kW · `;
      const power = point?.power ?? `${L('Calculated load', '计算负荷')} ${fmt(x.p, 2)} kW`;
      const warning = x.checkFactors ? ' · ' + factorWarning() : '';
      preview.textContent = rowBasis(load, x) +
        `${project.network && !modalState.templateMode ? L('Before group adjustments · ', '整组调整前 · ') : ''}${average}${power} · ${fmt(x.q, 2)} kvar · ${fmt(x.s, 2)} kVA${warning}`;
      if (load.thdi !== undefined)
        preview.textContent += ` · ${L('True PF', '真实 PF')} ${fmt(x.p / x.s, 4)}`;
      if (x.start) preview.textContent += ` · ${L('Initial start', '首段启动')} ${fmt(x.startS, 2)} kVA` +
        (x.start.factor ? ` (${x.start.factor}×)` : '');
      const contribution = distribution.preview(load, data.nodeId);
      if (contribution) preview.textContent += '\n' + contribution;
      if (point) preview.textContent += point.notes;
    } catch (e) {
      if (!(e instanceof E.ValidationError)) throw e;
      if (motorError(e)) {
        preview.textContent = motorError(e);
        return;
      }
      if (e.field === 'phase' && e.code === 'inconsistent') {
        preview.textContent = L('Single-phase supply. Set phase to follow the supply.', '当前为单相供电，请将相别改为“跟随供电”。');
        return;
      }
      const message = errorText(e);
      preview.textContent = point ? point.power + ' · ' + message + point.notes : message;
    }
  }

  function syncForm(form, state) {
    const pointActive = state.equipmentEditor.sync(form);
    state.powerBasis = form.elements.powerBasis.value;
    state.pointEditor?.sync(form, pointActive);
    previewLoad(form);
  }

  function onInput(field) {
    const { modalState } = getState();
    if (field.tagName === 'INPUT') {
      modalState.equipmentEditor.onInput(field);
      if (modalState.pointEditor && field.closest('.point-options')) modalState.pointEditor.onInput(field);
    }
    if (field.tagName === 'INPUT' || (field.tagName === 'TEXTAREA' && field.name)) previewLoad(field.form);
  }

  function onChange(field) {
    const { modalState } = getState();
    if (['nodeId', 'step', 'pfBasis', 'phase'].includes(field.name)) return previewLoad(field.form);
    if (modalState.pointEditor && field.tagName === 'SELECT' && field.closest('.point-options')) {
      modalState.pointEditor.onChange(field);
    } else if (!modalState.equipmentEditor.onChange(field)) return;
    syncForm(field.form, modalState);
  }

  return { renderLoadModal, onInput, onChange, read: loadFormData, isDirty, confirmClose, confirmSave };
};
