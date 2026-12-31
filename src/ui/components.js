/** 可复用 UI 片段：纯函数返回 HTML 字符串，不直接操作 DOM */

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

export function appIcon(app, size = 'md') {
  const style = app.iconUrl
    ? ''
    : `style="background:${esc(app.iconGradient || 'linear-gradient(135deg, #3a6ea5, #6ab6d8)')}"`;
  const loading = size === 'lg' ? 'eager' : 'lazy';
  const inner = app.iconUrl
    ? `<img src="${esc(app.iconUrl)}" alt="${esc(app.name)}" loading="${loading}" decoding="async" draggable="false">`
    : esc(app.iconText || app.name.slice(0, 2));
  return `<div class="app-icon app-icon-${size}" ${style} aria-hidden="true">${inner}</div>`;
}

export function taskStatus(task) {
  if (!task) return null;
  if (task.status === 'queued') return '等待中';
  if (task.status === 'downloading') return `下载 ${task.progress}%`;
  if (task.status === 'installing') return '安装中…';
  if (task.status === 'cancelled') return '已取消';
  return null;
}

export function appStatus(app, state) {
  const task = state.tasks[app.id];
  const inProgress = taskStatus(task);
  if (inProgress) return { label: inProgress, cls: 'badge-installing', busy: true, task };
  if (state.updateIds.includes(app.id)) return { label: '可更新', cls: 'badge-update' };
  if (state.installedIds.includes(app.id)) return { label: '已安装', cls: 'badge-installed' };
  return { label: '未安装', cls: '' };
}

export function appCard(app, state, { focusId = '' } = {}) {
  const status = appStatus(app, state);
  const id = focusId || `card-${app.id}`;
  return `
    <button class="app-card" type="button"
            data-focusable data-focus-id="${esc(id)}"
            data-focus-action="open-app" data-app-id="${esc(app.id)}">
      <div class="app-card-top">
        ${appIcon(app, 'md')}
        <div style="min-width:0">
          <div class="app-card-name">${esc(app.name)}</div>
          <div class="app-card-tagline">${esc(app.tagline)}</div>
        </div>
      </div>
      <div class="app-card-foot">
        <span>★ ${esc(app.rating)} · ${app.sizeMB}MB</span>
        <span class="badge ${status.cls}" data-app-badge="${esc(app.id)}">${esc(status.label)}</span>
      </div>
    </button>`;
}

export function appGrid(apps, state, { emptyText = '这里暂时没有应用', maxRows = 0 } = {}) {
  if (!apps.length) return `<div class="empty-state">${esc(emptyText)}</div>`;
  const rowsAttr = maxRows > 0 ? ` data-max-rows="${maxRows}"` : '';
  return `<div class="app-grid"${rowsAttr}>${apps.map((app) => appCard(app, state)).join('')}</div>`;
}

/** 按实际网格列数裁剪到指定行数，避免多余卡片进入焦点导航 */
export function clampGridRows(root) {
  const grids = root.querySelectorAll('[data-max-rows]');
  for (const grid of grids) {
    const rows = Number(grid.dataset.maxRows) || 0;
    if (rows <= 0) continue;
    const cols = getComputedStyle(grid).gridTemplateColumns
      .split(/\s+/).filter(Boolean).length;
    if (!cols) continue;
    const cards = grid.querySelectorAll(':scope > .app-card');
    for (let i = cols * rows; i < cards.length; i++) cards[i].remove();
  }
}

export function sectionHead(title, sub = '') {
  return `<div class="section-head">
    <h2 class="section-title">${esc(title)}</h2>
    ${sub ? `<span class="section-sub">${esc(sub)}</span>` : ''}
  </div>`;
}

export function heroBanner(feature, state, { index = 0 } = {}) {
  const app = feature.app;
  const installed = state.installedIds.includes(app.id);
  const update = state.updateIds.includes(app.id);
  const preferred = feature.primaryAction || 'auto';
  const action = preferred === 'auto'
    ? (update ? 'update-app' : installed ? 'open-app-launch' : 'install-app')
    : (preferred === 'open' ? 'open-app-launch' : preferred === 'update' ? 'update-app' : 'install-app');
  const actionLabel = action === 'update-app' ? '更新应用'
    : action === 'open-app-launch' ? '打开应用' : '立即安装';
  const bannerStyle = feature.bannerUrl
    ? ` style="background-image:linear-gradient(90deg, rgba(11,15,22,.92), rgba(11,15,22,.55)), url('${esc(feature.bannerUrl)}');background-size:cover;background-position:center"`
    : '';
  return `
    <section class="hero hero-slide" data-hero-slide="${index}"${index > 0 ? ' hidden' : ''}${bannerStyle}>
      <div class="hero-content">
        <div class="hero-kicker">${esc(feature.kicker || '舱集精选 · 编辑推荐')}</div>
        <h1 class="hero-title">${esc(feature.title || app.name)}</h1>
        <p class="hero-desc">${esc(feature.subtitle || app.tagline || app.description)}</p>
        <div class="hero-actions">
          <button class="btn btn-primary" type="button" data-focusable
                  data-focus-id="hero-primary"${index === 0 ? ' data-focus-default' : ''}
                  data-focus-action="${action}" data-app-id="${esc(app.id)}">${actionLabel}</button>
          <button class="btn" type="button" data-focusable
                  data-focus-id="hero-detail"
                  data-focus-action="open-app" data-app-id="${esc(app.id)}">查看详情</button>
        </div>
      </div>
      <div class="hero-visual">${appIcon(app, 'lg')}</div>
    </section>`;
}

/** 首页顶部 Hero 轮播：多条 featured 时自动轮播并支持遥控器左右切换 */
export function heroCarousel(featuredItems, state) {
  const slides = featuredItems
    .map((feature, index) => heroBanner(feature, state, { index }))
    .join('');
  const pager = featuredItems.length > 1 ? `
    <div class="hero-pager" data-hero-pager>
      <button class="hero-pager-btn" type="button" data-focusable data-focus-id="hero-prev"
              data-focus-action="hero-prev" aria-label="上一个推荐">‹</button>
      <span class="hero-pager-label" data-hero-indicator>1 / ${featuredItems.length}</span>
      <button class="hero-pager-btn" type="button" data-focusable data-focus-id="hero-next"
              data-focus-action="hero-next" aria-label="下一个推荐">›</button>
    </div>` : '';
  return `<div class="hero-carousel" data-hero-carousel data-count="${featuredItems.length}">${slides}${pager}</div>`;
}
