'use strict';
// One instance per load dialog. Raw samples stay here, outside FormData and project files.
globalThis.LoadCalcDutyPicker = function (
  { E, L, label, fmt, motorError },
  { savedSelection, percent, previewLoad },
) {
  let draft;
  let selection = savedSelection;
  let refresh;

  function fields() {
    return `<details class="full eng-box" id="duty-picker" hidden></details>
      <p class="full notice" id="duty-review" role="status" hidden>${L(
        'Before saving, check both efficiencies and their sources at the new duty point. Record the sampling period with the source.',
        '保存前请按新工况复核设备效率、电机效率及各自来源，建议在参数依据中注明采样时段。',
      )}</p>`;
  }

  function sync(f, kind) {
    const picker = f.querySelector('#duty-picker');
    const review = f.querySelector('#duty-review');
    const pump = kind === 'pump';
    picker.hidden = !pump && kind !== 'fan';
    if (picker.hidden) {
      refresh = undefined;
      picker.ontoggle = null;
      picker.replaceChildren();
      picker.open = false;
      review.hidden = true;
      return;
    }
    if (draft?.kind !== kind) draft = { kind, raw: '', open: false };
    const state = draft;
    if (picker.dataset.kind === kind && picker.firstChild) return;
    picker.dataset.kind = kind;
    const key = pump ? 'headM' : 'pressurePa';
    const product = pump ? 'Q × H' : 'Q × Δp';
    const columns = pump ? L('Flow (m³/h), total head (m)', '流量 (m³/h)，总扬程 (m)')
      : L('Flow (m³/h), pressure rise (Pa) on the efficiency basis', '风量 (m³/h)，与效率口径一致的压升 (Pa)');
    picker.innerHTML = `<summary>${L('Choose a representative duty point from readings', '从现场读数选取代表工况')}</summary>
      <p class="net-note">${L(
        'One direct-coupled unit, one steady operating state and stable density. Sample both values together at equal intervals.',
        '同一台直联设备、同一稳定工况、密度稳定。两项读数等间隔同步采样。',
      )}</p>
      <label for="duty-readings">${columns}</label>
      <textarea id="duty-readings" rows="4" spellcheck="false" autocomplete="off" aria-describedby="duty-format duty-preview"></textarea>
      <p class="net-note" id="duty-format">${L(
        `2–10,000 rows, no header, commas or tabs. Selects the row nearest mean ${product}. Only fluid power deviation is known. Electrical error and peaks are unknown. Samples are discarded on close.`,
        `2–10,000 行，无表头，逗号或制表符分列。选取 ${product} 最接近均值的原始行。偏差仅反映流体功率，不能推断电输入误差或峰值。采样表不保存。`,
      )}</p>
      ${pump ? `<div class="net-checks"><label for="duty-zero"><input type="checkbox" id="duty-zero" ${state.excludeZeroFlow ? 'checked' : ''}>
        ${L('Exclude zero-flow rows for this pump. Select normal duty only and save the excluded row numbers.',
          '本台泵仅选正常工况，批量排除零流量行并记录原行号。')}</label></div>` : ''}
      <p id="duty-preview" role="status"></p>
      <button id="duty-apply" class="btn small" type="button" disabled>${L('Use this pair in draft', '将这组读数带入草稿')}</button>`;
    const readings = picker.querySelector('#duty-readings');
    const exclude = picker.querySelector('#duty-zero');
    const preview = picker.querySelector('#duty-preview');
    const apply = picker.querySelector('#duty-apply');
    function suggest() {
      state.raw = readings.value;
      state.excludeZeroFlow = !!exclude?.checked;
      apply.disabled = true;
      preview.textContent = '';
      readings.removeAttribute('aria-invalid');
      if (!state.raw) return;
      try {
        const min = f.elements.minFlowM3h;
        const row = E.representativeDuty(kind, state.raw, pump && min.value ? min.valueAsNumber : undefined,
          { excludeZeroFlow: state.excludeZeroFlow });
        const pair = `${fmt(row.flowM3h, 3)} m³/h · ${fmt(row[key], 3)} ${pump ? 'm' : 'Pa'}`;
        const relative = x => percent((x / row.meanProduct - 1) * 100);
        const spread = `${relative(row.minProduct)} – ${relative(row.maxProduct)}`;
        preview.textContent = row.dutySelection
          ? LoadCalcMotorLabels({ L, fmt }).selectionNote(row.dutySelection) + '\n' + pair +
            L(` · ${product} vs. included mean ${percent(row.deviationPct)} · Included rows ${spread}`,
              ` · ${product} 相对纳入行均值偏差 ${percent(row.deviationPct)} · 纳入样本 ${spread}`)
          : L(
            `Row ${row.line} of ${row.count} · ${pair}\n${product} vs. mean ${percent(row.deviationPct)} · All rows ${spread}`,
            `第 ${row.line} 行（共 ${row.count} 行） · ${pair}\n${product} 相对均值偏差 ${percent(row.deviationPct)} · 全部样本 ${spread}`,
          );
        apply.disabled = false;
        return row;
      } catch (e) {
        if (!(e instanceof E.ValidationError)) throw e;
        readings.setAttribute('aria-invalid', 'true');
        if (e.code === 'dutyRemaining') {
          preview.textContent = L('At least two positive-flow rows must remain. No duty selected.',
            '排除后至少需要两行正流量记录，未选取工况。');
          return;
        }
        if (e.reason) {
          preview.textContent = L(`Row ${e.line} · `, `第 ${e.line} 行 · `) + motorError({ code: e.reason });
          return;
        }
        if (e.field === 'minFlowM3h') {
          preview.textContent = L('Check the minimum flow.', '请核对单泵最低适用流量。');
          return;
        }
        const field = ['flowM3h', key].includes(e.field) ? label(e.field) : columns;
        preview.textContent = e.code === 'dutyRow' ? L(
          `Check row ${e.line} · ${field}. Enter two positive values within the allowed limits.`,
          `请核对第 ${e.line} 行的${field}。每行须有两项有效范围内的正数。`,
        ) : L('Supply 2–10,000 rows and at most 1,048,576 characters.', '请提供 2–10,000 行，总计不超过 1,048,576 个字符。');
      }
    }
    refresh = suggest;
    picker.open = state.open;
    picker.ontoggle = () => { state.open = picker.open; };
    readings.value = state.raw;
    readings.oninput = suggest;
    if (exclude) exclude.onchange = suggest;
    review.hidden = !state.applied;
    suggest();
    apply.onclick = () => {
      const row = suggest();
      if (!row) return;
      f.elements.flowM3h.value = row.flowM3h;
      f.elements[key].value = row[key];
      selection = row.dutySelection ?? null;
      state.applied = true;
      review.hidden = false;
      previewLoad(f);
    };
  }

  function onInput(field) {
    if (['flowM3h', 'headM', 'minFlowM3h'].includes(field.name)) selection = null;
    if (field.name === 'minFlowM3h') refresh?.();
  }

  function onChange(field) {
    if (['shaftSource', 'headMode', 'flowSource'].includes(field.name)) selection = null;
  }

  function selectionFor(point) {
    if (point.shaftSource === 'pump' && !point.pumpPressure && selection &&
        selection.flowM3h === point.flowM3h && selection.headM === point.headM) return selection;
  }

  function draftKey() {
    return [draft?.raw || '', selection];
  }

  return { fields, sync, onInput, onChange, selectionFor, draftKey };
};
