/**
 * 统一输入层
 * 把 TV 遥控器、车机方向盘/旋钮按键、浏览器键盘、鼠标/触摸统一成语义动作。
 *
 * 语义动作：up / down / left / right / select / back / home / menu / search / playPause
 * Android TV / Automotive WebView 会把遥控器 KeyEvent 透传给 keydown，
 * 因此这里同时识别 event.key 与 Android keyCode。
 */

import { ACTION_KEYS, KEYCODE_ACTIONS } from '../../config/app.config.js';
import { bus } from './bus.js';

const KEY_TO_ACTION = new Map();
for (const [action, keys] of Object.entries(ACTION_KEYS)) {
  for (const key of keys) KEY_TO_ACTION.set(key.toLowerCase(), action);
}

const REPEATABLE = new Set(['up', 'down', 'left', 'right', 'pageUp', 'pageDown']);

// 退格 / 删除键永远交给浏览器原生文本编辑处理，绝不映射为语义动作（尤其是 back）
const EDIT_KEYS = new Set([
  'backspace', 'delete', 'del',
  'keycode_del', 'keycode_forward_del',
]);
const EDIT_KEYCODES = new Set([8, 46, 67, 112]);

function isEditKey(event) {
  return EDIT_KEYS.has((event.key || '').toLowerCase()) || EDIT_KEYCODES.has(event.keyCode);
}

export function resolveAction(event) {
  if (isEditKey(event)) return null;
  const key = (event.key || '').toLowerCase();
  if (KEY_TO_ACTION.has(key)) return KEY_TO_ACTION.get(key);
  // 部分车机 WebView 仅给出 keyCode（如 19~23, 4）
  if (typeof event.keyCode === 'number' && KEYCODE_ACTIONS[event.keyCode]) {
    return KEYCODE_ACTIONS[event.keyCode];
  }
  // Android 原生注入的 key 名称可能带前缀，例如 "KEYCODE_DPAD_UP"
  const normalized = key.replace(/^keycode_/, '').replace(/_/g, ' ');
  if (normalized.startsWith('dpad ')) {
    const dir = normalized.slice(5);
    if (['up', 'down', 'left', 'right', 'center'].includes(dir)) {
      return dir === 'center' ? 'select' : dir;
    }
  }
  return null;
}

export class InputManager {
  constructor(target = window) {
    this.target = target;
    this.lastActionAt = new Map();
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onPointerDown = this.onPointerDown.bind(this);
  }

  start() {
    this.target.addEventListener('keydown', this.onKeyDown, { capture: true });
    this.target.addEventListener('pointerdown', this.onPointerDown, { capture: true });
  }

  stop() {
    this.target.removeEventListener('keydown', this.onKeyDown, { capture: true });
    this.target.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
  }

  onKeyDown(event) {
    const tag = event.target?.tagName;
    const isTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable;
    // 退格 / 删除键必须由输入框原生处理，不 preventDefault、不转成返回动作
    if (isEditKey(event)) return;
    // 文本输入态下空格是普通字符，不能当成确认键拦截
    if (isTextInput && (event.key === ' ' || event.key === 'Spacebar')) return;

    const action = resolveAction(event);
    if (!action) return;
    if (isTextInput && !['back', 'select', 'home', 'menu'].includes(action)) return;

    // 遥控器长按 OK / 返回只触发一次，避免误操作
    if (event.repeat && !REPEATABLE.has(action)) {
      event.preventDefault();
      return;
    }

    const now = Date.now();
    const last = this.lastActionAt.get(action) || 0;
    if (event.repeat && now - last < 90) {
      event.preventDefault();
      return;
    }
    this.lastActionAt.set(action, now);

    event.preventDefault();
    event.stopPropagation();
    bus.emit('input:action', { action, source: 'key', originalEvent: event });
  }

  onPointerDown(event) {
    const focusable = event.target?.closest?.('[data-focusable]');
    if (focusable) {
      bus.emit('input:pointer-focus', { element: focusable });
    }
  }
}

export const inputManager = new InputManager();
