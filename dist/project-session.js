// One editing session per opened project. Persisted revision and local edits advance independently.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcSession = factory();
})(globalThis, function () {
  'use strict';
  function create({ store, initial, uid, locks, readDraft, onBackupError }) {
    let base = initial,
      session = 0,
      edits = 0,
      saving = false,
      dirty = false;
    let draftId = null,
      draftRevision = null,
      timer,
      warned = false;
    function changed() {
      dirty = true;
      edits++;
      clearTimeout(timer);
      timer = setTimeout(backup, 500);
    }
    function backup() {
      clearTimeout(timer);
      if (!dirty) return true;
      try {
        const snapshot = readDraft();
        draftId ??= uid();
        draftRevision = store.draft(draftId, snapshot);
        warned = false;
        return true;
      } catch (error) {
        if (!warned) warned = onBackupError(error);
        return false;
      }
    }
    // Call after the outgoing draft has been backed up and the target is available.
    function open(record = null) {
      clearTimeout(timer);
      session++;
      saving = dirty = warned = false;
      draftId = draftRevision = null;
      base = record;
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
      get draftId() {
        return draftId;
      },
    };
  }
  return { create };
});
