/** 将根目录的 Web 框架同步到原生壳 assets，再执行 gradlew assembleRelease 即可出新包 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const dest = path.join(here, 'app/src/main/assets/web');

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(path.join(dest, 'config'), { recursive: true });
// 业务配置 cabinhub-config.json 不打包进 APK，运行时从远程服务器获取
fs.copyFileSync(path.join(root, 'config', 'app.config.js'), path.join(dest, 'config', 'app.config.js'));
for (const item of ['index.html', 'src']) {
  fs.cpSync(path.join(root, item), path.join(dest, item), { recursive: true });
}
console.log('已同步 Web 资源（不含业务 JSON）-> ' + dest);
