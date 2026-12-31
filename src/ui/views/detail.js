import { appGrid, appIcon, appStatus, esc, sectionHead } from '../components.js';

export function renderDetail(ctx) {
  const { state, apps, app, settings } = ctx;
  if (!app) {
    return `<div class="empty-state">未找到该应用
      <div style="margin-top:20px"><button class="btn" data-focusable data-focus-default data-focus-action="back">返回</button></div>
    </div>`;
  }

  const status = appStatus(app, state);
  const installed = state.installedIds.includes(app.id);
  const update = state.updateIds.includes(app.id);
  const busy = status.busy;
  const primaryLabel = busy ? '取消任务' : update ? '更新应用' : installed ? '打开应用' : '安装应用';
  const primaryAction = busy ? 'cancel-app' : update ? 'update-app' : installed ? 'open-app-launch' : 'install-app';
  const related = apps.filter((a) => a.id !== app.id && a.category === app.category).slice(0, 5);
  const installEnabled = settings?.enableInstall !== false;
  const heroStyle = app.bannerUrl
    ? ` style="background-image:linear-gradient(90deg, rgba(11,15,22,.9), rgba(11,15,22,.5)), url('${esc(app.bannerUrl)}');background-size:cover;background-position:center"`
    : '';

  return `
    <section>
      <button class="btn btn-ghost" type="button" data-focusable data-focus-id="detail-back"
              data-focus-action="back" style="min-height:42px;padding:0 14px">← 返回</button>
    </section>

    <section class="detail-hero"${heroStyle}>
      ${appIcon(app, 'lg')}
      <div class="detail-info">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <h1 class="detail-name">${esc(app.name)}</h1>
          <span class="badge ${status.cls}">${esc(status.label)}</span>
        </div>
        <div class="detail-developer">${esc(app.developer)} · ${esc(app.packageName)}</div>
        <div class="detail-meta">
          <span>评分<strong>★ ${esc(app.rating)}</strong></span>
          <span>版本<strong>${esc(app.version)}</strong></span>
          <span>大小<strong>${app.sizeMB} MB</strong></span>
          <span>安装量<strong>${esc(app.installs)}</strong></span>
        </div>
      </div>
      ${installEnabled ? `
      <div class="detail-actions">
        <button class="btn ${busy || installed ? '' : 'btn-primary'}" type="button"
                data-focusable data-focus-id="detail-primary" data-focus-default
                data-focus-action="${primaryAction}" data-app-id="${esc(app.id)}">${primaryLabel}</button>
        ${installed && !busy ? `
          <button class="btn btn-ghost" type="button" data-focusable
                  data-focus-id="detail-uninstall"
                  data-focus-action="uninstall-app" data-app-id="${esc(app.id)}">卸载</button>` : ''}
      </div>` : ''}
    </section>

    ${(app.screenshots || []).length ? `
      <section>
        ${sectionHead('应用截图')}
        <div class="shot-row">
          ${app.screenshots.map((url) => `<img class="shot" src="${esc(url)}" alt="${esc(app.name)} 截图" loading="lazy" decoding="async" draggable="false">`).join('')}
        </div>
      </section>` : ''}

    <div class="detail-columns">
      <section class="panel">
        <div class="panel-title">应用介绍</div>
        <p class="panel-text">${esc(app.description)}</p>
        <div class="tag-row">
          ${(app.highlights || []).map((tag) => `<span class="tag">${esc(tag)}</span>`).join('')}
        </div>
      </section>
      <section class="panel">
        <div class="panel-title">适配与权限</div>
        <p class="panel-text">支持形态：${app.targetModes.map((m) => (m === 'tv' ? '电视' : '车机')).join(' / ')}</p>
        <div class="tag-row">
          ${(app.permissions || []).map((perm) => `<span class="tag">${esc(perm)}</span>`).join('')}
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel-title">版本信息</div>
      <p class="panel-text">更新时间：${esc(app.updatedAt || '-')}${app.updateNotes ? ` · 更新说明：${esc(app.updateNotes)}` : ''}</p>
      ${app.downloadMd5 ? `<p class="panel-text" style="margin-top:8px">MD5：${esc(app.downloadMd5)}</p>` : ''}
    </section>

    ${related.length ? `
      <section>
        ${sectionHead('同类应用', '同分类下的其他推荐')}
        ${appGrid(related, state)}
      </section>` : ''}
  `;
}
