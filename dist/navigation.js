'use strict';
// History holds view names only. Never put project inputs or searches in the address bar.
globalThis.LoadCalcNavigation = function (stages) {
  const offsets = new Map();
  const history = window.history;
  let lastStep = 'project', session = 0, current;
  if (history) history.scrollRestoration = 'manual';

  function reset() {
    session++;
    current = null;
    offsets.clear();
    lastStep = 'project';
  }
  function remember() {
    if (current) offsets.set(current, window.scrollY);
  }
  function sync(view, restoring = false) {
    if (view === current) return;
    if (stages.includes(view)) lastStep = view;
    if (history && !restoring) {
      const state = { session, view };
      if (current) history.pushState(state, '');
      else history.replaceState(state, '');
    }
    current = view;
  }
  function restore(view, resume) {
    document.querySelector('#page')?.focus?.({ preventScroll: true });
    window.scrollTo({ top: resume ? offsets.get(view) ?? 0 : 0 });
  }
  function onBack(handler) {
    window.addEventListener('popstate', (event) => {
      const state = event.state;
      // Switching projects invalidates navigation entries from the old editing session.
      if (state?.session !== session || typeof state.view !== 'string' || !handler(state.view))
        history.replaceState({ session, view: current }, '');
    });
  }
  return { reset, remember, sync, restore, onBack, get lastStep() { return lastStep; } };
};
