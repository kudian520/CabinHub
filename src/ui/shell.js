/**
 * 应用外壳：顶栏、视图容器、底部提示、浮层、遥控器动作分发
 */

import { bus } from '../core/bus.js';
import { focusManager } from '../core/focus.js';
import { router } from '../core/router.js';
import { attachScroll } from '../core/scroll.js';
import { clampGridRows, esc, taskStatus } from './components.js';
import { imeCandidateHtml } from './views/search.js';
import { renderHome } from './views/home.js';
import { renderCategory } from './views/category.js';
import { renderSearch } from './views/search.js';
import { renderDetail } from './views/detail.js';
import { renderManager } from './views/manager.js';
import { renderSettings } from './views/settings.js';

const VIEW_RENDERERS = {
  home: renderHome,
  category: renderCategory,
  search: renderSearch,
  detail: renderDetail,
  manager: renderManager,
  settings: renderSettings,
};

export class Shell {
  constructor({ store, repository, installer, configLoader }) {
    this.store = store;
    this.repository = repository;
    this.installer = installer;
    this.configLoader = configLoader;
    this.root = document.getElementById('app');
    this.toastTimer = null;
    this.heroItems = [];
    this.heroIndex = 0;
    this.heroIntervalMs = 6000;
    this.heroTimer = null;
    this.heroCarousel = null;
    this.heroSwipeCleanup = null;
  }

  async init() {
    this.root.innerHTML = `
      <div class="app-shell">
        <header class="topbar" id="topbar"></header>
        <main class="view-root scroll-area" id="view-root"></main>
        <footer class="hintbar" id="hintbar"></footer>
      </div>
      <div id="overlay-root"></div>
    `;
    this.viewRoot = document.getElementById('view-root');
    this.scroller = attachScroll(this.viewRoot);
    focusManager.setScrollRoot(this.viewRoot);
    this.bindEvents();
    this.store.subscribe(() => this.render());
    bus.on('installer:change', (payload) => this.onInstallerChange(payload));
    bus.on('installer:done', ({ appId, action }) => this.onInstallerDone(appId, action));
    bus.on('focus:change', ({ focusId, element }) => {
      // 仅记忆主内容区焦点，避免把顶栏或弹窗焦点写入路由记忆
      if (!element || !this.viewRoot.contains(element)) return;
      const s = this.store.getState();
      this.store.rememberFocus(`${s.route.name}:${s.route.params?.id || ''}`, focusId);
    });
    bus.on('input:action', ({ action }) => this.onInputAction(action));
    bus.on('input:pointer-focus', ({ element }) => focusManager.setCurrent(element, { scroll: false }));
    bus.on('focus:activate', ({ action, element }) => this.handleAction(action, element));
    // 车机系统内存紧张时停止惯性动画，减少持续 rAF 与合成开销
    bus.on('system:trim-memory', () => this.scroller.stopFling());
    this.startThemeTimer();
    await this.render();
  }

  async getContext() {
    const state = this.store.getState();
    const [allApps, categories, featured, navigation, remoteHints, hotWords, homeSections, meta, settings, modes] =
      await Promise.all([
        this.repository.listApps({}),
        this.repository.getCategories(),
        this.repository.getFeatured(),
        this.repository.getNavigation(),
        this.repository.getRemoteHints(),
        this.repository.getHotWords(),
        this.repository.getHomeSections(),
        this.repository.getMeta(),
        this.repository.getSettings(),
        this.repository.getModes(),
      ]);
    const visibleApps = allApps.filter((app) => (app.targetModes || []).includes(state.mode));
    const byId = new Map(allApps.map((app) => [app.id, app]));
    const featuredItems = featured
      .map((item) => ({ ...item, app: byId.get(item.appId) }))
      .filter((item) => item.app);
    const currentApp = state.route.name === 'detail'
      ? byId.get(state.route.params?.id) || null
      : null;
    return {
      state, apps: visibleApps, allApps, categories, featuredItems,
      navigation, remoteHints, hotWords, homeSections, meta, settings, modes,
      sourceInfo: state.sourceInfo, app: currentApp,
      cacheSizeText: state.route.name === 'settings' ? this.formatBytes(this.getCacheSize()) : '',
      localVersion: state.route.name === 'settings' ? this.getLocalVersion() : '',
      localVersionLabel: this.getLocalVersionLabel(),
    };
  }

