'use strict';
// A device receives a copy of the current calculation. Its inputs are local
// to this tool and do not change the project's electrical assumptions.
globalThis.HappyHCapacity = {
  version: 1,
  mount(container, { L, fmt, esc, project, load, state }) {
    if (!load.rows.length) {
      container.innerHTML = `<section class="card card-body">
        <button class="btn" data-view="loads">${L('Add or enable a load', '请先添加或投入负载')}</button>
      </section>`;
      return;
    }

    container.innerHTML = `<section class="card">
      <div class="card-head"><h2>${L('Steady capacity check', '稳态容量初筛')}</h2>
        <span class="card-sub">${esc(project.name)}</span></div>
      <div class="card-body form-grid">
        <div class="field">
          <label for="capacity-input">${L('Proposed rating', '待比较容量')}</label>
          <div class="unit-field"><input id="capacity-input" type="number" required min="0.01"
            step="any" value="${esc(state.rating ?? 250)}"><span>kVA</span></div>
          <p class="hint">${L('Example starting value. Use your own rating.', '初始值仅为示例，请按设备资料填写。')}</p>
        </div>
        <div class="field">
          <label>${L('Steady reference', '稳态规划参考')}</label>
          <strong>${fmt(load.steadyKva, 2)} kVA</strong>
          <p class="hint">${L('Running demand', '运行视在功率')} ${fmt(load.runS, 2)} kVA ÷ ${project.targetLoad}%</p>
        </div>
        <output for="capacity-input" class="full notice" aria-live="polite"></output>
        <p class="full card-sub">${L(
          'Check starting, site derating and protection separately. This input stays in this session only.',
          '启动、环境降额和保护需另行校核。此处输入只在本次会话中保留。',
        )}</p>
      </div>
    </section>`;

    const field = container.querySelector('input');
    const output = container.querySelector('output');
    function update() {
      state.rating = field.value;
      if (!field.validity.valid) {
        output.textContent = L('Enter at least 0.01 kVA.', '请输入至少 0.01 kVA。');
        return;
      }
      const margin = field.valueAsNumber - load.steadyKva;
      const caption = margin < 0 ? L('Shortfall', '稳态缺口') : L('Spare capacity', '稳态余量');
      output.textContent = caption + '  ' + fmt(Math.abs(margin), 2) + ' kVA';
    }
    field.addEventListener('input', update);
    update();
  },
};
