'use strict';
// Parse into pending values. Only the application confirmation step changes a project or library.
globalThis.LoadCalcFiles = function (E, L, confirmLargeFile) {
  const mib = 1024 * 1024;
  const normalLimit = 10 * mib;
  const backupLimit = 24 * mib;

  function sizeError(parameters) {
    return new Error(parameters
      ? L('Parameter files cannot exceed 10 MiB.', '参数文件不能超过 10 MiB。')
      : L(
          'JSON exceeds 24 MiB. Keep the original data and back up the project and templates separately.',
          'JSON 超过 24 MiB。请保留原始数据，分别备份项目和模板。',
        ));
  }

  function jsonFile(data) {
    const compact = JSON.stringify(data);
    const options = { type: 'application/json' };
    // Avoid allocating millions of indentation spaces for large pump sampling records.
    if (compact.length < mib) {
      const readable = new Blob([JSON.stringify(data, null, 2)], options);
      if (readable.size <= normalLimit) return readable;
    }
    const blob = new Blob([compact], options);
    const parameters = data.format === 'loadcalc-parameters';
    if (blob.size > (parameters ? normalLimit : backupLimit)) throw sizeError(parameters);
    return blob;
  }

  function download(data, name) {
    // Raw recovery records and CSV exports must retain their original contents.
    const type = name.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'application/json';
    const blob = typeof data === 'string' ? new Blob([data], { type }) : jsonFile(data);
    const url = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  async function readFile(file, mode) {
    const parameters = mode === 'parameters';
    if (file.size > (parameters ? normalLimit : backupLimit)) throw sizeError(parameters);
    if (file.size > normalLimit) {
      const prompt = L(
        'This backup exceeds 10 MiB. Reading it may temporarily slow the browser. Continue only if you trust the file.',
        '此备份超过 10 MiB，读取时浏览器可能短暂卡顿。仅在信任此文件时继续。',
      );
      if (!confirmLargeFile?.(prompt)) throw new Error(L('Large file import cancelled.', '已取消导入大文件。'));
    }
    let text;
    try {
      text = await file.text();
    } catch {
      throw new Error(L('Cannot read this file. Select a local copy and try again.', '文件读取失败，请选择本地副本重试。'));
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(L('This file is not valid JSON.', '此文件不是有效的 JSON。'));
    }
    if (mode === 'parameters') return { kind: 'parameters', data };
    if (mode === 'import-templates' || data?.format === 'loadcalc-templates') {
      const templates = E.readTemplates(data);
      if (!templates.length) throw new Error(L('No templates to import.', '文件中没有可导入的模板。'));
      return { kind: 'template-import', data: { templates } };
    }
    const imported = E.readProject(data);
    imported.legacyFormat = data.format && data.format !== E.projectFormat;
    return { kind: 'import', data: imported };
  }
  return { download, readFile };
};