  async render() {
    const prevFocusId = focusManager.current?.getAttribute('data-focus-id') || '';
    const ctx = await this.getContext();
    const { state } = ctx;

    document.documentElement.dataset.mode = state.mode;
    document.documentElement.dataset.fontSize = state.fontSize || 'normal';
    document.documentElement.dataset.theme = this.resolveEffectiveTheme();
    focusManager.setMotion(ctx.modes[state.mode]?.motion || 'full');

    this.renderTopbar(ctx);
    this.renderFooter(ctx);

    const renderer = VIEW_RENDERERS[state.route.name] || renderHome;
    this.stopHeroTimer();
    this.viewRoot.innerHTML = renderer(ctx);
    clampGridRows(this.viewRoot);
    this.viewRoot.scrollTop = 0;
    this.initHero(ctx);

    // 焦点范围覆盖顶栏 + 内容区，遥控器可上移至导航与设置按钮
    focusManager.setRoot(this.root);
    const routeKey = `${state.route.name}:${state.route.params?.id || ''}`;
    const targetId = prevFocusId || state.focusByRoute[routeKey] || '';
    if (!focusManager.focusInitial(targetId)) {
      focusManager.focusInitial();
    }

    this.startHeroTimer();
    this.renderOverlay(state);
    this.scheduleToast(state.toast);
  }

  /** 初始化 Hero 轮播状态：非首页或只有一条 featured 时不启动轮播 */
  initHero(ctx) {
    if (this.heroSwipeCleanup) {
      this.heroSwipeCleanup();
      this.heroSwipeCleanup = null;
    }
    this.heroItems = ctx.state.route.name === 'home' ? (ctx.featuredItems || []) : [];
    this.heroIndex = 0;
    this.heroIntervalMs = Math.max(1500, Number(ctx.settings?.featuredIntervalMs) || 6000);
    this.heroCarousel = this.viewRoot.querySelector('[data-hero-carousel]');
    if (this.heroCarousel && this.heroItems.length > 1) {
      this.bindHeroSwipe(this.heroCarousel);
    }
    this.applyHeroSlide();
  }

  /** 只切换当前展示的幻灯片与页码，不重建整页 DOM；direction 控制入场动画方向 */
  applyHeroSlide(direction = 0) {
    const slides = [...this.viewRoot.querySelectorAll('[data-hero-slide]')];
    for (const slide of slides) {
      slide.hidden = Number(slide.dataset.heroSlide) !== this.heroIndex;
      slide.classList.remove('is-entering-next', 'is-entering-prev');
    }
    const active = slides[this.heroIndex];
    if (active && direction !== 0) {
      // 强制重排，保证连续快速切换时同一张幻灯片的动画也能重新播放
      void active.offsetWidth;
      active.classList.add(direction > 0 ? 'is-entering-next' : 'is-entering-prev');
    }
    const indicator = this.viewRoot.querySelector('[data-hero-indicator]');
    if (indicator) indicator.textContent = `${this.heroIndex + 1} / ${this.heroItems.length}`;
  }

