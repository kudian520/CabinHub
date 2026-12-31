/**
 * 轻量状态容器
 * 单一状态源 + 订阅通知 + 用户操作覆盖项持久化。
 * 应用目录默认安装态来自 JSON 配置，用户本地安装/卸载/更新操作以 override 形式覆盖。
 */

import { DATA_CONFIG } from '../../config/app.config.js';

const STORAGE_KEY = DATA_CONFIG.storageKey;

function readPersisted() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function createInitialState() {
  const saved = readPersisted();
  const fontSize = saved.fontSize === 'large' || saved.fontSize === 'xlarge' ? saved.fontSize : 'normal';
  return {
    config: {},
    sourceInfo: {},
    mode: 'car',
    theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : null,
    fontSize,
    themeFollowTime: saved.themeFollowTime === undefined ? true : Boolean(saved.themeFollowTime),
    installedOverride: saved.installedOverride || {},
    updateOverride: saved.updateOverride || {},
    route: { name: 'home', params: {} },
    category: 'all',
    keyword: '',
    installedIds: [],
    updateIds: [],
    tasks: {},
    toast: null,
    dialog: null,
    focusByRoute: saved.focusByRoute || {},
  };
}

export class Store {
  constructor() {
    this.state = createInitialState();
    this.subscribers = new Set();
  }

  getState() {
    return this.state;
  }

  setState(patch) {
    const next = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...next };
    this.persist();
    for (const listener of [...this.subscribers]) listener(this.state);
  }

  /** 仅同步安装进度快照，不触发订阅者整页重绘（低配车机省一次全量 DOM 重建） */
  patchTasksSilently(tasks) {
    this.state = { ...this.state, tasks };
  }

  subscribe(listener) {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  }

  /** 载入 JSON 配置（本地或远程），同步默认安装态与品牌元信息 */
  applyConfig(config, sourceInfo = {}) {
    const installed = new Set((config.apps || []).filter((a) => a.installed).map((a) => a.id));
    const updates = new Set((config.apps || []).filter((a) => a.updateAvailable).map((a) => a.id));
    for (const [id, val] of Object.entries(this.state.installedOverride)) {
      if (val) installed.add(id); else installed.delete(id);
    }
    for (const [id, val] of Object.entries(this.state.updateOverride)) {
      if (val) updates.add(id); else updates.delete(id);
    }

    // 配置与来源均未变化时跳过重绘，避免重复应用打断当前焦点与滚动位置
    const sameConfig = this.state.config && JSON.stringify(this.state.config) === JSON.stringify(config);
    const sameSource = JSON.stringify(this.state.sourceInfo || {}) === JSON.stringify(sourceInfo);
    if (sameConfig && sameSource) return;

    this.setState({
      config,
      sourceInfo,
      mode: 'car',
      theme: this.state.theme || (config.meta?.defaultTheme === 'light' ? 'light' : 'dark'),
      installedIds: [...installed],
      updateIds: [...updates],
    });
  }

  persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        theme: this.state.theme,
        fontSize: this.state.fontSize,
        themeFollowTime: this.state.themeFollowTime,
        installedOverride: this.state.installedOverride,
        updateOverride: this.state.updateOverride,
        focusByRoute: this.state.focusByRoute,
      }));
    } catch {
      // 无痕模式或存储受限时忽略
    }
  }

  /** 记录当前路由的最后焦点，不触发重绘 */
  rememberFocus(routeKey, focusId) {
    if (!focusId) return;
    this.state.focusByRoute[routeKey] = focusId;
    this.persist();
  }

  toggleTheme(currentTheme) {
    const base = currentTheme || this.state.theme;
    const theme = base === 'dark' ? 'light' : 'dark';
    this.setState({ theme, themeFollowTime: false });
    return theme;
  }

  cycleFontSize() {
    const order = ['normal', 'large', 'xlarge'];
    const next = order[(order.indexOf(this.state.fontSize) + 1) % order.length];
    this.setState({ fontSize: next });
    return next;
  }

  toggleThemeFollowTime() {
    const themeFollowTime = !this.state.themeFollowTime;
    this.setState({ themeFollowTime });
    return themeFollowTime;
  }

  markInstalled(appId) {
    const installedIds = new Set(this.state.installedIds);
    installedIds.add(appId);
    const updateIds = new Set(this.state.updateIds);
    updateIds.delete(appId);
    this.setState({
      installedIds: [...installedIds],
      updateIds: [...updateIds],
      installedOverride: { ...this.state.installedOverride, [appId]: true },
      updateOverride: { ...this.state.updateOverride, [appId]: false },
    });
  }

  markUninstalled(appId) {
    this.setState({
      installedIds: this.state.installedIds.filter((id) => id !== appId),
      updateIds: this.state.updateIds.filter((id) => id !== appId),
      installedOverride: { ...this.state.installedOverride, [appId]: false },
      updateOverride: { ...this.state.updateOverride, [appId]: false },
    });
  }

  showToast(message, tone = 'info') {
    this.setState({ toast: { message, tone, id: Date.now() } });
  }

  clearToast() {
    if (this.state.toast) this.setState({ toast: null });
  }

  openDialog(dialog) {
    this.setState({ dialog });
  }

  closeDialog() {
    if (this.state.dialog) this.setState({ dialog: null });
  }
}

export const store = new Store();
