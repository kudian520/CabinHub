/**
 * 舱集 APP 自身在线更新服务（对齐 LX-N-MUSIC-PLUS 的更新逻辑）
 * - 数据源：GitHub Releases API（多个可用国内代理依次回退，最后直连）
 * - 冷启动延迟 2.5s 静默检查一次，尊重「忽略此版本」
 * - 红点状态缓存完整 release 信息，供顶栏与设置页展示
 * - 下载走原生 DownloadManager，多个代理候选依次回退
 */

// 实测支持 GitHub API 的代理节点（其余镜像仅支持 raw / 下载，不放进 API 列表避免无谓超时）
const API_PROXIES = Object.freeze([
  'https://gh-proxy.com/',
  'https://cdn.gh-proxy.com/',
]);
// 实测可下载 Release APK 的代理节点，按顺序回退，最后兜底直连
const DOWNLOAD_PROXIES = Object.freeze([
  'https://gh-proxy.com/',
  'https://cdn.gh-proxy.com/',
  'https://gh-proxy.at9.net/',
  'https://ghproxy.net/',
  'https://ghfast.top/',
]);
const RELEASE_API = 'https://api.github.com/repos/kudian520/CabinHub/releases/latest';
const STORAGE_KEY = 'CabinHub.appUpdate.v1';

let currentNotice = null;
const noticeListeners = new Set();

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeStore(data) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch { /* 存储受限时忽略 */ }
}

export function getNotice() {
  return currentNotice;
}

export function subscribeNotice(listener) {
  noticeListeners.add(listener);
  listener(currentNotice);
  return () => noticeListeners.delete(listener);
}

function setNotice(notice) {
  currentNotice = notice || null;
  const saved = readStore();
  saved.notice = currentNotice;
  writeStore(saved);
  noticeListeners.forEach((listener) => listener(currentNotice));
}

export function parseVersion(v) {
  const match = /(\d+(?:\.\d+)+)/.exec(String(v || ''));
  return match ? match[1].split('.').map(Number) : null;
}

export function compareVersion(a, b) {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function withCacheBust(url) {
  return `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
}

async function fetchReleaseJson(url, timeoutMs) {
  url = withCacheBust(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) throw new Error(`查询失败 (HTTP ${res.status})`);
    const body = await res.json();
    if (!body || typeof body !== 'object') throw new Error('返回数据异常');
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function pickApkAsset(assets) {
  const apks = (assets || []).filter((a) => /\.apk$/i.test(a.name || '') && a.browser_download_url);
  return apks.find((a) => /car/i.test(a.name || '')) || apks.find((a) => /arm64/i.test(a.name || '')) || apks[0] || null;
}

/** 查询最新 release；respectIgnored=true 用于冷启动自动检查，手动检查仍可看到已忽略版本 */
export async function checkAppUpdate(currentVersion, { respectIgnored = false } = {}) {
  let info;
  let lastError;
  const apiUrls = [...API_PROXIES.map((p) => `${p}${RELEASE_API}`), RELEASE_API];
  for (const url of apiUrls) {
    try {
      info = await fetchReleaseJson(url, url === RELEASE_API ? 20000 : 10000);
      break;
    } catch (err) {
      lastError = err;
      console.warn('[appUpdater] api node failed, try next:', url, err?.message || err);
    }
  }
  if (!info) throw lastError || new Error('所有更新节点均不可用');

  const tag = String(info.tag_name || '').trim();
  if (!tag) throw new Error('返回数据缺少版本号');
  const asset = pickApkAsset(info.assets);
  if (!asset) throw new Error('最新版本未提供 APK 安装包');

  const saved = readStore();
  const currentParsed = parseVersion(currentVersion);
  const tagParsed = parseVersion(tag);
  let hasUpdate = tagParsed && currentParsed
    ? compareVersion(tagParsed, currentParsed) > 0
    : saved.appliedTag !== tag;
  if (hasUpdate && respectIgnored && saved.appliedTag === tag) hasUpdate = false;

  const release = {
    tag,
    body: String(info.body || ''),
    downloadUrl: asset.browser_download_url,
    assetName: asset.name || 'cabinhub-update.apk',
    size: Number(asset.size || 0),
  };
  setNotice(hasUpdate ? release : null);
  return { hasUpdate, release };
}

/** 标记已忽略或已更新到该版本，并清除红点 */
export function markAppUpdateHandled(tag) {
  const saved = readStore();
  saved.appliedTag = tag;
  writeStore(saved);
  setNotice(null);
}

/** 启动时恢复上次检测到的红点提示；已升级到该版本或已忽略则不恢复 */
export function restoreNotice(currentVersion) {
  const saved = readStore();
  const notice = saved.notice;
  const tagParsed = parseVersion(notice?.tag);
  const currentParsed = parseVersion(currentVersion);
  if (!notice?.tag || !notice?.downloadUrl ||
      saved.appliedTag === notice.tag ||
      (tagParsed && currentParsed && compareVersion(tagParsed, currentParsed) <= 0)) {
    setNotice(null);
  } else {
    currentNotice = notice;
    noticeListeners.forEach((listener) => listener(currentNotice));
  }
  return currentNotice;
}

/** 生成多代理优先的下载地址候选，供原生依次尝试，最后兜底直连 */
export function downloadCandidates(release) {
  const direct = String(release?.downloadUrl || '');
  if (!direct) return [];
  const out = [];
  for (const prefix of DOWNLOAD_PROXIES) {
    const url = direct.startsWith(prefix) ? direct : `${prefix}${direct}`;
    if (!out.includes(url)) out.push(url);
  }
  if (!out.includes(direct)) out.push(direct);
  return out;
}

export function formatSize(bytes) {
  const n = Number(bytes || 0);
  if (n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

let coldStartChecked = false;
/** 仅在冷启动调用一次，延迟 2.5 秒静默检查，失败静默忽略，不打扰正常使用 */
export function checkAppUpdateOnColdStart(currentVersion, onUpdate) {
  if (coldStartChecked) return;
  coldStartChecked = true;
  setTimeout(() => {
    checkAppUpdate(currentVersion, { respectIgnored: true })
      .then(({ hasUpdate, release }) => {
        if (hasUpdate) onUpdate?.(release);
      })
      .catch((err) => { console.warn('[appUpdater] cold start check skipped:', err?.message || err); });
  }, 2500);
}
