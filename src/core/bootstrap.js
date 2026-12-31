/**
 * 舱集 · 启动装配
 * 依次初始化：JSON 配置 -> 状态 -> 路由 -> 服务 -> 外壳 -> 输入层
 */

import { bus } from './bus.js';
import { store } from './store.js';
import { router } from './router.js';
import { inputManager } from './input.js';
import { focusManager } from './focus.js';
import { configLoader } from '../data/configLoader.js';
import { repository, setConfigGetter } from '../data/repository.js';
import { InstallerService } from '../services/installer.js';
import { Shell } from '../ui/shell.js';

async function bootstrap() {
  const boot = globalThis.CabinHubBoot || null;
  // 每次冷启动静默联网读取最新远程配置，不弹刷新提示；网络失败时由加载器回退离线缓存
  const result = await configLoader.load(
    boot ? (p) => boot.setProgress(p.percent, p.text) : undefined
  );
  store.applyConfig(result.config, {
    source: result.source,
    url: result.url,
    updatedAt: result.updatedAt,
    error: result.error,
  });
  setConfigGetter(() => store.getState().config);

  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  if (theme === 'light' || theme === 'dark') store.setState({ theme });

  const installer = new InstallerService(bus);
  const shell = new Shell({ store, repository, installer, configLoader });

  bus.on('route:change', (route) => {
    store.setState({ route });
  });

  router.start();
  store.setState({ route: router.current });
  await shell.init();
  inputManager.start();
  boot?.finish();

  // 暴露调试句柄与原生桥，便于真机 WebView 中检查配置源、清理缓存与检查更新
  globalThis.CabinHub = {
    store, router, focusManager, installer, repository, configLoader, bus,
    native: globalThis.CabinHubNative || null,
  };
}

bootstrap().catch((err) => {
  console.error('[CabinHub] 启动失败', err);
  globalThis.CabinHubBoot?.fail('舱集启动失败，请稍后重试');
  document.getElementById('app').innerHTML =
    `<div style="padding:48px;color:#f28b8b;font-family:sans-serif">舱集启动失败：${String(err)}</div>`;
});
