/**
 * 舱集 · 引导配置（Bootstrap Config）
 *
 * 业务数据（品牌信息、分类、应用列表、简介、图片、下载地址、文案等）
 * 由服务器下发 config/cabinhub-config.json，运行时从网络加载，不打包进 APK。
 * 本文件只保留输入协议与配置源引导参数。
 */

/** 语义动作 -> 浏览器 KeyboardEvent.key / Android KeyEvent 名称 */
export const ACTION_KEYS = Object.freeze({
  up: ['ArrowUp', 'Up', 'DPAD_UP'],
  down: ['ArrowDown', 'Down', 'DPAD_DOWN'],
  left: ['ArrowLeft', 'Left', 'DPAD_LEFT'],
  right: ['ArrowRight', 'Right', 'DPAD_RIGHT'],
  select: ['Enter', 'OK', 'DPAD_CENTER', ' '],
  back: ['Escape', 'Back', 'BACK', 'BrowserBack'],
  home: ['Home', 'HOME'],
  menu: ['Menu', 'MENU', 'ContextMenu'],
  search: ['Search', 'SEARCH'],
  playPause: ['MediaPlayPause', 'MEDIA_PLAY_PAUSE'],
  pageUp: ['PageUp', 'PAGE_UP'],
  pageDown: ['PageDown', 'PAGE_DOWN'],
});

/** Android KeyEvent keyCode -> 语义动作（用于 WebView 仅透传 keyCode 的情况） */
export const KEYCODE_ACTIONS = Object.freeze({
  19: 'up', 20: 'down', 21: 'left', 22: 'right', 23: 'select',
  4: 'back', 3: 'home', 82: 'menu', 84: 'search', 85: 'playPause',
  38: 'up', 40: 'down', 37: 'left', 39: 'right', 13: 'select',
  66: 'select', 36: 'home',
  92: 'pageUp', 93: 'pageDown',
  // 注意：8 / 27 是浏览器 DOM 中 Backspace / Escape 的遗留 keyCode，
  // 在 Android 上分别是 KEYCODE_1 / KEYCODE_CAMERA，映射为 back 会让实体键盘退格键误触发返回。
  // Escape 已由 ACTION_KEYS 覆盖，无需在此按 keyCode 映射。
});

/** 配置源引导参数 */
export const DATA_CONFIG = Object.freeze({
  // 业务 JSON 的正式来源：GitHub 公开仓库 raw 经国内代理镜像读取。
  // 主节点优先，失败时按 remoteConfigFallbackUrls 顺序回退，保证车机弱网可用。
  // 备用节点均为实测可完整返回 cabinhub-config.json 的镜像；直连放在最后兜底。
  // 加载器会自动附加时间戳参数绕过 CDN 缓存，提交后重开 APP 即生效。
  // 也可通过 ?config=<url> 或原生壳 Intent extra config_url 临时指定。
  remoteConfigUrl: 'https://gh-proxy.com/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
  remoteConfigFallbackUrls: Object.freeze([
    'https://cdn.gh-proxy.com/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
    'https://gh-proxy.at9.net/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
    'https://ghproxy.net/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
    'https://ghfast.top/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
    'https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json',
  ]),
  // 仅用于浏览器本地开发调试，不会打包进 APK。
  localConfigUrl: './config/cabinhub-config.json',
  storageKey: 'CabinHub.state.v1',
  configCacheKey: 'CabinHub.configCache.v1',
  configSourceKey: 'CabinHub.configSource.v1',
});
