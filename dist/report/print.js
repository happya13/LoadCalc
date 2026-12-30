'use strict';
// Print-only controls, page headers, extension tables and signatures.
globalThis.LoadCalcReportPrint = function (
  { project, result, lang, full, show },
  ui,
  { content, block, loadTable },
) {
  const { L, esc, wordmark, dutyOptions, reportTitle, systemLine } = ui;
  function pluginSection(section) {
    let title = L('Additional section', '附加章节');
    try {
      title = esc(L(...section.title));
      // Plugins are trusted scripts. Give each one its own data and accept plain text only.
      const rows = section.rows(structuredClone({ project, result, lang }));
      if (typeof rows?.then === 'function') {
        Promise.resolve(rows).catch(() => {}); // An async plugin cannot supply a synchronous print table.
        throw new TypeError('Expected synchronous rows');
      }
      if (!Array.isArray(rows)) throw new TypeError('Expected an array of rows');
      if (!rows.length) return '';
      const cells = Array.from(rows, (row) => {
        if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
            !(typeof row[1] === 'string' || Number.isFinite(row[1]) || typeof row[1] === 'boolean'))
          throw new TypeError('Expected a label and a value');
        return [esc(row[0]), esc(row[1])];
      });
      return block(title, loadTable([L('Item', '项目'), L('Value', '数值')], cells), 'report-extension');
    } catch {
      return block(title, `<p class="net-alert" role="alert">${L(
        'This section could not be generated. Its values are missing.',
        '此章节生成失败，报告缺少该部分数据。',
      )}</p>`, 'report-extension');
    }
  }
  function signatures() {
    if (!show.signOff) return '';
    const settings = ui.config?.report ?? {};
    const signature = (name) => esc(name || '______________');
    return `<p class="sign-off">${L('Prepared by', '编制')} ${signature(settings.preparedBy)}　${L('Reviewed by', '复核')} ${signature(settings.reviewedBy)}　${L('Date', '日期')} ______________</p>`;
  }
  function formatHint() {
    if (full && show.sensitivity && show.distribution && show.basis)
      return L('Includes trial results, sources and formulas', '含试算、参数追溯及计算依据');
    if (!full && show.review && show.schedule)
      return L('Findings, checks and load schedule', '含主要结论、复核提示与负载清单');
    return L('Includes the enabled sections for this format', '显示当前格式已启用的章节');
  }
  function projectSummary() {
    const duty = dutyOptions().find(([value]) => value === project.duty)[1];
    return [
      project.code, project.location, duty, systemLine(),
      project.altitude + ' m', project.temperature + ' °C',
    ].filter(Boolean).map(esc).join(' · ');
  }

  const date = new Date().toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-GB');
  const formats = [L('Standard report', '标准报告'), L('Full report', '完整报告')];
  const controls = `<div class="report-options"><div role="group" aria-label="${L('Report scope', '报告范围')}">${formats
    .map(
      (title, i) =>
        `<button type="button" data-action="report-format" data-id="${i ? 'full' : 'standard'}" aria-pressed="${full === Boolean(i)}">${title}</button>`,
    )
    .join('')}</div>
    <span>${formatHint()}</span></div>`;
  // Print margin boxes take CSS strings. Encode user input, including HTML delimiters.
  const caption = (s) => {
    const chars = Array.from(s);
    const short = chars.length > 24 ? [...chars.slice(0, 23), '…'] : chars;
    return short.map((c) => '\\' + c.codePointAt(0).toString(16) + ' ').join('');
  };
  const running = `<style media="print">@page {
    @top-left { content: "${caption(project.code || project.name)} · ${reportTitle()}"; }
    @top-right { content: "${L('Mode', '工况')} · ${caption(ui.distribution.current())}    ${date}"; }
  }</style>`;
  return `${controls}${running}<article class="report">
  <header class="report-head"><div class="report-brand">${wordmark()}</div>
    <div><h2>${reportTitle()}</h2><p>${formats[Number(full)]} · ${date}</p></div></header>
  <div class="report-project">
    <h2>${esc(project.name)}</h2><p>${projectSummary()}</p></div>
  ${content()}
  ${(ui.config?.reportSections ?? []).map(pluginSection).join('')}
  ${signatures()}
  </article>`;
};
