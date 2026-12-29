'use strict';
globalThis.LoadCalcProfileEditor = function ({ L, esc, btn }, actions, settings, hasReadings) {
  const { modal, state, edit, commit } = actions;
  const TS = LoadCalcTimeSeries;
  const action = (label, key, icon, attrs = '') => btn(label, 'sim-' + key, icon, 'small', attrs);
  function numeric(label, name, value, min, max, step = '1') {
    return `<label>${label}<input required type="number" name="${name}" value="${esc(value)}"
      min="${min}" max="${max}" step="${step}"></label>`;
  }
  function stateRow(s, i, count) {
    const at = `data-index="${i}"`;
    const pos = `${i + 1} / ${count}`;
    return `<fieldset class="sim-state"><legend>${L('State', '运行状态')} ${pos}</legend>
      <div class="sim-state-fields">
      <label>${L('Name', '名称')}<input name="name" value="${esc(s.name)}" required maxlength="60"></label>
      ${numeric(L('Seconds', '持续秒数'), 'seconds', s.seconds, 1, TS.limits.seconds)}
      ${numeric(L('Total kW', '总输入 kW'), 'kw', s.kw, 0, TS.limits.kw, 'any')}
      ${numeric(L('Disp. PF', '位移 PF'), 'pf', s.pf, 0.1, 1, 'any')}
      </div><div class="actions">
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
      title = L('Operating cycle', '编辑周期') + ' · ' + esc(load.name);
      body = `${numeric(L('Start offset (s)', '首次投入时间（秒）'), 'offset', draft.offset, 0, TS.limits.seconds)}
        <p>${L('Cycle shared across modes. Enter total AC input including recharge. Use 0 kW for off.', '各工况共用此周期。填写整行交流输入功率（含回充），停机填 0 kW。')}</p>
        ${states.map((s, i) => stateRow(s, i, states.length)).join('')}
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
      const row = state().result.rows.find((r) => r.load.id === id);
      const kw = Math.min(TS.limits.kw, +row.p.toPrecision(10));
      const pf = row.p ? Math.max(0.1, +(row.p / Math.hypot(row.p, row.q)).toPrecision(8)) : 1;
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
    if (action === 'sim-add') {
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