  /** manual=true 表示遥控器/点击/滑动触发：重新计时一个间隔周期，期间无新手动指令则恢复自动轮播 */
  switchHero(delta, { manual = false } = {}) {
    if (this.heroItems.length < 2) return;
    if (manual) {
      // 每次手动切换都重置冷却计时，避免紧接着又自动切页
      this.startHeroTimer();
    }
    const focused = focusManager.current;
    const focusId = focused?.getAttribute('data-focus-id') || '';
    const wasInSlide = Boolean(focused?.closest('[data-hero-slide]'));
    this.heroIndex = (this.heroIndex + delta + this.heroItems.length) % this.heroItems.length;
    this.applyHeroSlide(delta);
    // 焦点原本在幻灯片按钮上：迁移到新幻灯片同功能按钮，避免焦点留在隐藏元素里
    if (wasInSlide && focusId) {
      const activeSlide = this.viewRoot.querySelector(`[data-hero-slide="${this.heroIndex}"]`);
      const next = [...(activeSlide?.querySelectorAll('[data-focus-id]') || [])]
        .find((el) => el.getAttribute('data-focus-id') === focusId);
      if (next) focusManager.setCurrent(next, { scroll: false });
    }
  }

  startHeroTimer() {
    this.stopHeroTimer();
    if (this.heroItems.length < 2) return;
    this.heroTimer = setInterval(() => {
      if (document.hidden || document.querySelector('[data-focus-lock]')) return;
      this.switchHero(1);
    }, this.heroIntervalMs);
  }

  stopHeroTimer() {
    if (this.heroTimer) {
      clearInterval(this.heroTimer);
      this.heroTimer = null;
    }
  }

