/**
 * 空间焦点导航引擎（Spatial Navigation）
 * 遥控器方向键的核心：根据元素的屏幕几何位置选择「视觉上最邻近」的可聚焦目标，
 * 而不是依赖 DOM 顺序。支持焦点锁定（弹窗）、同行/同列边界约束与滚动进视口。
 */

import { bus } from './bus.js';

const FOCUS_SELECTOR = '[data-focusable]';
const FOCUS_FRAME_SELECTOR = '[data-focus-frame]'; // 输入框等控件的整框焦点容器
const FOCUS_MARGIN = 16; // 焦点环外扩 + 光晕的安全留白，避免贴边被裁
const CENTER = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

export class FocusManager {
  constructor(bus) {
    this.bus = bus;
    this.root = document.body;
    this.scrollRoot = null;
    this.current = null;
    this.scrollBehavior = 'smooth';
  }

  setRoot(root) {
    this.root = root || document.body;
  }

  /** 主内容滚动容器：焦点回到顶栏时据此复位页面滚动 */
  setScrollRoot(root) {
    this.scrollRoot = root || null;
  }

  setMotion(motion) {
    this.scrollBehavior = motion === 'reduced' ? 'auto' : 'smooth';
  }

  /** 弹窗等场景可将焦点限制在某个容器内 */
  getScope() {
    return this.root.querySelector('[data-focus-lock]') || this.root;
  }

  /**
   * 一次遍历收集所有可聚焦元素及其几何矩形。
   * 低配车机上 getBoundingClientRect 会触发强制同步布局，方向键导航全程只调用本方法一次。
   */
  collectCandidates() {
    const scope = this.getScope();
    const elements = [...scope.querySelectorAll(FOCUS_SELECTOR)];
    if (scope.matches?.(FOCUS_SELECTOR)) elements.unshift(scope);
    const entries = [];
    for (const el of elements) {
      if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') continue;
      if (el.closest('[hidden]') || el.closest('.is-hidden')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) entries.push({ el, rect });
    }
    return entries;
  }

  getCandidates() {
    return this.collectCandidates().map((entry) => entry.el);
  }

