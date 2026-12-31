import { esc, sectionHead } from '../components.js';

const FONT_LABELS = { normal: '标准', large: '大', xlarge: '特大' };

function tile(id, action, label, value, extra = '') {
  return `
    <button class="quick-tile" type="button" data-focusable data-focus-id="${id}"
            data-focus-action="${action}" ${extra}>
      <div class="quick-tile-label">${esc(label)}</div>
      <div class="quick-tile-value">${esc(value)}</div>
    </button>`;
}

export function renderSettings(ctx) {
  const { state, remoteHints, meta, cacheSizeText, localVersion, localVersionLabel } = ctx;
  const themeLabel = state.theme === 'dark' ? '深色' : '浅色';
  const themeValue = state.themeFollowTime
    ? `跟随时间（当前${themeLabel}）· 点击切为手动`
    : `当前：${themeLabel} · 点击切换`;
  const hints = (remoteHints || []).map((h) => `
    <div class="setting-hint">
      <span class="keycap">${esc(h.key)}</span>
      <span>${esc(h.action)}</span>
    </div>`).join('');

  return `
    <section>
      ${sectionHead('外观显示', '主题、字体与阅读舒适度')}
      <div class="setting-grid">
        ${tile('setting-theme', 'toggle-theme', '主题外观', themeValue)}
        ${tile('setting-follow-time', 'toggle-theme-follow', '主题跟随时间',
          state.themeFollowTime ? '已开启 · 07:00-18:00 浅色，其余深色' : '已关闭 · 点击开启')}
        ${tile('setting-font-size', 'cycle-font-size', '字体大小',
          `当前：${FONT_LABELS[state.fontSize] || '标准'} · 点击切换`)}
      </div>
    </section>

    <section>
      ${sectionHead('缓存管理', '离线配置与 WebView 缓存')}
      <div class="setting-grid">
        ${tile('setting-clear-cache', 'clear-cache', '清除缓存',
          `当前占用：${esc(cacheSizeText || '0 KB')} · 点击清理`)}
      </div>
    </section>

    <section>
      ${sectionHead('应用更新', '舱集自身版本')}
      <div class="setting-grid">
        ${tile('setting-check-update', 'check-app-update', '检查更新',
          `当前：${esc(localVersionLabel || `v${localVersion || meta.version || ''}`)} · 点击检查`)}
      </div>
    </section>

    <section>
      ${sectionHead('遥控器操作', '方向键移动焦点，OK 确认')}
      <div class="setting-hints">${hints}</div>
    </section>

    <section>
      ${sectionHead('关于舱集', meta.tagline || '')}
      <div class="setting-about">
        <div>版本：${esc(localVersionLabel || `v${meta.version || ''}`)} · ${esc(meta.packageId || '')}</div>
        ${meta.announcement ? `<div>${esc(meta.announcement)}</div>` : ''}
      </div>
    </section>
  `;
}
