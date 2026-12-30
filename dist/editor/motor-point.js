'use strict';
globalThis.LoadCalcMotorPointEditor = function (ui, { savedPoint, previewLoad, normalizeNumbers }) {
  const { E, L, fmt, fieldHint, input, select } = ui;
  const testFields = ['noLoadKw', 'noLoadAmps', 'lineResistance'];
  const percent = n => (n < 0 ? '−' : n > 0 ? '+' : '') + fmt(Math.abs(n), 3) + '%';
  const picker = LoadCalcDutyPicker(ui, { savedSelection: savedPoint?.dutySelection, percent, previewLoad });
  const pump = LoadCalcPumpEditor(ui, { savedPoint, percent });

  function shaftHint(source) {
    switch (source) {
      case 'torque': return L('Use simultaneous motor torque and speed readings.', '填同一时刻、同一台电机轴的扭矩与转速。');
      case 'pump':
      case 'fan': return L('Direct coupling only. Use both efficiencies at the same duty point. Errors can compound.', '仅限直联。设备与电机效率取同一工况，估算误差会叠加。');
      case 'slip': return L('Verify full-load slip and nameplate speed. Review estimates below 50%. Excludes VFDs, wound rotors and synchronous motors.', '核准满载滑差与铭牌转速。估值低于 50% 请复核。变频、绕线转子及同步电机不适用。');
      case 'input': return L('Requires MotorMaster+ or measured P₀. Light load can amplify errors. Validate with separate readings.', '依赖 MotorMaster+ 或实测 P₀。轻载可能放大误差，反推读数不能用于独立验证。');
      case 'current': return L('Low confidence. Current ratio is unreliable at light load. Even ratios above 50% can hide light loading.', '低置信度粗估。励磁电流会使轻载估值严重偏高，即使电流比达到 50% 也不能排除轻载。');
      case 'design': return L('Check the assumed load against operating data.', '请用运行数据复核假定负载率。');
      default: return '';
    }
  }
  function fields(l) {
    const value = (k) => l[k] ?? l.motorPoint?.[k] ?? '';
    return `<div class="full point-options" hidden><div class="form-grid">
      ${select('shaftSource', value('shaftSource'), [
        ['', L('Manual · unspecified', '手填 · 来源未注明')],
        ['torque', L('A · Torque and speed', 'A · 实测扭矩与转速')],
        ['pump', L('B · Pump duty point', 'B · 泵工艺参数')],
        ['fan', L('B · Fan duty point', 'B · 风机工艺参数')],
        ['slip', L('C · Slip estimate', 'C · 滑差估算')],
        ['input', L('D · Infer from input kW', 'D · 电输入反推')],
        ['current', L('E · Current ratio (rough)', 'E · 电流比粗估')],
        ['design', L('F · Design or experience', 'F · 设计或经验值')],
      ])}
      ${input('shaftLoad', value('shaftLoad'), L('Enter 50 for 50%. ', '50% 填 50。') + fieldHint('shaftLoad'))}
      <p class="full notice blue" id="shaft-hint" role="status" hidden></p>
      ${pump.flowControls(l)}
      ${picker.fields()}
      ${input('torqueNm', value('torqueNm'))}
      ${input('flowM3h', value('flowM3h'))}
      ${pump.headFields(l)}
      ${input('pressurePa', value('pressurePa'), L('Match total or static pressure to the efficiency basis.', '全压或静压须与风机效率口径一致。'))}
      ${pump.curveControl(l)}
      ${input('drivenEfficiency', value('drivenEfficiency'))}
      ${select('drivenEfficiencySource', value('drivenEfficiencySource'), [
        ['', L('Source unspecified', '来源未注明')],
        ['manufacturer', L('Manufacturer at this duty point', '厂家工作点数据')],
        ['measured', L('Measured at this duty point', '工作点实测')],
        ['estimated', L('Estimated or transferred', '估算或借用其他工况')],
      ])}
      ${select('drivenCondition', value('drivenCondition'), LoadCalcMotorLabels({ L, fmt }).conditions)}
      ${pump.curveFields(l)}
      ${select('slipDuty', value('slipDuty'), [
        ['', L('Confirm applicability', '请确认适用条件')],
        ['fixedCage', L('Fixed frequency, constant torque, cage induction', '工频恒转矩笼型感应电机')],
      ])}
      ${input('syncRpm', value('syncRpm'))}
      ${input('rpm', value('rpm'))}
      ${input('fullSlip', value('fullSlip'), L('Enter 3 for 3%.', '3% 填 3。'))}
      ${input('measuredKw', value('measuredKw'))}
      ${input('runAmps', value('runAmps'))}
      ${input('ratedAmps', value('ratedAmps'), L('Same motor, voltage and connection.', '使用同一台电机、相同电压及接法。'))}
      ${select('efficiencySource', value('efficiencySource'), [
        ['', L('Auto · enter η or estimate', '自动 · 有值用输入，留空估算')],
        ['manufacturer', L('Manufacturer at this load', '厂家工作点数据')],
        ['measured', L('Measured at this load', '工作点实测')],
        ['nameplate', L('Nameplate at this load', '铭牌明确列出该负载点')],
        ['curve', L('MotorMaster+ estimate', 'MotorMaster+ 曲线估算')],
        ['noLoad', L('Estimate from measured no-load input', '用实测空载输入估算')],
      ])}
      ${select('poles', value('poles'), [
        ['', L('Unknown · assume 4 for curve', '未知 · 曲线按 4 极估算')],
        ...[2, 4, 6, 8].map((n) => [n, String(n)]),
      ])}
      ${select('ratedClass', value('ratedClass'), [
        ['', L('Enter rated efficiency', '自行填写额定效率')],
        ...['IE2', 'IE3', 'IE4'].map((c) => [c, c + L(' minimum · 50 Hz, 4 poles', ' 下限 · 50 Hz 四极')]),
      ])}
      ${input('pointEfficiency', value('pointEfficiency'), fieldHint('pointEfficiency'), false)}
      ${input('ratedPf', value('ratedPf'), fieldHint('ratedPf'))}
      ${input('noLoadKw', value('noLoadKw'), L('At rated voltage and frequency, uncoupled. Include all motor losses.', '额定电压、频率下脱开负载，填电机总输入。'))}
      ${input('noLoadAmps', value('noLoadAmps'), L('Optional pair for a balanced three-phase motor.', '选填，限平衡三相，与端子间电阻成对填写。'), false)}
      ${input('lineResistance', value('lineResistance'), L('DC resistance between line terminals at test temperature.', '试验温度下两线端间直流电阻。'), false)}
    </div></div>`;
  }

  function sync(f, active) {
    const el = f.elements;
    const box = f.querySelector('.point-options');
    box.hidden = !active;
    const split = el.efficiencySource.value === 'noLoad';
    const source = el.shaftSource.value;
    const keys = E.shaftFields[source || 'design'];
    const hint = f.querySelector('#shaft-hint');
    hint.textContent = shaftHint(source);
    hint.hidden = !active || !hint.textContent;
    const { manualDuty, visible } = pump.sync(f, active && source === 'pump');
    picker.sync(f, active && manualDuty ? source : '');

    function shown(name) {
      if (Object.hasOwn(visible, name)) return visible[name];
      if (E.shaftKeys.includes(name)) return keys.includes(name);
      if (['drivenEfficiencySource', 'drivenCondition'].includes(name)) return keys.includes('drivenEfficiency');
      if (testFields.includes(name)) return split;
      if (name === 'pointEfficiency') return !split && el.efficiencySource.value !== 'curve';
      return true;
    }
    for (const field of box.querySelectorAll('input,select')) {
      if (field.closest('.pump-pressure, #pump-flow, #duty-picker')) continue;
      field.disabled = !active || !shown(field.name);
      field.closest('.field').hidden = field.disabled;
    }
    const knownCurrent = el.start.value === 'current';
    el.ratedPf.required = active && !knownCurrent;
    el.ratedPf.closest('.field').querySelector('.hint').textContent = knownCurrent
      ? L('Optional with known starting current.', '已知启动电流时可留空。')
      : fieldHint('ratedPf');
    el.shaftLoad.min = split ? 0 : E.fields.shaftLoad.min;
    el.pointEfficiency.required = !!el.efficiencySource.value && !el.pointEfficiency.disabled;
    if (active && el.ratedClass.value) {
      el.efficiency.disabled = true;
      el.efficiency.closest('.field').hidden = true;
    }
  }

  function read(form, data, project, curve) {
    const point = data.shaftSource === 'pump' ? pump.read(form, data, curve) : {};
    if (data.start === 'current' && data.ratedPf === '') delete data.ratedPf;
    for (const k of ['shaftSource', 'drivenEfficiencySource', 'drivenCondition', 'minFlowM3h',
      'ratedClass', 'poles', 'pointEfficiency', ...testFields])
      if (data[k] === '') delete data[k];
    if (data.poles !== undefined) data.poles = Number(data.poles);
    if (!data.efficiencySource) {
      if (data.pointEfficiency === undefined) data.efficiencySource = 'curve';
      else if (data.ratedClass || data.poles) data.efficiencySource = 'unknown';
      else delete data.efficiencySource;
    }
    if (data.ratedClass) {
      data.efficiency = E.ratedLimit(+data.kw, data.ratedClass, data.poles, project.frequency,
        data.phase ? 1 : project.phases);
    }
    for (const key of E.pointKeys) {
      if (key in data) point[key] = data[key];
      delete data[key];
    }
    normalizeNumbers(point);
    const selection = picker.selectionFor(point);
    if (selection) point.dutySelection = selection;
    // A motor point replaces the generic coefficient and its parameter references.
    data.method = 'demand';
    data.motorPoint = point;
    delete data.references;
  }

  function pointPreview(x, labels) {
    return `${labels.summary(x)}\n${L('Shaft output', '轴输出')} ${fmt(x.shaftKw, 2)} kW · ${L('Losses', '损耗')} ${fmt(x.lossKw, 2)} kW · ${L('Running input', '运行电输入')} ${fmt(x.p, 2)} kW`;
  }
  function describe(data, project) {
    const point = E.motorOperatingPoint(data, project);
    const labels = LoadCalcMotorLabels({ L, fmt });
    return {
      estimate: point.method !== 'direct' || !!point.ratedClass || !['unknown', 'torque'].includes(point.shaftSource),
      power: pointPreview(point, labels),
      notes: '\n' + labels.editorNotes(point) +
        (point.ratedClass ? ` · ${L('Rated efficiency', '额定效率')} ${data.efficiency}%` : ''),
    };
  }

  function onInput(field) {
    picker.onInput(field);
    pump.onInput(field);
  }

  function onChange(field) {
    picker.onChange(field);
    pump.onChange(field);
    if (field.name === 'shaftSource' && ['pump', 'fan'].includes(field.value)) {
      // Require a fresh attribution when moving between equipment types.
      const controls = field.form.elements;
      const previous = !controls.headMode.disabled ? 'pump' : !controls.pressurePa.disabled ? 'fan' : null;
      if (previous !== field.value) {
        controls.drivenCondition.value = '';
        controls.minFlowM3h.value = '';
        if (controls.drivenEfficiencySource.value) {
          controls.drivenEfficiency.value = '';
          controls.drivenEfficiencySource.value = '';
        }
      }
    }
  }

  return { fields, sync, read, describe, preview: pump.preview, draftKey: picker.draftKey, onInput, onChange };
};