  setCurrent(el, { scroll = true, notify = true } = {}) {
    if (!el) return false;
    if (this.current && this.current !== el) {
      // 先清掉旧元素的原生焦点，避免切换瞬间出现两套焦点环闪现
      if (document.activeElement === this.current && typeof this.current.blur === 'function') {
        try { this.current.blur(); } catch { /* 忽略 */ }
      }
      this.current.removeAttribute('data-focused');
      this.current.classList.remove('is-focused');
      this.current.closest(FOCUS_FRAME_SELECTOR)?.classList.remove('is-frame-focused');
    }
    this.current = el;
    el.setAttribute('data-focused', 'true');
    el.classList.add('is-focused');
    // 仅输入框获焦时由外层容器统一呈现焦点态，按钮获焦时保留按钮自身焦点环
    const frame = el.matches('input, textarea') ? el.closest(FOCUS_FRAME_SELECTOR) : null;
    frame?.classList.add('is-frame-focused');
    if (typeof el.focus === 'function' && el.tabIndex >= 0) {
      try { el.focus({ preventScroll: true }); } catch { /* 部分元素不支持参数 */ }
    }
    // 文本输入框重新获焦时把光标放到末尾，避免已有文字时插到最前面
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      try {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      } catch { /* 非文本输入类型（如 number/email）忽略 */ }
    }
    if (scroll) this.ensureVisible(el);
    if (notify) {
      this.bus.emit('focus:change', {
        element: el,
        focusId: el.getAttribute('data-focus-id') || '',
      });
    }
    return true;
  }

  /** 让焦点元素连同焦点环完整进入滚动视口，避免贴边被裁 */
  ensureVisible(el) {
    // 焦点进入顶栏等固定在内容区之外的区域时，把主内容滚回顶部，避免 Hero 被切一半
    if (this.scrollRoot && !this.scrollRoot.contains(el) && this.scrollRoot.scrollTop > 0) {
      const target = 0;
      if (typeof this.scrollRoot.scrollTo === 'function') {
        try {
          this.scrollRoot.scrollTo({ top: target, behavior: this.scrollBehavior });
        } catch { this.scrollRoot.scrollTop = target; }
      } else {
        this.scrollRoot.scrollTop = target;
      }
      return;
    }

    let container = el.parentElement;
    while (container && container !== document.body) {
      const style = getComputedStyle(container);
      if (/(auto|scroll)/.test(style.overflowY) && container.scrollHeight > container.clientHeight) break;
      container = container.parentElement;
    }
    if (!container || container === document.body) return;

    const cr = container.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    const topBound = cr.top + FOCUS_MARGIN;
    const bottomBound = cr.bottom - FOCUS_MARGIN;
    let delta = 0;
    if (er.top < topBound) delta = er.top - topBound;
    else if (er.bottom > bottomBound) delta = er.bottom - bottomBound;
    if (!delta) return;

    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const target = Math.max(0, Math.min(maxTop, container.scrollTop + delta));
    if (typeof container.scrollTo === 'function') {
      try {
        container.scrollTo({ top: target, behavior: this.scrollBehavior });
        return;
      } catch { /* 回退直接赋值 */ }
    }
    container.scrollTop = target;
  }

  /** 聚焦默认元素或按记忆恢复 */
  focusInitial(preferredId = '') {
    const candidates = this.getCandidates();
    if (!candidates.length) {
      this.current = null;
      return false;
    }
    let target = preferredId
      ? candidates.find((el) => el.getAttribute('data-focus-id') === preferredId)
      : null;
    if (!target) target = candidates.find((el) => el.hasAttribute('data-focus-default'));
    if (!target) target = candidates[0];
    return this.setCurrent(target, { scroll: false });
  }

  move(direction) {
    const entries = this.collectCandidates();
    if (!entries.length) return false;
    const current = this.current
      ? entries.find((entry) => entry.el === this.current)
      : null;
    if (!current) return this.setCurrent(entries[0].el);

    // 轮播页码箭头位于右下角，与 Hero 左侧按钮没有水平投影重叠；
    // 按上时先回到当前可见幻灯片的操作按钮，避免直接跨到顶栏导航
    if (direction === 'up' && current.el.closest('[data-hero-pager]')) {
      const slide = this.root.querySelector('[data-hero-slide]:not([hidden])');
      const inSlide = slide ? entries.filter((entry) => slide.contains(entry.el)) : [];
      if (inSlide.length) {
        const cx = CENTER(current.rect).x;
        inSlide.sort((a, b) => Math.abs(CENTER(a.rect).x - cx) - Math.abs(CENTER(b.rect).x - cx));
        return this.setCurrent(inSlide[0].el);
      }
    }

    // 向上时优先在内容区内逐行移动，到达内容区顶部后再跨到顶栏
    if (direction === 'up' && this.scrollRoot && this.scrollRoot.contains(current.el)) {
      const inner = entries.filter((entry) => this.scrollRoot.contains(entry.el));
      const target = this.pickDirectional(current, inner, direction);
      if (target) return this.setCurrent(target);
    }
    const target = this.pickDirectional(current, entries, direction);
    if (target) return this.setCurrent(target);
    return this.bump(direction);
  }

  /** 到达同行/同列边界：焦点留在原地，沿按键方向轻抖一下提示「到底了」 */
  bump(direction) {
    const el = this.current;
    if (!el) return false;
    const cls = `is-bump-${direction}`;
    el.classList.remove('is-bump-left', 'is-bump-right', 'is-bump-up', 'is-bump-down');
    // 强制重排，让连续按同一方向时每次都能重新播放抖动
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(this._bumpTimer);
    this._bumpTimer = setTimeout(() => {
      el.classList.remove(cls);
      this._bumpTimer = null;
    }, 260);
    return false;
  }

  /** 按垂直位置把候选聚成从上到下的「行带」，纵向导航只在相邻行带之间移动 */
  groupBands(entries) {
    const sorted = [...entries].sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    const bands = [];
    for (const entry of sorted) {
      const last = bands[bands.length - 1];
      if (!last) {
        bands.push([entry]);
        continue;
      }
      const cy = CENTER(entry.rect).y;
      const sameRow = last.some((peer) => {
        const tol = Math.max(24, (peer.rect.height + entry.rect.height) * 0.3);
        return Math.abs(CENTER(peer.rect).y - cy) <= tol;
      });
      if (sameRow) last.push(entry);
      else bands.push([entry]);
    }
    return bands;
  }

  /** 纵向：只进入相邻行带，带内优先同列重叠，否则取水平最近项，避免跨区块跳行 */
  pickVerticalBand(current, candidates, direction) {
    const bands = this.groupBands(candidates);
    const idx = bands.findIndex((band) => band.includes(current));
    if (idx < 0) return false;
    const next = bands[idx + (direction === 'down' ? 1 : -1)];
    if (!next) return false;
    const cx = CENTER(current.rect).x;
    const aligned = next.filter((entry) => {
      const overlap = Math.max(0,
        Math.min(current.rect.right, entry.rect.right) - Math.max(current.rect.left, entry.rect.left));
      return overlap > 4;
    });
    const pool = aligned.length ? aligned : next;
    pool.sort((a, b) => Math.abs(CENTER(a.rect).x - cx) - Math.abs(CENTER(b.rect).x - cx));
    return pool[0].el;
  }

  /** 基于已采集的几何快照选择方向目标；横向保持同行约束，纵向按相邻行带逐层推进 */
  pickDirectional(current, candidates, direction) {
    if (direction === 'up' || direction === 'down') {
      return this.pickVerticalBand(current, candidates, direction);
    }
    const cur = current instanceof Element
      ? { el: current, rect: current.getBoundingClientRect() }
      : current;
    const curRect = cur.rect;
    const curCenter = CENTER(curRect);

    const scored = [];
    for (const item of candidates) {
      const entry = item instanceof Element ? { el: item, rect: item.getBoundingClientRect() } : item;
      if (entry.el === cur.el) continue;
      const r = entry.rect;
      const c = CENTER(r);
      const dx = c.x - curCenter.x;
      const dy = c.y - curCenter.y;
      const primary = direction === 'right' ? dx : -dx;
      if (primary <= 8) continue;

      // 横向必须有真实垂直投影重叠才视为同一行，到左右边界不跨行
      const overlap = Math.max(0, Math.min(curRect.bottom, r.bottom) - Math.max(curRect.top, r.top));
      if (overlap <= 4) continue;

      const secondary = Math.abs(dy);
      const score = primary + secondary * 2.4 - overlap * 0.45;
      scored.push({ el: entry.el, score });
    }

    if (!scored.length) return false;
    scored.sort((a, b) => a.score - b.score);
    return scored[0].el;
  }

  /** 语义 confirm：触发当前焦点元素的 click 或自定义 handler */
  activate() {
    const el = this.current;
    if (!el) return false;
    if (el.dataset.focusAction) {
      bus.emit('focus:activate', { action: el.dataset.focusAction, element: el });
      return true;
    }
    if (typeof el.click === 'function') {
      el.click();
      return true;
    }
    return false;
  }
}

export const focusManager = new FocusManager(bus);
