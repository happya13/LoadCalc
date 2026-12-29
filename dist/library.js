'use strict';
// Library views receive validated records and never touch browser storage.
globalThis.LoadCalcLibrary = function ({ L, esc, btn, fmt, getLang, historyLimit }) {
  function render({ records, drafts, damaged, recoverable = [], damagedTemplates = null }, activeId, draftId) {
    const date = (time) =>
      time
        ? new Date(time).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-GB')
        : L('Previous installation', '旧版项目');
    const action = (title, command, id, style = 'small') =>
      btn(title, command, '', style, `data-id="${esc(id)}"`);
    const line = (item) => {
      const p = item.project;
      return `<div class="library-description">
        <strong>${esc(p.name)}</strong>
        <span>${p.code ? esc(p.code) + ' · ' : ''}${p.network?.cases.length ? esc(p.network.cases.find((c) => c.id === p.network.active).name) + ' · ' : ''}${p.loads.length} ${L('entries', '项负载')} · ${fmt(item.runP, 2)} kW · ${date(item.time)}</span>
      </div>`;
    };
    function file(item) {
      const { id, history } = item;
      const versions = history
        .map(
          (v) => `<div class="library-row">
          ${line(v)}
          ${action(L('Restore as copy', '恢复为副本'), 'restore-version', id + ':' + v.revision)}
        </div>`,
        )
        .join('');
      return `<article class="library-file">
        <div class="library-row">
          ${line(item)}
          <div class="actions">
            ${activeId === id ? `<span class="library-current">${L('Current', '当前项目')}</span>` : ''}
            ${action(L('Open', '打开'), 'open-project', id, 'small primary')}
            ${action(L('Download JSON', '下载 JSON'), 'download-project', id)}
            ${id !== 'legacy' && activeId !== id ? action(L('Delete', '删除'), 'remove-project', id + ':' + item.revision) : ''}
          </div>
        </div>
        ${versions ? `<details><summary>${L('Previous versions', '历史版本')} · ${history.length}</summary>${versions}</details>` : ''}
      </article>`;
    }
    const draftRows = drafts
      .map(
        (d) => `<div class="library-row">
      ${line(d)}<div class="actions">${
        d.id === draftId
          ? L('Current draft', '当前草稿')
          : action(L('Recover as copy', '恢复为副本'), 'recover-draft', d.id + ':' + d.revision) +
            action(L('Delete draft', '删除草稿'), 'discard-draft', d.id + ':' + d.revision)
      }</div>
    </div>`,
      )
      .join('');
    const damagedRows = damaged.map((name, i) => {
      const copies = recoverable.filter((item) => item.source === name);
      const versions = copies.map((item) => `<div class="library-row">
        ${line(item)}
        ${action(L('Recover as copy', '恢复为副本'), 'recover-snapshot', item.key)}
      </div>`).join('');
      return `<div class="library-row">
        <div class="library-description">
          <strong>${L('Unreadable project or draft', '无法读取的项目或草稿')} ${i + 1}</strong>
          ${copies.length ? `<span>${L(
            'Recover a readable version below. The original stays unchanged.',
            '可将下方可读版本恢复为副本，原始记录保持不变。',
          )}</span>` : ''}
        </div>
        ${action(L('Download original data', '下载原始数据'), 'recover-raw', name)}
      </div>${versions}`;
    }).join('');
    const templateRecovery = damagedTemplates === null ? '' : `<div class="library-row">
      <div class="library-description">
        <strong>${L('Unreadable template library', '模板库无法读取')}</strong>
        <span>${L(
          'Download the original data first. Restore from a template file or a project backup with templates.',
          '请先下载原始数据，再选择独立模板文件或含模板的项目备份进行恢复。',
        )}</span>
      </div>
      <div class="actions">
        ${btn(L('Download original templates', '下载模板原始数据'), 'recover-template-raw', 'download', 'small')}
        ${btn(L('Restore from template backup', '从模板备份恢复'), 'restore-templates', 'folder', 'small primary')}
      </div>
    </div>`;
    return `<div class="stack library">
      <section class="card">
        <div class="card-head"><div><h2>${L('Saved on this browser', '本机项目')} · ${records.length}</h2>
          <p class="card-sub">${L(
            `Up to ${historyLimit} past versions. Export JSON before clearing browser data.`,
            `保留最近 ${historyLimit} 个版本。清除浏览器数据前请导出 JSON。`,
          )}</p></div>
          <div class="actions">
            ${btn(L('Save a copy', '另存为副本'), 'save-copy', 'save', 'primary')}
            ${btn(L('Import project', '导入项目'), 'import', 'folder')}
            ${btn(L('New project', '新建项目'), 'new', 'plus')}
          </div>
        </div>
        ${records.map(file).join('') || `<div class="empty">${L('No saved projects.', '暂无已保存项目')}</div>`}
      </section>
      ${draftRows ? `<section class="card"><div class="card-head"><h2>${L('Automatic drafts', '自动备份草稿')}</h2></div>${draftRows}</section>` : ''}
      ${damagedRows || templateRecovery ? `<section class="card"><div class="card-head"><h2>${L('Data recovery', '数据恢复')}</h2></div>${templateRecovery}${damagedRows}</section>` : ''}
      <div class="actions"><button type="button" class="btn" data-view="project">${L('Return to current project', '返回当前项目')}</button></div>
    </div>`;
  }
  return { render };
};
