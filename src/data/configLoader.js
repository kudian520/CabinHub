/**
 * 统一配置加载器（业务 JSON 仅从网络获取，不打包进 APK）
 *
 * 优先级：
 *   1. URL 参数 ?config=https://...（临时测试 / 原生壳 Intent extra）
 *   2. 原生壳注入 window.CABINHUB_CONFIG_URL
 *   3. localStorage 中保存的远程配置地址
 *   4. config/app.config.js 的 remoteConfigUrl
 *   5. 仅浏览器本地开发（非 packaged 模式）时读取根目录 config/cabinhub-config.json
 *
 * 每次启动都会向服务器请求最新配置，改完服务器 JSON 重开 APP 即生效；
 * 网络失败时回退上次缓存，缓存也没有时显示空态提示，保证离线不崩溃。
 */

import { DATA_CONFIG } from '../../config/app.config.js';

/** 未配置或远程读取失败时的最小界面骨架（仅框架常量，不含业务数据） */
const EMPTY_CONFIG = Object.freeze({
  meta: Object.freeze({
    name: '舱集', packageId: 'CabinHub', version: '0.2.1',
    defaultMode: 'car', defaultTheme: 'dark',
  }),
  modes: Object.freeze({
    car: Object.freeze({
      id: 'car', label: '车机', description: '低干扰动效',
      motion: 'reduced',
    }),
  }),
  navigation: Object.freeze([
    { id: 'home', label: '首页', route: 'home' },
    { id: 'category', label: '分类', route: 'category' },
    { id: 'search', label: '搜索', route: 'search' },
    { id: 'manager', label: '管理', route: 'manager' },
  ]),
  remoteHints: Object.freeze([]),
  searchHotWords: Object.freeze([]),
  home: Object.freeze({ sections: Object.freeze([]) }),
  featured: Object.freeze([]),
  categories: Object.freeze([]),
  apps: Object.freeze([]),
});

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function isPackaged() {
  return new URLSearchParams(location.search).get('packaged') === '1';
}

export function resolveConfigUrl() {
  const params = new URLSearchParams(location.search);
  const fromQuery = params.get('config');
  if (fromQuery) return fromQuery;
  if (globalThis.CABINHUB_CONFIG_URL) return globalThis.CABINHUB_CONFIG_URL;
  try {
    const saved = localStorage.getItem(DATA_CONFIG.configSourceKey);
    if (saved) return saved;
  } catch { /* 忽略存储受限 */ }
  if (DATA_CONFIG.remoteConfigUrl) return DATA_CONFIG.remoteConfigUrl;
  // APK 内不内置业务 JSON，无远程地址时不做本地读取
  return isPackaged() ? '' : DATA_CONFIG.localConfigUrl;
}

function validateConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') throw new Error('配置内容不是有效对象');
  if (!Array.isArray(cfg.apps)) throw new Error('配置缺少 apps 数组');
  if (!Array.isArray(cfg.categories)) throw new Error('配置缺少 categories 数组');
  return cfg;
}

/** 剥离 JSON 中的 // 行内注释，跳过字符串内部以免误伤 http:// 等地址 */
export function stripJsonComments(text) {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      if (i < text.length) out += '\n';
      continue;
    }
    out += ch;
  }
  return out;
}

/** 冷启动每次附带时间戳，绕过 GitHub raw / 代理节点的 CDN 缓存 */
function withCacheBust(url) {
  if (!/^https?:\/\//i.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 't=' + Date.now();
}

/** 主地址使用内置 GitHub 代理时，依次回退到备用代理与 raw 直连 */
function candidateUrls(primary) {
  const list = [primary];
  if (primary === DATA_CONFIG.remoteConfigUrl) {
    for (const u of DATA_CONFIG.remoteConfigFallbackUrls || []) {
      if (u && !list.includes(u)) list.push(u);
    }
  }
  return list;
}

async function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(withCacheBust(url), {
      signal: controller.signal,
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return validateConfig(JSON.parse(stripJsonComments(await res.text())));
  } finally {
    clearTimeout(timer);
  }
}

export class ConfigLoader {
  constructor(dataConfig = DATA_CONFIG) {
    this.dataConfig = dataConfig;
    this.lastResult = null;
  }

  async load(onProgress) {
    const url = resolveConfigUrl();
    if (!url) {
      this.lastResult = {
        config: EMPTY_CONFIG,
        url: '',
        source: 'unconfigured',
        updatedAt: '',
        error: '尚未设置远程配置地址',
      };
      return this.lastResult;
    }

    const isRemote = /^https?:\/\//i.test(url);
    const cached = readJson(this.dataConfig.configCacheKey);
    const urls = candidateUrls(url);
    let lastError = null;

    if (typeof onProgress === 'function') {
      onProgress({
        percent: 8,
        index: 0,
        total: urls.length,
        text: urls.length > 1 ? `正在连接配置服务（共 ${urls.length} 个节点）…` : '正在连接配置服务…',
      });
    }

    for (let i = 0; i < urls.length; i++) {
      const candidate = urls[i];
      try {
        const config = await fetchJson(candidate, this.dataConfig.requestTimeoutMs || 8000);
        if (isRemote) {
          try {
            localStorage.setItem(this.dataConfig.configCacheKey,
              JSON.stringify({ url: candidate, ts: Date.now(), config }));
          } catch { /* 缓存写入失败不影响运行 */ }
        }
        this.lastResult = {
          config,
          url: candidate,
          source: isRemote ? 'remote' : 'local',
          updatedAt: config.updatedAt || '',
        };
        return this.lastResult;
      } catch (err) {
        lastError = err;
        if (typeof onProgress === 'function' && i + 1 < urls.length) {
          onProgress({
            percent: Math.round(8 + ((i + 1) / urls.length) * 72),
            index: i + 1,
            total: urls.length,
            text: `节点 ${i + 1}/${urls.length} 未响应，正在尝试备用节点…`,
          });
        }
      }
    }

    if (typeof onProgress === 'function') {
      onProgress({ percent: 86, index: urls.length, total: urls.length, text: '正在载入离线缓存…' });
    }
    if (cached && urls.includes(cached.url)) {
      this.lastResult = {
        config: cached.config,
        url: cached.url,
        source: 'offline-cache',
        updatedAt: cached.ts,
        error: `远程配置读取失败，已使用离线缓存（${lastError?.message || '网络不可用'}）`,
      };
      return this.lastResult;
    }
    this.lastResult = {
      config: EMPTY_CONFIG,
      url,
      source: 'error',
      updatedAt: '',
      error: `远程配置读取失败（${lastError?.message || '网络不可用'}）`,
    };
    return this.lastResult;
  }

  setSourceUrl(url) {
    try {
      if (url) localStorage.setItem(this.dataConfig.configSourceKey, url);
      else localStorage.removeItem(this.dataConfig.configSourceKey);
    } catch { /* 忽略存储受限 */ }
  }

  /** 仅清除离线配置缓存，不清除远程地址 */
  clearCache() {
    try {
      localStorage.removeItem(this.dataConfig.configCacheKey);
      return true;
    } catch {
      return false;
    }
  }

  getResult() {
    return this.lastResult;
  }
}

export const configLoader = new ConfigLoader();
