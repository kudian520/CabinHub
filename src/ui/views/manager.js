import { appCard, appIcon, esc, sectionHead, taskStatus } from '../components.js';

export function renderManager(ctx) {
  const { state, apps } = ctx;
  const tasks = Object.values(state.tasks || {});
  const installed = apps.filter((a) => state.installedIds.includes(a.id));
  const updates = apps.filter((a) => state.updateIds.includes(a.id));
  const byId = new Map(apps.map((a) => [a.id, a]));

  const taskRows = tasks.map((task) => {
    const app = byId.get(task.appId);
    if (!app) return '';
    const verb = task.action === 'update' ? '更新' : '安装';
    return `
      <div class="task-item" data-task-id="${esc(app.id)}">
        ${appIcon(app, 'sm')}
        <div class="task-body">
          <div class="task-title">
            <span>正在${verb}：${esc(app.name)}</span>
            <span class="task-status" data-task-status>${esc(taskStatus(task) || '处理中')}</span>
          </div>
          <div class="progress-track"><div class="progress-fill" data-task-fill style="width:${Math.max(4, task.progress)}%"></div></div>
        </div>
        <button class="btn" type="button" data-focusable
                data-focus-id="cancel-${esc(app.id)}"
                data-focus-action="cancel-app" data-app-id="${esc(app.id)}">取消</button>
      </div>`;
  }).join('');

  return `
    ${tasks.length ? `
      <section>
        ${sectionHead('进行中的任务', `${tasks.length} 项`)}
        <div class="task-list">${taskRows}</div>
      </section>` : ''}

    ${updates.length ? `
      <section>
        ${sectionHead('可更新', `${updates.length} 个应用有新版本`)}
        <div class="task-list">
          ${updates.map((app) => `
            <div class="task-item">
              ${appIcon(app, 'sm')}
              <div class="task-body">
                <div class="task-title"><span>${esc(app.name)}</span><span class="task-status">v${esc(app.version)}</span></div>
                <div class="section-sub">${esc(app.tagline)}</div>
              </div>
              <button class="btn btn-primary" type="button" data-focusable
                      data-focus-id="update-${esc(app.id)}"
                      data-focus-action="update-app" data-app-id="${esc(app.id)}">更新</button>
            </div>`).join('')}
        </div>
      </section>` : ''}

    <section>
      ${sectionHead('已安装应用', `${installed.length} 个`)}
      ${installed.length
        ? `<div class="app-grid">${installed.map((app) => appCard(app, state, { focusId: `installed-${app.id}` })).join('')}</div>`
        : '<div class="empty-state">还没有安装应用，去首页逛逛吧</div>'}
    </section>
  `;
}
