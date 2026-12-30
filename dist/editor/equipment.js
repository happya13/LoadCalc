'use strict';
// Device defaults and temporary switches belong to a single dialog, including language changes.
globalThis.LoadCalcEquipmentEditor = function (
  { E, L, label, methodHints, starts, engineering, distribution },
  { defaults, pointMethod, sequencing, existing, kwEdited, effEdited, pfEdited },
) {
  const { equipment = E.equipmentDefaults, motorStart = 'direct' } = defaults;
  const state = { kwEdited, effEdited, pfEdited };
  const kwHint = () => L('For electrical input, set efficiency to 100%.', '填电输入时，效率设为 100%。');

  function isMotor(inputs) {
    return inputs.type.value === 'motor' ||
      (inputs.type.value === 'custom' && inputs.behavior.value === 'motor');
  }
  function switchEquipment(inputs) {
    const motor = isMotor(inputs);
    if (!existing && !state.kwEdited)
      inputs.kw.value = equipment[inputs.type.value].kw;
    if (state.wasMotor && !motor) {
      // Only the type change forces these controls to fall back. A subsequent
      // explicit method or start choice takes precedence over this snapshot.
      state.pausedMotor = {
        method: inputs.method.value,
        start: inputs.start.value,
        powerBasis: inputs.powerBasis.value,
        efficiency: inputs.efficiency.value,
        pf: inputs.pf.value,
      };
    }
    if (!state.wasMotor && motor && state.pausedMotor) {
      const previous = state.pausedMotor;
      if (previous.method) inputs.method.value = previous.method;
      if (previous.start) inputs.start.value = previous.start;
      if (previous.efficiency !== undefined) {
        inputs.efficiency.value = previous.efficiency;
        inputs.powerBasis.value = previous.powerBasis;
      }
      if (previous.pf !== undefined) inputs.pf.value = previous.pf;
      delete state.pausedMotor;
      return;
    }
    if (existing) return;
    const defaults = equipment[inputs.type.value];
    if (motor && !state.wasMotor && inputs.start.value === 'direct') inputs.start.value = motorStart;
    if (!state.effEdited) {
      inputs.efficiency.value = defaults.efficiency;
      inputs.powerBasis.value = 'output';
    }
    if (!state.pfEdited) inputs.pf.value = defaults.pf;
  }
  function switchPowerBasis(inputs) {
    const input = inputs.powerBasis.value === 'input';
    if (input) state.outputEfficiency = inputs.efficiency.value;
    inputs.efficiency.value = input ? '100' : state.outputEfficiency ?? '';
    state.effEdited = true;
  }
  function switchMethod(inputs) {
    const point = inputs.method.value === pointMethod;
    // An electrical-input rating cannot stand in for shaft output, even at 100% efficiency.
    const electrical = isMotor(inputs) && inputs.powerBasis.value === 'input';
    if (electrical && point) {
      state.inputKw = inputs.kw.value;
      inputs.kw.value = state.shaftRating?.kw ?? '';
      inputs.efficiency.value = state.shaftRating?.efficiency ?? '';
    } else if (electrical && state.inputKw !== undefined) {
      state.shaftRating = { kw: inputs.kw.value, efficiency: inputs.efficiency.value };
      inputs.kw.value = state.inputKw;
      inputs.efficiency.value = '100';
      delete state.inputKw;
    }
    if (existing) return;
    const defaults = point ? null : equipment[inputs.type.value];
    if (!state.effEdited && !electrical) inputs.efficiency.value = defaults?.efficiency ?? '';
    if (!state.pfEdited) inputs.pf.value = defaults?.pf ?? '';
  }
  function syncPowerFields(form, motor, point, hasEquipment) {
    const inputs = form.elements;
    const ups = inputs.type.value === 'ups';
    const basis = inputs.powerBasis;
    basis.disabled = !hasEquipment || point || (!motor && !ups);
    basis.closest('.field').hidden = basis.disabled;
    basis.options[0].textContent = motor ? L('Nameplate shaft output', '铭牌轴功率') : L('UPS output', 'UPS 输出功率');
    if (!basis.disabled && inputs.efficiency.valueAsNumber !== 100) basis.value = 'output';
    const electrical = !basis.disabled && basis.value === 'input';
    inputs.efficiency.readOnly = electrical;
    const title = key => form.querySelector(`label[for="f-${key}"]`);
    title('kw').textContent = electrical ? L('Full-load input per unit', '单台满载电输入')
      : motor ? L('Rated shaft output per motor', '单机额定轴功率')
      : ups ? L('Output per UPS', '单台 UPS 输出功率') : label('kw');
    title('qty').textContent = point ? L('Running motors', '运行台数') : label('qty');
    title('efficiency').textContent = electrical ? L('Input already known', '已知电输入，免折算')
      : motor ? L('Rated efficiency', '额定效率') : label('efficiency');
    title('pf').textContent = point ? L('PF at this load', '工作点运行功率因数') : label('pf');
    const hint = inputs.kw.closest('.field').querySelector('.hint');
    hint.textContent = point ? L('Group identical ratings and duties only.', '仅合并同额定参数、同工况的电机。')
      : electrical ? L('Check the kW value. No efficiency adjustment.', '请核对 kW 数值，不再折算效率。')
      : motor || ups ? L('Electrical input = output ÷ efficiency.', '满载电输入 = 输出功率 ÷ 效率。')
      : kwHint();
  }

  function sync(f) {
    const motor = isMotor(f.elements);
    state.wasMotor = motor;
    const method = f.elements.method;
    const option = method.querySelector(`option[value="${pointMethod}"]`);
    if (option) option.disabled = !motor;
    if (!motor && method.value === pointMethod) method.value = 'demand';
    const point = method.value === pointMethod;
    const rule = point ? { equipment: true, keys: [], labelKey: pointMethod } : E.methods[method.value];
    const areaMode = !rule.equipment;
    const hint = f.querySelector('#method-hint');
    hint.hidden = ['demand', 'utilization'].includes(method.value);
    hint.textContent = hint.hidden ? '' : L(...methodHints[rule.labelKey]);
    const activeKeys = new Set([...rule.keys, ...(rule.equipment ? E.equipmentKeys : [])]);
    for (const key of [...E.equipmentKeys, ...E.methodKeys]) {
      const field = f.elements[key];
      const active = activeKeys.has(key);
      field.closest('.field').hidden = !active;
      field.disabled = !active;
    }
    syncPowerFields(f, motor, point, rule.equipment);
    if (f.elements.parameter) {
      f.elements.parameter.disabled = point;
      f.elements.parameter.closest('.field').hidden = point;
    }
    f.querySelector('.motor-explanation').hidden = areaMode || !motor;
    const select = f.elements.start;
    for (const option of select.options)
      option.hidden = !motor && !['direct', 'custom'].includes(option.value);
    select.options[0].textContent = motor ? L(...starts.direct) : L('Normal connection', '常规投入');
    if (!motor && select.value !== 'custom') select.value = 'direct';
    for (const [selector, active] of [
      ['.custom-type-fields', f.elements.type.value === 'custom'],
      ['.ups-fields', f.elements.type.value === 'ups'],
      ['.custom-start-fields', select.value === 'custom'],
      ['.current-fields', select.value === 'current'],
      ['.start-pf-fields', ['current', 'custom'].includes(select.value)],
    ]) {
      const area = f.querySelector(selector);
      area.hidden = areaMode || !active;
      area.querySelectorAll('input,select').forEach((el) => (el.disabled = area.hidden));
    }
    engineering.sync(f, sequencing && motor && !areaMode);
    return point;
  }

  function onInput(field) {
    if (state.pausedMotor) {
      if (['pf', 'efficiency'].includes(field.name)) delete state.pausedMotor[field.name];
      if (E.methodKeys.includes(field.name)) delete state.pausedMotor.method;
    }
    if (field.name === 'kw') state.kwEdited = true;
    if (field.name === 'pf') state.pfEdited = true;
    if (field.name === 'efficiency') state.effEdited = true;
  }
  function onChange(field) {
    const inputs = field.form.elements;
    if (state.pausedMotor) {
      if (['method', 'parameter'].includes(field.name)) delete state.pausedMotor.method;
      if (field.name === 'start') delete state.pausedMotor.start;
      if (field.name === 'powerBasis') delete state.pausedMotor.efficiency;
    }
    if (field.name === 'parameter') distribution.applyRef(field.form);
    else if (field.name === 'type' || field.name === 'behavior') switchEquipment(inputs);
    else if (field.name === 'powerBasis') switchPowerBasis(inputs);
    else if (field.name === 'method') switchMethod(inputs);
    else if (!['start', 'timing'].includes(field.name)) return false;
    return true;
  }

  return { kwHint, sync, onInput, onChange };
};
