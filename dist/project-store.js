// One record per project keeps the current version and its history in one atomic write.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.LoadCalcStore = factory(root.LoadCalc);
})(globalThis, function (E) {
  'use strict';
  const historyLimit = 5;
  const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
  const check = (condition) => {
    if (!condition) throw new Error('Invalid project record');
  };
  // In insecure browser contexts an exclusive IndexedDB transaction can
  // serialize synchronous localStorage commits even without Web Locks.
  function databaseLock(name, commit) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('writes');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        try {
          const tx = db.transaction('writes', 'readwrite');
          tx.onabort = () => reject(tx.error);
          tx.objectStore('writes').get(0).onsuccess = () => {
            try {
              // The transaction is the mutex. The actual commit is a single storage write.
              resolve(commit());
            } catch (err) {
              reject(err);
            }
          };
        } catch (err) {
          reject(err);
        } finally {
          db.close();
        }
      };
    });
  }
  const writing = new WeakSet();
  function create(engine, storage, edition, uid, now = () => Date.now()) {
    const key = (name) => edition.storagePrefix + '-' + name;
    function write(commit, locks = typeof window !== 'undefined' && globalThis.navigator?.locks) {
      const name = key('save');
      if (locks?.request) return locks.request(name, commit);
      if (typeof window !== 'undefined') {
        if (!globalThis.indexedDB) throw new Error('Storage lock unavailable');
        return databaseLock(name, commit);
      }
      // Synchronous, single-process storage adapters (Node).
      if (writing.has(storage)) throw new Error('Concurrent storage write');
      writing.add(storage);
      try {
        return commit();
      } finally {
        writing.delete(storage);
      }
    }
    const prefix = key('file-'),
      draftPrefix = key('draft-');
    const read = (name) =>
      storage.getItem(key(name)) ?? storage.getItem(edition.legacyStoragePrefix + '-' + name);
    const fileKey = (id) => {
      check(validId(id));
      return prefix + id;
    };
    // A custom formula may change between sessions without changing its method ID.
    const identifiesMethods = typeof engine.methodOf === 'function' && typeof engine.isBuiltInMethod === 'function';
    function snapshot(value) {
      check(value && Number.isFinite(value.time) && validId(value.revision));
      const project = engine.normalize(value.project);
      const useSummary = Number.isFinite(value.runP) && identifiesMethods &&
        project.loads.every((load) => engine.isBuiltInMethod(engine.methodOf(load)));
      const runP = useSummary ? value.runP : engine.runningKw(project);
      return { time: value.time, revision: value.revision, project, runP };
    }
    function get(id) {
      const raw = storage.getItem(fileKey(id));
      if (raw === null && id === 'legacy') {
        const legacy = read('project');
        return legacy === null
          ? null
          : { id, ...snapshot({ revision: 'legacy', time: 0, project: JSON.parse(legacy) }), history: [] };
      }
      if (raw === null) return null;
      const record = JSON.parse(raw);
      check(record.schema === 1 && Array.isArray(record.history) && record.history.length <= historyLimit);
      return { id, ...snapshot(record), history: record.history.map(snapshot) };
    }
    function active() {
      const id = storage.getItem(key('active'));
      return (id && get(id)) || get('legacy');
    }
    // The active pointer is a preference. A failed write must not undo an open or save.
    function rememberActive(id) {
      try {
        storage.setItem(key('active'), id);
        return true;
      } catch {
        return false;
      }
    }
    function select(id, revision) {
      const record = get(id);
      if (revision !== undefined && record?.revision !== revision) return null;
      check(record);
      return { ...record, selected: rememberActive(id) };
    }
    function put(project, base = null, selectAfterSave = () => true) {
      const data = engine.normalize(project);
      const previous = base && get(base.id);
      // A stale tab saves a separate copy. Never overwrite a newer revision.
      const fork = !!base && (!previous || previous.revision !== base.revision);
      const current = fork ? null : previous;
      // A repeated save must not evict a distinct version. Check after the
      // revision comparison so stale tabs still follow the normal fork path.
      if (current && current.revision !== 'legacy' && JSON.stringify(current.project) === JSON.stringify(data)) {
        const selected = selectAfterSave() && rememberActive(current.id);
        return { schema: 1, ...current, fork, selected };
      }
      const id = current?.id ?? uid();
      if (!current) check(id !== 'legacy' && storage.getItem(fileKey(id)) === null);
      const ancestor = current ?? (base?.project ? base : null);
      const history = ancestor
        ? [snapshot(ancestor), ...(ancestor.history ?? [])].slice(0, historyLimit)
        : [];
      const record = {
        schema: 1,
        revision: uid(),
        time: now(),
        project: data,
        runP: engine.runningKw(data),
        history,
      };
      check(validId(record.revision));
      storage.setItem(fileKey(id), JSON.stringify(record));
      const selected = selectAfterSave() && rememberActive(id);
      return { id, ...record, fork, selected };
    }
    function save(project, base, locks, selectAfterSave) {
      return write(() => put(project, base, selectAfterSave), locks);
    }
    function remove(id, revision, locks) {
      return write(() => {
        if (id === 'legacy' || get(id)?.revision !== revision) return false;
        storage.removeItem(fileKey(id));
        if (storage.getItem(key('active')) === id) storage.removeItem(key('active'));
        return true;
      }, locks);
    }
    // pagehide cannot wait for a lock. A new revision always gets its own key,
    // so deletion of an observed revision can never remove a later backup.
    const draftKey = (id, revision) => {
      check(validId(id) && validId(revision));
      return draftPrefix + id + (revision === id ? '' : ':' + revision);
    };
    const lastDraft = new Map();
    function draft(id, project) {
      const revision = uid();
      const name = draftKey(id, revision);
      check(id !== revision && storage.getItem(name) === null);
      const next = snapshot({ time: now(), revision, project });
      const previous = lastDraft.get(id);
      storage.setItem(name, JSON.stringify({ schema: 2, id, ...next }));
      lastDraft.set(id, revision);
      if (previous) storage.removeItem(draftKey(id, previous));
      return revision;
    }
    function dropDraft(id, revision) {
      const name = draftKey(id, revision);
      if (storage.getItem(name) === null) return false;
      storage.removeItem(name);
      if (lastDraft.get(id) === revision) lastDraft.delete(id);
      return true;
    }
    // Never make a partially readable file a save target. Offer each valid
    // snapshot as a separate copy and keep the original record intact.
    function readableSnapshots(id) {
      if (!validId(id)) return [];
      let record;
      try {
        record = JSON.parse(storage.getItem(fileKey(id)));
      } catch {
        return [];
      }
      if (record?.schema !== 1) return [];
      const history = Array.isArray(record.history) ? record.history.slice(0, historyLimit) : [];
      const copies = [];
      [record, ...history].forEach((value, index) => {
        try {
          const item = snapshot(value);
          copies.push({ source: fileKey(id), key: [id, index, item.revision].join(':'), ...item });
        } catch {
          // Other snapshots may still be usable.
        }
      });
      return copies;
    }
    function list({ includeTemplates = true } = {}) {
      const records = [],
        drafts = [],
        damaged = [],
        recoverable = [];
      const ids = new Set(['legacy']);
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i);
        if (name?.startsWith(prefix)) ids.add(name.slice(prefix.length));
        if (name?.startsWith(draftPrefix)) {
          try {
            const obj = JSON.parse(storage.getItem(name));
            const id = obj.schema === 1 ? obj.revision : obj.id;
            check(obj.schema === 1 || (obj.schema === 2 && id !== obj.revision));
            check(name === draftKey(id, obj.revision));
            drafts.push({ id, ...snapshot(obj) });
          } catch {
            damaged.push(name);
          }
        }
      }
      for (const id of ids) {
        try {
          const item = get(id);
          if (item) records.push(item);
        } catch {
          const source =
            id === 'legacy' && storage.getItem(prefix + id) === null
              ? storage.getItem(key('project')) === null
                ? edition.legacyStoragePrefix + '-project'
                : key('project')
              : prefix + id;
          damaged.push(source);
          recoverable.push(...readableSnapshots(id));
        }
      }
      const newest = (a, b) => b.time - a.time;
      const raw = includeTemplates ? read('templates') : null;
      return {
        records: records.sort(newest),
        drafts: drafts.sort(newest),
        damaged,
        recoverable,
        damagedTemplates: invalidTemplates(raw) ? raw : null,
      };
    }
    function recover(name) {
      check(list({ includeTemplates: false }).damaged.includes(name));
      return storage.getItem(name);
    }
    // Export from the latest storage snapshot without advancing the editor's
    // optimistic concurrency check. A failed read is not an empty library.
    let templateSource;
    function decodeTemplates(raw) {
      try {
        return engine.validateTemplates(JSON.parse(raw ?? '[]'));
      } catch (cause) {
        throw Object.assign(new Error('Unreadable templates', { cause }), { code: 'templateDamaged' });
      }
    }
    function invalidTemplates(raw) {
      try {
        decodeTemplates(raw);
        return false;
      } catch {
        return true;
      }
    }
    function currentTemplates() {
      return decodeTemplates(read('templates'));
    }
    function templates() {
      templateSource = undefined;
      const raw = read('templates');
      const items = decodeTemplates(raw);
      templateSource = raw;
      return items;
    }
    function saveTemplates(items, locks) {
      return writeTemplates(items, templateSource, locks);
    }
    function restoreTemplates(items, damagedSource, locks) {
      check(items?.length && typeof damagedSource === 'string' && invalidTemplates(damagedSource));
      return writeTemplates(items, damagedSource, locks);
    }
    function writeTemplates(items, expected, locks) {
      const valid = engine.validateTemplates(items);
      return write(() => {
        if (expected === undefined || read('templates') !== expected) {
          const err = new Error('Template conflict');
          err.code = 'templateConflict';
          throw err;
        }
        const raw = JSON.stringify(valid);
        storage.setItem(key('templates'), raw);
        templateSource = raw;
        return valid;
      }, locks);
    }
    return {
      get, active, select, save, remove, list, draft, dropDraft, recover,
      templates, currentTemplates, saveTemplates, restoreTemplates,
    };
  }
  function withEngine(engine) {
    if (!['normalize', 'runningKw', 'validateTemplates'].every((key) => typeof engine?.[key] === 'function'))
      throw new TypeError('Expected a LoadCalc engine.');
    return Object.freeze({ create: create.bind(null, engine), historyLimit, withEngine });
  }
  return withEngine(E);
});
