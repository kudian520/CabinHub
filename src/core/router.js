/** 轻量 hash 路由：适配单页 WebView，返回键与浏览器历史天然一致 */

import { bus } from './bus.js';

const VALID_ROUTES = new Set(['home', 'category', 'search', 'detail', 'manager', 'settings']);

export function parseHash(hash = location.hash) {
  const raw = (hash || '').replace(/^#\/?/, '').replace(/\/+$/, '');
  const [segment, param] = raw.split('/');
  const normalized = segment === 'app' ? 'detail' : segment;
  const name = VALID_ROUTES.has(normalized) ? normalized : 'home';
  return { name, params: param ? { id: decodeURIComponent(param) } : {} };
}

export function buildHash(route) {
  if (route.name === 'home') return '#/home';
  if (route.name === 'detail') return `#/app/${encodeURIComponent(route.params?.id || '')}`;
  if (route.name === 'category') return `#/category/${encodeURIComponent(route.params?.id || 'all')}`;
  return `#/${route.name}`;
}

export class Router {
  constructor(bus) {
    this.bus = bus;
    this.current = parseHash();
    this.onHashChange = this.onHashChange.bind(this);
  }

  start() {
    window.addEventListener('hashchange', this.onHashChange);
    if (!location.hash) location.replace('#/home');
    this.current = parseHash();
  }

  stop() {
    window.removeEventListener('hashchange', this.onHashChange);
  }

  onHashChange() {
    this.current = parseHash();
    this.bus.emit('route:change', this.current);
  }

  navigate(route) {
    const hash = buildHash(route);
    if (location.hash === hash) {
      this.current = parseHash(hash);
      this.bus.emit('route:change', this.current);
      return;
    }
    location.hash = hash;
  }

  back() {
    if (history.length > 1) history.back();
    else this.navigate({ name: 'home', params: {} });
  }
}

export const router = new Router(bus);
