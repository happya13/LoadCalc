'use strict';
// One command owns its pending data through language changes, draft retries and cancellation.
globalThis.LoadCalcDialogs = function ({ L, btn, icon, $ }, { beforeOpen, getLang, session, errorText }) {
  let state = null;
  function show(title, body, footer = '') {
    beforeOpen();
    const lang = getLang();
    const d = $('#modal');
    d.innerHTML = `<div class="modal-head">
        <h2>${title}</h2>
        <div class="modal-controls">
        <button type="button" data-lang="${lang === 'en' ? 'zh' : 'en'}" class="language-mini">${lang === 'en' ? '中文' : 'EN'}</button>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L('Close', '关闭')}">${icon('close')}</button></div></div>${body}${footer}`;
    if (!d.open) d.showModal();
  }
  function close() {
    state = null;
    const dialog = $('#modal');
    dialog.close();
    dialog.replaceChildren?.();
  }
  function begin(next) {
    state = next;
  }
  function drawConfirmation() {
    const { command, backupFailed } = state;
    const title = backupFailed ? L('Draft backup failed', '草稿备份失败') : L(...command.title);
    const text = backupFailed
      ? L(
          'Cancel to check the form or export your project. Retry after freeing storage. Continuing without a backup will lose unsaved changes.',
          '可取消操作，返回检查表单或导出项目，也可释放存储空间后重试。放弃备份并继续会丢失尚未备份的修改。',
        )
      : command.message();
    const buttons = backupFailed
      ? btn(L('Discard changes and continue', '放弃未备份修改并继续'), 'discard-changes') +
        btn(L('Retry backup', '重试备份'), 'confirm', '', 'primary')
      : btn(L('Confirm', '确认'), 'confirm', '', 'primary');
    show(
      title,
      `<div class="modal-body"><p>${text}</p>${command.fields?.() ?? ''}<div id="modal-error" class="modal-error" role="alert"></div></div>`,
      `<div class="modal-footer">${btn(L('Cancel', '取消'), 'close-modal')}${buttons}</div>`,
    );
  }
  function ask(command, backupFailed = false) {
    begin({ kind: 'confirm', command, backupFailed });
    drawConfirmation();
  }
  function remove(title, apply) {
    ask({
      title, apply,
      message: () => L(
        'This item will be removed. Export a backup if you need to retain it.',
        '此项目将被移除。如需保留，请先导出备份。',
      ),
    });
  }

  // An ordinary library open is direct. A blocked draft needs the same retry path as an import.
  function openStored(apply) {
    if (session.backup()) return apply();
    ask({ backup: true, apply }, true);
  }
  async function write(operation) {
    const dialog = $('#modal');
    if (dialog.inert) return;
    dialog.inert = true;
    try {
      await operation();
    } catch (err) {
      $('#modal-error').textContent = errorText(err);
    } finally {
      dialog.inert = false;
    }
  }
  function accept(discard) {
    if (state?.kind !== 'confirm' || $('#modal').inert || (discard && !state.backupFailed)) return;
    const { command } = state;
    if (command.backup && !discard && !session.backup()) return ask(command, true);
    return write(async () => {
      await command.apply();
      close();
    });
  }
  return {
    get state() { return state; },
    begin, show, close, ask, remove, openStored, drawConfirmation, write,
    actions: {
      confirm: () => accept(false),
      'discard-changes': () => accept(true),
    },
  };
};
