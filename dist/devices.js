// Optional devices run on copies of the current project and calculation.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LoadCalcDevices = factory();
})(globalThis, function () {
  'use strict';
  async function load(def) {
    if (def.style && !document.getElementById('device-' + def.id)) {
      const link = document.createElement('link');
      link.id = 'device-' + def.id;
      link.rel = 'stylesheet';
      link.href = def.style;
      document.head.append(link);
    }
    const modules = async () => {
      for (const path of def.scripts) await import(path.startsWith('./') ? path : './' + path);
      return globalThis[def.entry];
    };
    const data = async () => {
      if (!def.data) return [];
      const response = await fetch(def.data, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Device data unavailable');
      const items = await response.json();
      if (!Array.isArray(items) || !items.length) throw new Error('Empty device data');
      return items;
    };
    const [api, items] = await Promise.all([modules(), data()]);
    if (api?.version !== def.version || typeof api.mount !== 'function')
      throw new Error('Incompatible device interface');
    return { api, items };
  }
  function create(definitions, helpers, loader = load) {
    const { L, esc } = helpers;
    const entries = new Map(),
      resources = new Map(),
      states = new Map();
    const reserved = [
      'network',
      'project',
      'loads',
      'sequence',
      'simulation',
      'results',
      'report',
      'guide',
      'templates',
      'library',
    ];
    for (const def of definitions) {
      if (!/^[a-z][a-z0-9-]*$/.test(def.id) || reserved.includes(def.id) || entries.has(def.id))
        throw new Error('Invalid device ID');
      entries.set(def.id, def);
    }
    const nav = () => [...entries.values()].map((d) => [d.id, L(...d.title), d.shortTitle && L(...d.shortTitle)]);
    function page() {
      return `<div id="screening" class="stack"><section class="card empty" role="status">${L('Loading…', '正在加载…')}</section></div>`;
    }
    async function mount(id, el, context) {
      const def = entries.get(id);
      try {
        if (!resources.has(id)) resources.set(id, loader(def));
        const { api, items } = await resources.get(id);
        if (!el.isConnected) return;
        if (!states.has(id)) states.set(id, {});
        for (const key of def.requires ?? [])
          if (!Object.hasOwn(context.load, key)) throw new Error('Missing metric');
        const copy = structuredClone(context);
        await api.mount(el, { ...helpers, ...copy, items, state: states.get(id) });
      } catch (error) {
        resources.delete(id);
        helpers.onError?.(id, error);
        if (el.isConnected)
          el.innerHTML = `<div class="notice" role="alert">
          ${L('Device data unavailable. Load calculations are still available.', '设备数据暂时无法加载，仍可继续负载计算。')}
          <button class="btn" data-view="${esc(id)}">${L('Retry', '重试')}</button>
          <button class="btn" data-view="project">${L('Back to project', '返回项目')}</button>
        </div>`;
      }
    }
    return {
      has: (id) => entries.has(id),
      nav,
      page,
      mount,
      reset: () => states.clear(),
      links: () =>
        nav()
          .map(
            ([id, title]) =>
              `<button type="button" class="btn" data-view="${id}">${esc(title)} · ${L('Optional', '可选')}</button>`,
          )
          .join(''),
      guide: () =>
        [...entries.values()]
          .map(
            (d) =>
              `<details><summary>${esc(L(...d.title))}</summary><p>${esc(L(...d.description))}</p></details>`,
          )
          .join(''),
    };
  }
  return { create };
});
