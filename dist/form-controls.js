'use strict';
globalThis.LoadCalcControls = function ({ E, L, esc, label }) {
  const icons = {
    plus: 'M12 5v14M5 12h14',
    arrow: 'M5 12h14m-5-5 5 5-5 5',
    save: 'M4 3h13l4 4v14H3V3zM7 3v6h10V3M7 21v-8h10v8',
    download: 'M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5',
    edit: 'm16 3 5 5-13 13H3v-5zM13 6l5 5',
    trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15',
    bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    info: 'M12 11v6M12 7h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
    check: 'm5 12 4 4L19 6',
    close: 'm6 6 12 12M6 18 18 6',
    grip: 'M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01',
    up: 'm6 14 6-6 6 6',
    down: 'm6 10 6 6 6-6',
    folder: 'M3 7V4h6l2 3h10v13H3z',
    globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2c6 6 6 14 0 20-6-6-6-14 0-20',
  };
  const icon = (k) =>
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k] || icons.bolt}"/></svg>`;
  const btn = (text, act, ico = '', cls = '', attrs = '') =>
    `<button type="button" class="btn ${cls}" data-action="${act}" ${attrs}>${ico ? icon(ico) : ''}${text}</button>`;
  function input(key, value, hint = '', required = true) {
    const { unit, min, max, integer } = E.fields[key];
    const step = integer ? 1 : 'any';
    return `<div class="field">
        <label for="f-${key}">${label(key)}</label>
        <div class="unit-field">
        <input id="f-${key}" name="${key}" type="number" value="${esc(value)}" min="${min}" max="${max}" step="${step}" ${required ? 'required' : ''}><span>${unit}</span></div>${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
  }
  function textInput(key, value, title = label(key), full = false, required = true, max = 120) {
    return `<div class="field ${full ? 'full' : ''}"><label for="f-${key}">${title}</label><input id="f-${key}" name="${key}" value="${esc(value)}" maxlength="${max}" ${required ? 'required' : ''}></div>`;
  }
  function select(key, value, options, title = label(key)) {
    return `<div class="field">
        <label for="f-${key}">${title}</label><select id="f-${key}" name="${key}">${options.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  }
  function formValid(form) {
    for (const el of form.elements) {
      if (el.willValidate && !el.checkValidity()) {
        const text = form.querySelector(`label[for="${el.id}"]`)?.textContent || L('Field', '字段');
        el.focus();
        el.setAttribute('aria-invalid', 'true');
        throw new Error(
          L(`Please complete or correct “${text}” before continuing.`, `请先填写或修正“${text}”，再继续。`),
        );
      }
    }
  }

  return { icon, btn, input, textInput, select, formValid };
};