  /** 触摸 / 鼠标横向滑动切换轮播，不影响内容区的纵向滚动 */
  bindHeroSwipe(el) {
    let startX = 0;
    let startY = 0;
    let tracking = false;
    const begin = (x, y) => { startX = x; startY = y; tracking = true; };
    const end = (x, y) => {
      if (!tracking) return;
      tracking = false;
      const dx = x - startX;
      const dy = y - startY;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        this.switchHero(dx < 0 ? 1 : -1, { manual: true });
      }
    };
    const onTouchStart = (e) => {
      if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onTouchEnd = (e) => {
      const t = e.changedTouches[0];
      if (t) end(t.clientX, t.clientY);
    };
    const onMouseDown = (e) => {
      if (e.button === 0 && !e.target.closest('button')) begin(e.clientX, e.clientY);
    };
    const onMouseUp = (e) => {
      if (tracking) end(e.clientX, e.clientY);
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    this.heroSwipeCleanup = () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }

  renderTopbar({ state, navigation, modes, meta }) {
    const nav = navigation.map((item) => {
      const active = state.route.name === item.route ||
        (item.route === 'category' && state.route.name === 'detail');
      return `<button class="nav-item ${active ? 'is-active' : ''}" type="button"
                      data-nav="${esc(item.route)}" data-focusable
                      data-focus-id="nav-${esc(item.route)}">${esc(item.label)}</button>`;
    }).join('');

    const themeLabel = this.resolveEffectiveTheme() === 'dark' ? '深色' : '浅色';
    const brandChar = (meta.name || '舱').slice(0, 1);

    document.getElementById('topbar').innerHTML = `
      <div class="brand">
        <div class="brand-mark">${esc(brandChar)}</div>
        <div>
          <div class="brand-name">${esc(meta.name)}</div>
          <div class="brand-sub">${esc(meta.packageId)}</div>
        </div>
      </div>
      <nav class="nav-list">${nav}</nav>
      <div class="topbar-actions">
        <button class="chip-btn" type="button" data-focusable data-focus-id="top-theme"
                data-focus-action="toggle-theme">${themeLabel}</button>
        <button class="chip-btn ${state.route.name === 'settings' ? 'is-active' : ''}" type="button"
                data-focusable data-focus-id="top-settings"
                data-focus-action="open-settings">设置</button>
      </div>
    `;
  }

  renderFooter({ state, remoteHints, meta, modes, localVersionLabel }) {
    const hints = remoteHints.map((h) =>
      `<span><span class="keycap">${esc(h.key)}</span>${esc(h.action)}</span>`
    ).join('');
    document.getElementById('hintbar').innerHTML = `
      <div class="hint-keys">${hints}</div>
      <div>${esc(meta.name)} · ${esc(meta.packageId)} ${esc(localVersionLabel || `v${meta.version}`)} · ${esc(modes[state.mode]?.description || '')}</div>
    `;
  }

  renderOverlay(state) {
    const root = document.getElementById('overlay-root');
    let html = '';

    if (state.dialog) {
      const d = state.dialog;
      html = `
        <div class="overlay">
          <div class="dialog" data-focus-lock>
            <div class="dialog-title">${esc(d.title)}</div>
            <p class="dialog-text">${esc(d.text)}</p>
            <div class="dialog-actions">
              <button class="btn" type="button" data-focusable data-focus-id="dialog-cancel"
                      data-focus-action="close-dialog">取消</button>
              <button class="btn btn-primary" type="button" data-focusable data-focus-id="dialog-confirm"
                      data-focus-default data-focus-action="confirm-dialog">${esc(d.confirmLabel || '确认')}</button>
            </div>
          </div>
        </div>`;
    }

    if (state.toast) {
      html += `<div class="toast" role="status">${esc(state.toast.message)}</div>`;
    }

    root.innerHTML = html;
    const locked = root.querySelector('[data-focus-lock]');
    if (locked) {
      focusManager.setRoot(locked);
      focusManager.focusInitial();
    } else {
      focusManager.setRoot(this.root);
    }
  }

  scheduleToast(toast) {
    clearTimeout(this.toastTimer);
    if (!toast) return;
    this.toastTimer = setTimeout(() => this.store.clearToast(), 2800);
  }

  /** 安装进度只改状态文本与进度条宽度，避免每次进度跳动都重建整页 DOM */
  patchProgress(tasks) {
    const state = this.store.getState();
    if (state.route.name !== 'manager' || state.dialog) return false;
    const prevKeys = Object.keys(state.tasks || {}).sort().join(',');
    const nextKeys = Object.keys(tasks).sort().join(',');
    if (prevKeys !== nextKeys) return false; // 任务增删仍需重建列表

    let patched = false;
    for (const [appId, task] of Object.entries(tasks)) {
      const safeId = window.CSS?.escape ? CSS.escape(appId) : appId.replace(/["\\]/g, '\\$&');
      const row = this.viewRoot.querySelector(`[data-task-id="${safeId}"]`);
      if (!row) continue;
      const statusEl = row.querySelector('[data-task-status]');
      const fillEl = row.querySelector('[data-task-fill]');
      const label = taskStatus(task) || '处理中';
      if (statusEl && statusEl.textContent !== label) statusEl.textContent = label;
      if (fillEl) fillEl.style.width = `${Math.max(4, task.progress)}%`;
      patched = true;
    }

    for (const badge of this.viewRoot.querySelectorAll('[data-app-badge]')) {
      const label = taskStatus(tasks[badge.dataset.appBadge]);
      if (!label || badge.textContent === label) continue;
      badge.textContent = label;
      badge.classList.add('badge-installing');
      patched = true;
    }
    return patched;
  }

  onInstallerChange({ tasks }) {
    const nextTasks = { ...tasks };
    if (this.patchProgress(nextTasks)) {
      this.store.patchTasksSilently(nextTasks);
      return;
    }
    // 任务增删或不在管理页时走全量渲染，焦点由 render 自动保持
    this.store.setState({ tasks: nextTasks });
  }

  onInstallerDone(appId, action) {
    if (action === 'uninstall') this.store.markUninstalled(appId);
    else this.store.markInstalled(appId);
    const label = action === 'uninstall' ? '已卸载' : action === 'update' ? '已更新' : '已安装';
    this.store.showToast(`${label}：${appId}`);
  }

  get native() {
    return globalThis.CabinHub?.native || globalThis.CabinHubNative || null;
  }

  getLocalVersion() {
    try { return this.native?.getAppVersion?.() || '0.2.0'; } catch { return '0.2.0'; }
  }

  getLocalVersionCode() {
    try { return Number(this.native?.getAppVersionCode?.() || 0); } catch { return 0; }
  }

  /** APK 内显示真实安装版本：v0.2.0（build 200），浏览器调试无构建号时只显示版本号 */
  getLocalVersionLabel() {
    const name = this.getLocalVersion();
    const code = this.getLocalVersionCode();
    return code > 0 ? `v${name}（build ${code}）` : `v${name}`;
  }

  getCacheSize() {
    let bytes = 0;
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('CabinHub.')) bytes += (key.length + (localStorage.getItem(key) || '').length) * 2;
      }
    } catch { /* 忽略存储受限 */ }
    try { bytes += Number(this.native?.getCacheSize?.() || 0); } catch { /* 忽略原生桥异常 */ }
    return bytes;
  }

