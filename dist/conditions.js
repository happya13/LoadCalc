'use strict';
// A half-filled form may survive visits to help and the library. Keep only the
// editable fields here, so it can never replace loads, cycles or distribution data.
globalThis.LoadCalcConditions = function ({ E, L, $, getProject }) {
  let draft = null;
  function capture(form = $('#conditions-form')) {
    if (form) draft = Object.fromEntries(new FormData(form));
  }
  function read(form) {
    capture(form);
    const project = getProject();
    if (!draft) return project;
    const next = { ...project, ...draft };
    for (const key of [...E.siteKeys, 'phases']) {
      next[key] = next[key] === '' ? (key === 'voltageDip' ? null : NaN) : Number(next[key]);
    }
    return E.validate(next);
  }
  function systemLine() {
    const { phases, voltage, frequency } = draft ?? getProject();
    const name = Number(phases) === 3 ? L('Three-phase', '三相') : L('Single-phase', '单相');
    return `${name} · ${voltage || '—'} V · ${frequency || '—'} Hz`;
  }
  function preview(form, planningValue) {
    capture(form);
    $('.project-strip h2').textContent = draft.name || L('Untitled project', '未命名项目');
    $('.project-code').textContent = draft.code;
    $('.supply-line').textContent = systemLine();
    $('#planning-value').textContent = planningValue(draft.targetLoad);
  }
  function phaseConflict(loads) {
    if (loads.some(l => l.motorPoint?.ratedClass)) return new E.ValidationError('motorRating', 'motorPoint');
    if (loads.some(l => l.motorPoint?.lineResistance)) return new E.ValidationError('motorTest', 'motorPoint');
    if (loads.some(l => l.phase)) return new E.ValidationError('inconsistent', 'phase');
    return null;
  }
  function checkSupply(form, planningValue) {
    if (form.elements.phases.value === '1') {
      const conflict = phaseConflict(getProject().loads);
      if (conflict) {
        form.elements.phases.value = '3';
        preview(form, planningValue);
        throw conflict;
      }
    }
    preview(form, planningValue);
  }
  // Only the supply can affect live current estimates. Other changes are
  // validated together before a save, a calculation step or an export.
  function calculationInput() {
    const project = getProject();
    if (!draft) return project;
    const voltage = Number(draft.voltage), phases = Number(draft.phases);
    if (phases === 1 && phaseConflict(project.loads)) return project;
    if (voltage >= E.fields.voltage.min && voltage <= E.fields.voltage.max)
      return { ...project, voltage, phases };
    return project;
  }
  return {
    capture, read, checkSupply, preview, calculationInput, systemLine,
    reset() { draft = null; },
    get draft() { return draft; },
  };
};
