# 舱集 · CabinHub

面向车机大屏的轻量化应用市场：遥控器方向键与触控均可操作，业务配置全部由网络 JSON 下发，不打包进 APK。

- Android 应用 ID：`CabinHub.tv`
- 当前形态：车机（`car`）；TV 形态相关功能已暂时移除，保留恢复可能
- 当前版本：`0.2.3`（versionCode 203）

## 示例图

| 首页 · 浅色（主题跟随时间） | 首页 · 深色（轮播第 2 张） |
| --- | --- |
| ![首页浅色](docs/screenshots/home-light.png) | ![首页深色](docs/screenshots/home-dark.png) |

| 设置页 | 搜索页 |
| --- | --- |
| ![设置页](docs/screenshots/settings.png) | ![搜索页](docs/screenshots/search.png) |

应用详情页：

![详情页](docs/screenshots/detail.png)

## 核心特性

- **配置纯网络下发 + 多级代理容灾**：`config/cabinhub-config.json` 随源码入库供网络读取，但不打包进 APK。加载器支持带 `//` 中文行内注释的 JSONC，主地址失效时自动依次回退 5 个备用代理与 GitHub raw 直连；每次冷启动真实请求，全失败才用本地缓存兜底。
- **遥控器空间焦点导航**：按视觉行带逐层推进，横向严格同行不跨行，纵向不跨区块跳行；到达边界时焦点不动并沿方向轻抖提示，统一单一焦点白框。
- **首页 Hero 轮播**：多条 `featured` 自动轮播，支持方向键、页码箭头与触摸/鼠标滑动；手动切换后冷却一个周期，无新指令即恢复自动轮播，切换带方向性淡入滑入动画。
- **首页结构**：Hero 轮播 +「为你推荐」（由 `showInHomeRecommend` 控制）+「最近更新」（按 `updatedAt` 倒序，最多两行）。
- **搜索**：支持中文、全拼与首字母匹配（如 `导航` / `daohang` / `dh`），草稿与提交分离，点「搜索」出结果，并为遥控器提供屏幕拼音键盘。
- **设置页**：主题跟随时间（默认开启，07:00–18:00 浅色，其余深色）、主题外观、字体大小、清除缓存、关于舱集（含在线更新）。
- **APP 在线更新**：以 GitHub Releases API 为唯一数据源，冷启动延迟 2.5 秒静默检查，支持「忽略此版本」、红点提示、下载进度与系统安装；API 查询与 APK 下载均支持多代理候选依次回退，最后兜底直连。
- **低配车机友好**：零依赖原生 ES Module Web 内核 + WebView 原生壳；手动接管滚动与惯性、一次遍历收集焦点候选、图片懒加载、安装进度局部 DOM 更新、内存紧张时停止动画。

## 目录结构

```text
config/
  app.config.js              # 引导参数：远程配置地址、回退地址、键位映射
  cabinhub-config.json       # 业务配置（逐字段中文注释，网络下发，不打包进 APK）
src/
  core/                      # 启动、状态、路由、输入、焦点、滚动
  data/                      # 配置加载、仓储、离线拼音映射
  services/                  # 安装管理、APP 在线更新
  ui/                        # 外壳、组件、各页面视图
  styles/                    # 主题令牌与布局样式
platform/android-tv/         # Android WebView 原生壳（含 MainActivity、FileProvider）
scripts/version-sync.mjs     # 版本号同步与 versionCode 派生
config-editor.html           # 单文件可视化配置编辑器（读取/表单/JSONC/GitHub 直连保存/一键切换节点）
build-release.bat            # Windows 一键打包脚本
docs/screenshots/            # README 示例图
```

## 配置与修改

远程配置地址在 `config/app.config.js` 中定义，也支持以下覆盖方式：

- 浏览器：`?config=<url>`
- Android Intent：`am start --es config_url <url> CabinHub.tv/.MainActivity`

默认主地址：

```text
https://gh-proxy.com/https://raw.githubusercontent.com/kudian520/CabinHub/main/config/cabinhub-config.json
```

回退顺序（APP 自动依次尝试，无需手动干预）：

1. `https://gh-proxy.com/`（主）
2. `https://cdn.gh-proxy.com/`（raw / API / APK 全通）
3. `https://gh-proxy.at9.net/`
4. `https://ghproxy.net/`
5. `https://ghfast.top/`
6. `https://raw.githubusercontent.com/` 直连（最后兜底）

修改配置的流程：打开 `config-editor.html` 读取线上配置 → 在表单或 JSON 源码页编辑 → 填入具备 `Contents: read and write` 权限的 GitHub PAT 后点「保存到 GitHub」直接提交到 `main`（也可下载 JSON 后手动提交，或点「GitHub 网页编辑」）→ 重开 APP 即生效。Token 仅存本机浏览器，不打包进 APK；连接区提供「一键切换节点」按钮（主代理 / 备用①~④ / 直连）与「API 直连 / API 代理」快速切换，主代理失效时点一下即可换线读取。注意代理节点对 raw 文件通常有约 60 秒 CDN 缓存，刚提交后主代理可能短暂返回旧内容，编辑器优先读 GitHub Contents API 实时内容，APP 稍后自动刷新。

## 构建与发布

```bat
build-release.bat
```

- 版本号单一真源：`config/cabinhub-config.json` 的 `meta.version`（`major.minor.patch`）；打包前 `scripts/version-sync.mjs` 自动同步 `appUpdate.version` 并派生 `versionCode = major*10000 + minor*100 + patch`。
- APK 命名：`CabinHub-{端}-v{版本}-{类型}-{yyyyMMdd}-{HHmm}`，例如 `CabinHub-car-v0.2.3-release-20261231-1742`。
- 正式包直接输出到仓库根目录；APK 走 GitHub Releases 分发，不进源码仓库。
- 签名文件需本地放回 `platform/android-tv/keystore/CabinHub.jks`（alias `cabinhub`，密码 `ku1234`），公钥仓库不保存私钥。

## 下载

前往 [Releases](https://github.com/kudian520/CabinHub/releases) 下载最新车机正式包；车机/模拟器安装后即可通过遥控器或触控使用。
