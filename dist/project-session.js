// One editing session per opened project. Persisted revision and local edits advance independently.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcSession = factory();
})(globalThis, function () {
  'use strict';
  function create({ store, initial, uid, locks, readDraft, onBackupError, onBackupState, draftsEnabled = true }) {
    let base = initial,
      session = 0,
      edits = 0,
      saving = false,
      dirty = false;
    let draftId = null,
      draftRevision = null,
      backupState = 'idle',
      timer,
      warned = false;
    function setBackupState(state) {
      if (backupState === state) return;
      backupState = state;
      onBackupState?.(state);
    }
    function changed() {
      dirty = true;
      edits++;
      if (!draftsEnabled) return;
      clearTimeout(timer);
      timer = setTimeout(backup, 500);
      setBackupState('pending');
    }
    function backup() {
      clearTimeout(timer);
      if (!draftsEnabled || !dirty) return true;
      try {
        const snapshot = readDraft();
        draftId ??= uid();
        draftRevision = store.draft(draftId, snapshot);
      } catch (error) {
        setBackupState('failed');
        if (!warned) warned = onBackupError?.(error);
        return false;
      }
      warned = false;
      setBackupState('saved');
      return true;
    }
    // Call after the outgoing draft has been backed up and the target is available.
    function open(record = null) {
      clearTimeout(timer);
      session++;
      saving = dirty = warned = false;
      draftId = draftRevision = null;
      base = record;
      setBackupState('idle');
    }
    async function save(snapshot, asCopy = false) {
      if (saving) return { status: 'busy' };
      saving = true;
      const start = edits,
        current = session;
      const isCurrent = () => session === current;
      try {
        const select = () => isCurrent() && (!asCopy || edits === start);
        const record = await store.save(snapshot, asCopy ? null : base, locks, select);
        if (!isCurrent()) return { status: 'detached', record };
        if (edits !== start) {
          // Keep the live editor and its draft. A copy never advances the original.
          if (!asCopy) base = record;
          return { status: 'edited', record };
        }
        base = record;
        dirty = false;
        clearTimeout(timer);
        if (draftRevision) {
          try {
            store.dropDraft(draftId, draftRevision);
          } catch {
            /* The committed file is already durable. */
          }
        }
        draftId = draftRevision = null;
        warned = false;
        setBackupState('idle');
        return { status: 'saved', record };
      } finally {
        if (isCurrent()) saving = false;
      }
    }
    return {
      changed,
      backup,
      open,
      save,
      get id() {
        return base?.id;
      },
      get dirty() {
        return dirty;
      },
      get backupState() {
        return backupState;
      },
      get draftId() {
        return draftId;
      },
    };
  }
  return { create };
});
