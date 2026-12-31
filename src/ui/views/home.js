import { appGrid, esc, heroCarousel, sectionHead } from '../components.js';

export function renderHome(ctx) {
  const { state, apps, featuredItems, homeSections, modes } = ctx;
  const primary = featuredItems[0];
  if (!primary) {
    const err = state.sourceInfo?.error;
    return err
      ? `<div class="empty-state">${esc(err)}<br>请设置远程配置地址后重新加载</div>`
      : '<div class="empty-state">应用目录为空</div>';
  }

  const modeLabel = modes[state.mode]?.label || '车机';
  const parts = [heroCarousel(featuredItems, state)];

  for (const section of homeSections) {
    if (section.visible === false) continue;
    let list = [];
    if (section.id === 'recent') {
      // 按 JSON 中每个应用的 updatedAt 倒序排列，由 clampGridRows 按实际列数限制行数
      list = [...apps].sort((a, b) =>
        String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    } else if (section.id === 'installed') {
      list = apps.filter((app) => state.installedIds.includes(app.id));
    } else if (section.id === 'recommended') {
      // 仅显示 JSON 中显式标记 showInHomeRecommend 为 true 的应用，有几个显示几个
      list = apps.filter((app) => app.showInHomeRecommend === true);
      if (!list.length) continue;
    } else if (section.id === 'category') {
      list = apps.filter((app) => app.category === (section.categoryId || 'nav'));
    }
    const subtitle = String(section.subtitle || '')
      .replace('{count}', String(list.length))
      .replace('{mode}', modeLabel);
    parts.push(`
      <section>
        ${sectionHead(section.title, subtitle)}
        ${appGrid(list, state, { maxRows: section.maxRows || 0 })}
      </section>`);
  }

  return parts.join('');
}