  formatBytes(bytes) {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  /** 主题跟随时间：07:00-18:00 浅色，其余时段深色 */
  resolveAutoTheme() {
    const hour = new Date().getHours();
    return hour >= 7 && hour < 18 ? 'light' : 'dark';
  }

  resolveEffectiveTheme() {
    const state = this.store.getState();
    return state.themeFollowTime ? this.resolveAutoTheme() : state.theme;
  }

  startThemeTimer() {
    if (this.themeTimer) return;
    this.themeTimer = setInterval(() => this.checkAutoTheme(), 60 * 1000);
  }

  checkAutoTheme() {
    const state = this.store.getState();
    if (!state.themeFollowTime) return;
    const next = this.resolveAutoTheme();
    if (state.theme !== next) this.store.setState({ theme: next });
  }

  async clearCache() {
    const text = this.formatBytes(this.getCacheSize());
    this.configLoader?.clearCache();
    try { this.native?.clearCache?.(); } catch { /* 忽略原生桥异常 */ }
    this.store.showToast(`已清除缓存（${text}）`);
  }

  compareVersions(a, b) {
    const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i++) {
      const x = pa[i] || 0;
      const y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  async checkAppUpdate() {
    if (!this.configLoader) return;
    this.store.showToast('正在检查更新…');
    const result = await this.configLoader.load();
    if (!result) return;
    const cfg = result.config || {};
    const localVersion = this.getLocalVersion();
    const update = cfg.appUpdate || {};
    const remoteVersion = update.version || cfg.meta?.version || localVersion;
    if (this.compareVersions(remoteVersion, localVersion) <= 0) {
      this.store.showToast(`当前已是最新版本 v${localVersion}`);
      return;
    }
    const url = update.downloadUrl || '';
    const notes = update.releaseNotes ? `\n${update.releaseNotes}` : '';
    this.store.clearToast();
    this.store.openDialog({
      title: `发现新版本 v${remoteVersion}`,
      text: `当前版本 v${localVersion}，新版本 v${remoteVersion}${notes}`,
      confirmLabel: url ? '下载并安装' : '知道了',
      onConfirm: () => {
        if (!url) return;
        const ok = this.native?.downloadAppUpdate?.(url);
        this.store.showToast(ok === false ? '下载地址无效，请检查配置' : '已开始下载新版本安装包');
      },
    });
  }

  bindEvents() {
    this.root.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-nav]');
      if (nav) {
        router.navigate({ name: nav.dataset.nav, params: {} });
        return;
      }
      const el = event.target.closest('[data-focus-action]');
      if (el) this.handleAction(el.dataset.focusAction, el);
    });
    // 实体键盘 / 系统输入法输入时同步草稿，保证屏幕键盘候选与输入框一致
    this.viewRoot.addEventListener('input', (event) => {
      if (event.target?.id !== 'search-field') return;
      this.store.state.searchDraft = event.target.value;
      if (this.store.getState().imeOpen) this.updateSearchDraft(event.target.value);
    });
  }

  /** 只更新输入框与候选词局部 DOM，避免屏幕键盘打字时整页重绘丢焦点 */
  async updateSearchDraft(draft) {
    this.store.state.searchDraft = draft;
    const input = document.getElementById('search-field');
    if (input && input.value !== draft) input.value = draft;
    if (input) {
      try { const len = input.value.length; input.setSelectionRange(len, len); } catch { /* 忽略 */ }
    }
    const box = document.getElementById('ime-candidates');
    if (!box) return;
    const ctx = await this.getContext();
    const words = [...new Set([
      ...(ctx.hotWords || []),
      ...(ctx.categories || []).map((c) => c.name),
      ...(ctx.apps || []).map((a) => a.name),
    ])];
    box.innerHTML = imeCandidateHtml(draft, words);
    if (focusManager.current && !document.contains(focusManager.current)) {
      focusManager.setCurrent(input || this.viewRoot.querySelector('[data-focus-id="search-submit"]'),
        { scroll: false });
    }
  }

  async handleAction(action, element) {
    const appId = element?.dataset?.appId;
    const state = this.store.getState();

    switch (action) {
      case 'open-app':
        router.navigate({ name: 'detail', params: { id: appId } });
        break;
      case 'back':
        router.back();
        break;
      case 'select-category': {
        const id = element.dataset.categoryId || 'all';
        this.store.setState({ category: id });
        router.navigate({ name: 'category', params: { id } });
        break;
      }
      case 'search-word': {
        const keyword = element.dataset.keyword || '';
        this.store.setState({ keyword, searchDraft: keyword, imeOpen: false });
        break;
      }
      case 'search-input': {
        if (!state.imeOpen) {
          this.store.setState({ imeOpen: true });
          const input = document.getElementById('search-field');
          if (input) {
            try { input.focus({ preventScroll: true }); } catch { input.focus(); }
            try { const len = input.value.length; input.setSelectionRange(len, len); } catch { /* 忽略 */ }
          }
        }
        break;
      }
      case 'submit-search': {
        const input = document.getElementById('search-field');
        const keyword = (input?.value ?? state.searchDraft ?? '').trim();
        this.store.setState({ keyword, searchDraft: keyword, imeOpen: false });
        break;
      }
      case 'ime-key': {
        const key = element?.dataset?.key || '';
        const cur = document.getElementById('search-field')?.value ?? state.searchDraft ?? '';
        let next = cur;
        if (key === 'backspace') next = cur.slice(0, -1);
        else if (key === 'clear') next = '';
        else if (/^[a-z]$/.test(key)) next = cur + key;
        await this.updateSearchDraft(next);
        break;
      }
      case 'ime-commit': {
        const val = element?.dataset?.value || '';
        const cur = document.getElementById('search-field')?.value ?? state.searchDraft ?? '';
        const next = cur.replace(/[a-z]+$/i, '') + val;
        await this.updateSearchDraft(next);
        const submit = this.viewRoot.querySelector('[data-focus-id="search-submit"]');
        if (submit) focusManager.setCurrent(submit, { scroll: false });
        break;
      }
      case 'ime-close':
        this.store.setState({ imeOpen: false });
        break;
      case 'install-app':
      case 'update-app':
        this.requestInstall(appId, action === 'update-app' ? 'update' : 'install');
        break;
      case 'cancel-app':
        if (this.installer.cancel(appId)) this.store.showToast('已取消任务');
        break;
      case 'uninstall-app':
        this.requestUninstall(appId);
        break;
      case 'hero-prev':
        this.switchHero(-1, { manual: true });
        break;
      case 'hero-next':
        this.switchHero(1, { manual: true });
        break;
      case 'open-app-launch':
        this.store.showToast('演示框架：实际环境将拉起应用 ' + appId);
        break;
      case 'toggle-theme': {
        const theme = this.store.toggleTheme(this.resolveEffectiveTheme());
        this.store.showToast(theme === 'dark' ? '已切换深色主题' : '已切换浅色主题');
        break;
      }
      case 'toggle-theme-follow': {
        const on = this.store.toggleThemeFollowTime();
        if (on) this.checkAutoTheme();
        this.store.showToast(on ? '已开启主题跟随时间（07:00-18:00 浅色）' : '已关闭主题跟随时间');
        break;
      }
      case 'cycle-font-size': {
        const size = this.store.cycleFontSize();
        const labels = { normal: '标准', large: '大', xlarge: '特大' };
        this.store.showToast(`字体大小：${labels[size]}`);
        break;
      }
      case 'clear-cache':
        await this.clearCache();
        break;
      case 'check-app-update':
        await this.checkAppUpdate();
        break;
      case 'open-settings':
        router.navigate({ name: 'settings', params: {} });
        break;
      case 'close-dialog':
        this.store.closeDialog();
        break;
      case 'confirm-dialog': {
        const dialog = state.dialog;
        this.store.closeDialog();
        dialog?.onConfirm?.();
        break;
      }
      default:
        break;
    }
  }

  requestInstall(appId, action) {
    if (this.installer.start(appId, action)) {
      this.store.showToast(action === 'update' ? '开始更新应用' : '开始安装应用');
    }
  }

  requestUninstall(appId) {
    this.store.openDialog({
      title: '卸载应用',
      text: `确定要从「舱集」中卸载 ${appId} 吗？演示框架中仅移除本地安装记录。`,
      confirmLabel: '确认卸载',
      onConfirm: () => {
        this.store.markUninstalled(appId);
        this.store.showToast('已卸载应用');
      },
    });
  }

  onInputAction(action) {
    // 确定键做短时去重，避免遥控器抖动 / 双通道注入导致一次按键输入多个字母
    if (action === 'select') {
      const now = Date.now();
      if (now - (this._lastSelectAt || 0) < 60) return;
      this._lastSelectAt = now;
    }
    const state = this.store.getState();
    const overlayOpen = Boolean(state.dialog || document.querySelector('[data-focus-lock]'));

    if (overlayOpen) {
      if (action === 'back') {
        this.store.setState({ dialog: null });
        return;
      }
      if (['up', 'down', 'left', 'right'].includes(action)) {
        focusManager.move(action);
        return;
      }
      if (action === 'select') {
        focusManager.activate();
        return;
      }
      return;
    }

    if (action === 'menu') {
      router.navigate({ name: 'settings', params: {} });
      return;
    }
    if (action === 'home') {
      router.navigate({ name: 'home', params: {} });
      return;
    }
    if (action === 'back') {
      if (state.imeOpen && state.route.name === 'search') {
        this.store.setState({ imeOpen: false });
        return;
      }
      if (state.route.name !== 'home') router.back();
      else this.store.showToast('已在首页');
      return;
    }
    if (action === 'select') {
      focusManager.activate();
      return;
    }
    if (action === 'pageUp' || action === 'pageDown') {
      this.scroller.scrollBy((action === 'pageDown' ? 1 : -1) * Math.round(this.viewRoot.clientHeight * 0.75));
      return;
    }
    // 焦点在幻灯片按钮上时，左右键先在当前幻灯片内移动焦点；
    // 走到本排边界（同方向已无按钮）才切上一张 / 下一张。
    // 焦点在右下角页码箭头上时左右键始终只做焦点导航，按确定键才翻页
    if (['left', 'right'].includes(action) && this.heroItems.length > 1 &&
        this.heroCarousel && focusManager.current?.closest('[data-hero-slide]')) {
      const slide = this.heroCarousel.querySelector(`[data-hero-slide="${this.heroIndex}"]`);
      const buttons = slide ? [...slide.querySelectorAll('[data-focusable]')] : [];
      const idx = buttons.indexOf(focusManager.current);
      const nextIdx = idx + (action === 'right' ? 1 : -1);
      if (nextIdx >= 0 && nextIdx < buttons.length) {
        this.scroller.stopFling();
        focusManager.setCurrent(buttons[nextIdx]);
        return;
      }
      this.switchHero(action === 'right' ? 1 : -1, { manual: true });
      return;
    }
    if (['up', 'down', 'left', 'right'].includes(action)) {
      this.scroller.stopFling();
      focusManager.move(action);
    }
  }
}
