'use strict';
// Curve export and optional meter imports share one cancellable request slot.
globalThis.LoadCalcSimulationCsv = function ({ L, btn }, { $, download, simulation }) {
  let active;
  function status() {
    return `<div id="sim-progress" role="status" hidden>${L('Processing CSV…', '正在处理 CSV…')}
        ${btn(L('Cancel', '取消'), 'sim-cancel', '', 'small')}</div>
      <div id="sim-file-error" role="alert" hidden></div>`;
  }
  function error(text) {
    const el = $('#sim-file-error');
    el.hidden = !text;
    el.textContent = text;
  }
  function message(code) {
    if (code === 'meterTimeout')
      return L('Reading or exporting timed out. Retry with fewer windows.', '读取或导出超时，请减少窗口数量后重试。');
    if (code === 'numericRange')
      return L('CSV values are outside the numeric range.', 'CSV 数据超出数值范围。');
    return L('CSV processing failed. Check the site files and retry.', 'CSV 处理失败，请检查站点文件并重试。');
  }
  function enableExport(ready) {
    $('[data-action="sim-export"]').disabled = !ready || Boolean(active);
  }
  // Navigation may already have removed the controls.
  function stop() {
    active?.abort();
    active = null;
  }
  function cancel() {
    stop();
    $('#sim-progress').hidden = true;
    enableExport(Boolean(simulation()));
  }
  async function run(task, publish, describeError) {
    stop();
    const request = new AbortController();
    const { signal } = request;
    active = request;
    $('#sim-progress').hidden = false;
    enableExport(false);
    error('');
    // File.text() cannot be aborted. Release the controls even if it never settles.
    const timeout = setTimeout(() => {
      if (active !== request) return;
      error(message('meterTimeout'));
      cancel();
    }, 30000);
    signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
    try {
      const value = await task(signal);
      if (active === request) publish(value);
    } catch (failure) {
      if (active === request) error(describeError?.(failure) || message(failure?.code));
    } finally {
      if (active === request) cancel();
    }
  }
  function exportCurve(comparison) {
    const series = simulation();
    if (!series || active) return;
    return run(
      (signal) => LoadCalcMeterJobs.run({ operation: 'export', simulation: series, comparison }, signal),
      (csv) => download(csv, 'loadcalc-profile.csv'),
    );
  }
  return { status, run, stop, cancel, enableExport, exportCurve, clearError: () => error('') };
};
