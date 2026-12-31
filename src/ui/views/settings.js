import { esc, sectionHead } from '../components.js';
import { formatSize } from '../../services/appUpdater.js';

const FONT_LABELS = { normal: '标准', large: '大', xlarge: '特大' };

function tile(id, action, label, value, extra = '') {
  return `
    <button class="quick-tile" type="button" data-focusable data-focus-id="${id}"
            data-focus-action="${action}" ${extra}>
      <div class="quick-tile-label">${esc(label)}</div>
      <div class="quick-tile-value">${esc(value)}</div>
    </button>`;
}

function updateButton(id, action, label, primary = false) {
  return `<button class="btn ${primary ? 'btn-primary' : ''}" type="button" data-focusable
          data-focus-id="${id}" data-focus-action="${action}">${esc(label)}</button>`;
}

export function renderSettings(ctx) {
  const { state, remoteHints, meta, cacheSizeText, localVersion, localVersionLabel, appUpdate, updateNotice } = ctx;
  const themeLabel = state.theme === 'dark' ? '深色' : '浅色';
  const themeValue = state.themeFollowTime
    ? `跟随时间（当前${themeLabel}）· 点击切为手动`
    : `当前：${themeLabel} · 点击切换`;
  const hints = (remoteHints || []).map((h) => `
    <div class="setting-hint">
      <span class="keycap">${esc(h.key)}</span>
      <span>${esc(h.action)}</span>
    </div>`).join('');

  const upd = appUpdate || { status: 'idle', release: null, progress: { current: 0, total: 0 }, error: '' };
  const release = upd.release || updateNotice || null;
  const status = upd.status === 'idle' && updateNotice ? 'available' : upd.status;
  const percent = status === 'downloading' && upd.progress?.total > 0
    ? Math.min(100, Math.round((upd.progress.current / upd.progress.total) * 100)) : 0;

  let updateButtons = updateButton('update-check', 'check-app-update',
    status === 'checking' ? '检查中…' : '检查更新');
  if (status === 'available' && release) {
    updateButtons += updateButton('update-download', 'app-update-download', '下载并安装', true);
    updateButtons += updateButton('update-ignore', 'app-update-ignore', '忽略此版本');
  }
  if (status === 'downloading') {
    updateButtons += updateButton('update-cancel-download', 'app-update-cancel-download', '取消下载');
  }
  if (status === 'error') {
    updateButtons += updateButton('update-retry', 'check-app-update', '重试');
  }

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

    <section id="update-section">
      ${sectionHead('在线更新', 'GitHub Releases 自动检查')}
      <div class="update-card">
        <div class="update-title">
          <span>在线更新</span>
          ${updateNotice ? '<span class="update-dot" aria-label="有新版本"></span>' : ''}
          <span class="update-current">当前：${esc(localVersionLabel || `v${localVersion || meta.version || ''}`)}</span>
        </div>
        ${release?.tag ? `<div class="update-latest ${updateNotice ? 'is-new' : ''}">最新版本：${esc(release.tag)}</div>` : ''}
        <div class="update-btn-row">${updateButtons}</div>
        ${status === 'latest' ? '<div class="update-note">当前已是最新版本</div>' : ''}
        ${(status === 'available' || status === 'error') && release?.body ? `
          <div class="update-changelog-title">更新内容</div>
          <div class="update-changelog">${esc(release.body)}</div>` : ''}
        ${status === 'downloading' ? `
          <div class="update-progress">
            <div class="update-progress-text" data-update-progress-text>
              正在下载 ${esc(release?.assetName || '安装包')}… ${percent}%（${esc(formatSize(upd.progress?.current))} / ${esc(formatSize(upd.progress?.total))}）
            </div>
            <div class="update-progress-track">
              <div class="update-progress-fill" data-update-progress-fill style="width:${percent}%"></div>
            </div>
          </div>` : ''}
        ${status === 'downloaded' ? '<div class="update-note">安装包已下载，请在系统安装界面确认完成更新。</div>' : ''}
        ${status === 'error' && upd.error ? `<div class="update-error">更新失败：${esc(upd.error)}</div>` : ''}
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
