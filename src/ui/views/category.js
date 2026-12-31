import { appGrid, esc, sectionHead } from '../components.js';

export function renderCategory(ctx) {
  const { state, apps, categories } = ctx;
  const activeId = state.route.params?.id || state.category || 'all';
  const active = categories.find((c) => c.id === activeId) || categories[0];
  const list = active.id === 'all'
    ? apps
    : apps.filter((app) => app.category === active.id);

  const sidebar = categories.map((c) => {
    const count = c.id === 'all' ? apps.length : apps.filter((a) => a.category === c.id).length;
    return `
      <button class="sidebar-item ${c.id === active.id ? 'is-active' : ''}" type="button"
              data-focusable data-focus-id="sidebar-${esc(c.id)}"
              ${c.id === active.id ? 'data-focus-default' : ''}
              data-focus-action="select-category" data-category-id="${esc(c.id)}">
        <span>${esc(c.name)}</span>
        <span class="sidebar-count">${count}</span>
      </button>`;
  }).join('');

  return `
    <div class="category-layout">
      <aside class="category-sidebar">${sidebar}</aside>
      <div>
        ${sectionHead(active.name, active.subtitle)}
        ${appGrid(list, state, { emptyText: '该分类下暂无应用' })}
      </div>
    </div>
  `;
}
