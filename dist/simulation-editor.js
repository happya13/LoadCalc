'use strict';
globalThis.LoadCalcProfileEditor = function ({ L, esc, btn, fmt }, actions, settings, hasReadings, reviewNote) {
  const { modal, state, edit, commit } = actions;
  const TS = LoadCalcTimeSeries;
  const action = (label, key, icon, attrs = '') => btn(label, 'sim-' + key, icon, 'small', attrs);
  function numeric(label, name, value, min, max, step = '1') {
    return `<label>${label}<input required type="number" name="${name}" value="${esc(value)}"
      min="${min}" max="${max}" step="${step}"></label>`;
  }
  const reference = (id) => TS.cycleReference(state().result.rows.find((row) => row.load.id === id));
  const canPrefill = ({ kw, pf }) => kw !== '' && pf !== '';
  function sourceNote(id, basis) {
    const initial = !settings().profiles.some((p) => p.id === id);
    const display = (p, factor) => `${fmt(p, 6)} kW · PF ${fmt(factor, 6)}`;
    return `<div class="sim-basis">
      <div><b>${L('Steady contribution after Kp and Kq', '稳态贡献（计入 Kp、Kq）')}</b> ${display(basis.kw, basis.pf)}</div>
      <div><b>${L('Local demand before Kp and Kq', '本地需求（未乘 Kp、Kq）')}</b> ${display(basis.localKw, basis.localPf)}</div>
      ${initial ? L('The initial state is prefilled from the steady contribution.', '首个状态初始按稳态贡献预填。') : ''}
      ${!canPrefill(TS.cyclePrefill(basis)) ? `<div class="sim-warning">${L('The steady contribution is outside the cycle limits. Verify the total input and displacement PF before applying.',
        '稳态贡献超出周期允许范围。应用前请核对总输入功率和位移 PF。')}</div>` : ''}
      </div>`;
  }
  function stateRow(s, i, count, basis) {
    const at = `data-index="${i}"`;
    const pos = `${i + 1} / ${count}`;
    const steady = TS.cyclePrefill(basis);
    const local = TS.cyclePrefill(basis, true);
    const offerLocal = canPrefill(local) && (local.kw !== steady.kw || local.pf !== steady.pf);
    return `<fieldset class="sim-state"><legend>${L('State', '运行状态')} ${pos}</legend>
      <div class="sim-state-fields">
      <label>${L('Name', '名称')}<input name="name" value="${esc(s.name)}" required maxlength="60"></label>
      ${numeric(L('Seconds', '持续秒数'), 'seconds', s.seconds, 1, TS.limits.seconds)}
      ${numeric(L('Total kW', '总输入 kW'), 'kw', s.kw, 0, TS.limits.kw, 'any')}
      ${numeric(L('Disp. PF', '位移 PF'), 'pf', s.pf, 0.1, 1, 'any')}
      </div><div class="actions">
      ${canPrefill(steady) ? action(L('Use steady contribution', '按稳态贡献重置'), 'steady', '', at) : ''}
      ${offerLocal ? action(L('Use local demand', '按本地需求重置'), 'local', '', at) : ''}
      ${i ? action(L('Up', '上移'), 'up', 'up', at) : ''}
      ${i < count - 1 ? action(L('Down', '下移'), 'down', 'down', at) : ''}
      ${count > 1 ? action(L('Remove', '删除'), 'drop', 'trash', at) : ''}
      </div></fieldset>`;
  }
  function dialog(draft) {
    const { kind, id, states } = draft;
    const load = state().project.loads.find((l) => l.id === id);
    let title, body;
    if (kind === 'settings') {
      title = L('Simulation period', '设置时段');
      body = `<div class="sim-state-fields sim-pair">
        ${numeric(L('Duration (s)', '仿真时长（秒）'), 'duration', draft.duration, 1, TS.limits.seconds)}
        ${numeric(L('Demand interval (s)', '需量窗口（秒）'), 'interval', draft.interval, 1, TS.limits.seconds)}
        </div>
        ${hasReadings() ? `<p>${L('Changing the period clears meter readings.', '更改时段会清除实测读数。')}</p>` : ''}`;
    } else if (kind === 'profile') {
      const basis = reference(id);
      title = L('Operating cycle', '编辑周期') + ' · ' + esc(load.name);
      body = `${reviewNote(id)}${sourceNote(id, basis)}
        <p>${L('Each state uses total AC input for the row including recharge. Use 0 kW for off. Saved kW and PF stay independent across modes. Quantity, efficiency and demand or distribution factors are not applied again.',
          '每个状态填整行交流输入（含回充），停机填 0 kW。保存后，各工况共用独立的 kW 和位移 PF，不再折算台数、效率、负载系数或配电系数。')}</p>
        ${numeric(L('Start offset (s)', '首次投入时间（秒）'), 'offset', draft.offset, 0, TS.limits.seconds)}
        <small>${L('Reset affects only this state’s kW and PF. Check measured values before applying.', '重置仅替换所选状态的 kW 和位移 PF。应用前请核对实测值。')}</small>
        ${states.map((s, i) => stateRow(s, i, states.length, basis)).join('')}
        ${states.length < TS.limits.states ? action(L('Add state', '新增状态'), 'add', 'plus') : ''}`;
    } else {
      title =
        kind === 'clear'
          ? L('Remove simulation settings?', '移除时序配置？')
          : L('Remove this cycle?', '移除此周期？');
      body =
        kind === 'clear'
          ? L(
              'Removes all cycles and period settings. Steady-state and startup calculations stay unchanged.',
              '删除全部周期和时段设置，保留稳态和启动计算。',
            )
          : esc(load.name) +
            L(' will use its static contribution across all modes.', ' 将在所有工况恢复使用稳态贡献。');
    }
    modal(
      title,
      `<form id="sim-form" data-kind="${kind}" data-id="${esc(id)}">
      <div class="modal-body">${body}<div id="modal-error" class="modal-error" role="alert"></div></div>
      <div class="modal-footer">${btn(L('Cancel', '取消'), 'close-modal')}
        <button type="submit" class="btn primary">${kind === 'settings' || kind === 'profile' ? L('Apply and run', '应用并重算') : L('Confirm removal', '确认移除')}</button>
      </div></form>`,
    );
  }
  function read() {
    const form = document.querySelector('#sim-form');
    const { kind, id } = form.dataset;
    const draft = { kind, id };
    const values = (root) =>
      Object.fromEntries(
        Array.from(root.querySelectorAll('input'), (el) => [
          el.name,
          el.type === 'number' && el.value !== '' ? el.valueAsNumber : el.value,
        ]),
      );
    if (kind === 'profile') {
      draft.offset = form.elements.offset.value === '' ? '' : form.elements.offset.valueAsNumber;
      draft.states = Array.from(form.querySelectorAll('fieldset'), values);
    } else if (kind === 'settings') Object.assign(draft, values(form));
    return draft;
  }
  function submit() {
    const { kind, id, offset, states, duration, interval } = read();
    if (kind === 'clear') return commit(null);
    const next = { ...settings() };
    if (kind === 'settings') Object.assign(next, { duration, interval });
    else {
      next.profiles = next.profiles.filter((p) => p.id !== id);
      if (kind === 'profile') next.profiles.push({ id, offset, states });
    }
    commit(TS.normalize(next, state().project));
  }
  function handle({ action, id, index }) {
    const config = settings();
    if (action === 'sim-settings') return edit({ kind: 'settings', ...config });
    if (action === 'sim-clear') return edit({ kind: 'clear' });
    if (action === 'sim-remove') return edit({ kind: 'remove', id });
    if (action === 'sim-edit') {
      const found = config.profiles.find((p) => p.id === id);
      if (found) return edit({ kind: 'profile', ...found });
      const { kw, pf } = TS.cyclePrefill(reference(id));
      return edit({
        kind: 'profile',
        id,
        offset: 0,
        states: [{ name: L('Running', '运行'), seconds: 3600, kw, pf }],
      });
    }
    const draft = read(),
      states = draft.states;
    let i = Number(index);
    if (action === 'sim-steady' || action === 'sim-local') {
      const values = TS.cyclePrefill(reference(draft.id), action === 'sim-local');
      if (!canPrefill(values)) return;
      Object.assign(states[i], values);
    } else if (action === 'sim-add') {
      i = states.length;
      states.push({ name: L('Off', '停机'), seconds: 900, kw: 0, pf: 1 });
    } else if (action === 'sim-drop') states.splice(i, 1);
    else {
      const j = action === 'sim-up' ? i - 1 : i + 1;
      [states[i], states[j]] = [states[j], states[i]];
      i = j;
    }
    edit(draft);
    const field = document.querySelectorAll('.sim-state input[name=name]')[Math.min(states.length - 1, i)];
    field?.focus();
  }
  return { read, submit, handle, dialog };
};
