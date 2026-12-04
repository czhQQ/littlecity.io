# little city

## 小小城手记 · TapTap 小游戏 1.0.7

`taptap` 分支基于微信小游戏 1.0.0。原生入口在 `taptap/game.js`，建造、飞行和环境模拟复用原版 Three.js 渲染器。游戏为中文竖屏，音乐和图鉴随包提供。小镇和偏好保存在本机，可通过「小镇手册 → 分享迁移」复制小镇代码，或导入另一台设备上的小镇。

TapTap 版使用原作的建筑与地形着色。在实际城镇分辨率下检查颜色、物件轮廓与遮挡后，游戏会选择原作的双附件绘制。如果附件检查或首帧画面检查失败，会自动改用分别绘制颜色和轮廓的路径。Direct3D 后端直接使用分开绘制，减少启动和首次飞行时的着色器编译停顿。加载提示在第一个可用的城镇画面后关闭。

点顶部的日月、四季或天气图标即可展开对应的滑条。系统拒绝写入剪贴板时，可以长按手动复制完整代码。可装入单个二维码的小镇也可以截图分享。

### 构建和试玩

使用 Node.js 22.12+ 和 Python 3，从仓库根目录构建并测试。

```sh
npm ci
npm run pack:taptap
npm run test:taptap
```

`taptap-dist/game.zip` 是小游戏包，`taptap-dist/game/` 是可导入官方调试器的工程。打包脚本首次运行会下载指定版本的 TapTap 官方打包工具，校验其 SHA-256，后续复用缓存。每次打包会逐文件校验 ZIP。可用 `TAPTAP_PYTHON` 指定 Python 3 路径。`npm run build:taptap` 可单独生成调试工程。

本地回归在 Chromium WebGL 2 中加载构建后的原生入口，使用 `tap` 接口替身。`CHROME_PATH` 可指向已安装的 Chrome 或 Edge。`npm run test:taptap -- --controls` 可单独验证时间、季节和天气滑条。

`npm run test:taptap -- --render-check` 会在固定空岛上实际建成河畔小镇，核对屏幕使用的 GPU 缓冲和游戏生成的顶点数据，并检查盖房及重进存档。默认模拟仅接受三参数缓冲上传的宿主，可追加 `--standard-gl`、`--ignore-view` 或 `--no-readback` 对照其他宿主行为。

加入 `--house-visibility` 会逐类测量屋顶与墙面的实际可见面积，`--building-views` 则在四个机位逐栋对照。`npm run test:taptap -- --render-fallback` 模拟附件在启动探测和实际绘制时失效，验证游戏会完整重画同一座小镇并保留存档。

`npm run test:taptap -- --town-appearance` 核对首帧、全岛和住宅近景像素。加上 `--missing-diffuse` 可模拟实景颜色附件失写。可通过 `LC_QA_RIVER_FIXTURE` 指定包含 `grown.code` 的河畔旧档 JSON，通过 `LC_QA_XHS_REFERENCE` 指定原包全岛及近景截图目录。

TapTap 首包内含全部 110 张图鉴插图和三首钢琴曲，可离线使用。插图按界面实际展示宽度导出为 240 像素，保留透明通道。背景音乐采用单声道 MP3。更新原始媒体后，可使用 Pillow 和 FFmpeg 运行 `python scripts/compact-taptap-media.py`，刷新 `taptap/media` 下的资源。[TapTap 启动优化指南](https://developer.taptap.cn/minigameapidoc/dev/tutorial/performance/launch/launch-speed/)

本地性能复测使用实际显卡。构建后运行 `npm run bench:taptap` 测固定旧存档，运行 `npm run bench:taptap -- --fresh` 测首次建岛。报告保存在 `验收/TapTap/`，记录显卡名称、首帧、首次双指缩放生效的时间，以及建造视角、连续缩放和摇杆飞行各 10 秒的帧率、长帧和内存采样。旧存档还测量连续点按盖房时的帧率，以及从有效点按到游戏绘出下一帧的时间。计时从本地游戏入口开始，手机下载和宿主启动耗时需另看 TapTap 真机报告。

内部试玩使用开发包。通过 TapTap CLI 的 `test-qr-code` 为对应的 `package_id` 生成自测码，或者由测试人员点包体管理中的「自测」，用手机打开同一版游戏。确认首次建镇、连续盖房、缩放和重进存档后，再办理提审。

真机调试时，用 VS Code 打开 `taptap-dist/game/`，启动 TapTap MiniGame Debugger，填写后台的小游戏 ID，再由有测试权限的 TapTap 账号在同一局域网扫码。渲染使用 WebGL 2，TapTap 在 iOS 上要求系统版本至少为 15.0。[真机调试](https://developer.taptap.cn/minigameapidoc/dev/dev-support/debugging/) · [WebGL 2 支持范围](https://developer.taptap.cn/minigameapidoc/dev/tutorial/performance/runtime/webGL-rendering/)

### TapTap 平台配置

首屏建造工具栏与「小镇手册 → 小镇设置」都提供「隐私政策」。点击后调起 TapTap 官方协议全文，首次自动建镇期间也能查看。正式版本需在开发者中心「小游戏管理 → 基础配置 → 协议配置」按实际能力完善并启用本游戏的隐私保护指引，保留官方隐私授权弹窗。真机验收时检查所示运营主体及协议全文，再分别验证玩家同意与拒绝受保护能力时的表现。[官方隐私协议接口](https://developer.taptap.cn/minigameapidoc/dev/api/open-api/privacy/tap.openPrivacyContract/) · [小游戏行为规范](https://developer.taptap.cn/minigameapidoc/tap-operation/operation-standards/behavior-standards/)

- 工程默认使用《小小城手记》的公开 MiniAppID `tapmc3ej47l7yrg9bd`。为其他小游戏构建时，可用 `TAPTAP_APP_ID` 覆盖。
- 分享默认复制完整小镇代码。已有审核通过的卡片模板时，在构建前设置 `TAPTAP_SHARE_TEMPLATE` 为模板 ID，即可打开 TapTap 分享面板。小镇代码较短时随卡片传递，较长时先复制完整存档。[官方分享说明](https://developer.taptap.cn/minigameapidoc/dev/tutorial/open-capabilities/share/)
- 包内的 `licenses.json` 收录 Little City 和 Three.js 的许可证。

### 为正式版本启用登录

默认构建可直接建造和保存小镇。正式送审前需用实际小游戏账号验证 TapTap 登录。分支内的 `server/taptap-auth.mjs` 提供国内版换码服务，只使用 Node 标准库。[官方审核规范](https://developer.taptap.cn/minigameapidoc/tap-operation/operation-standards/review-standards/) · [官方换码接口](https://developer.taptap.cn/minigameapidoc/dev/server/login/code2Session/)

1. 在服务器设置 `TAPTAP_APP_ID`、`TAPTAP_APP_SECRET` 和独立的随机签名密钥 `TAPTAP_SESSION_SECRET`（至少 32 字节），然后运行 `node server/taptap-auth.mjs`。默认监听 `127.0.0.1:8787`，端口可用 `PORT` 指定。
2. 通过 HTTPS 反向代理将 `/v1/taptap/login` 和 `/v1/taptap/session` 转发给该服务，在 TapTap 后台将此域名加入合法请求域名。
3. 构建前设置 `TAPTAP_AUTH_ORIGIN` 为上述 HTTPS 源地址，再运行 `npm run pack:taptap`。在真机的「小镇设置」中点「TapTap 登录」，确认后才会发送一次性凭证。客户端将短时会话保存在内存，小镇存档仍保存在设备。服务端密钥仅配置在服务端。

## 微信小游戏基线

微信版基于 Derek Yao 与贡献者的 Little City（MIT）开发，入口在 [wechat/main.ts](wechat/main.ts)，原生启动文件在 [wechat/game.js](wechat/game.js)。微信适配包括触摸建造与飞行、时间季节天气滑条、本机存档、图鉴和分享。城镇逻辑和渲染代码位于 [src](src)，随包图鉴和音乐位于 [public](public)。

在仓库根目录使用 Node.js 22.12 或更高版本运行以下命令。

```sh
npm ci
npm run typecheck:wechat
npm run build:wechat
npm run test:wechat
```

在微信开发者工具中选择「小游戏」，导入构建生成的 `minigame/`。测试脚本支持通过 `CHROME_PATH` 指定 Chromium 浏览器。主包与图鉴、音乐分包均由同一份源码构建，包内的 `licenses.json` 收录 Little City 与 Three.js 的许可。

a little hand-drawn city builder. you place a few blocks, they turn into a town, and then people move in and start living there.

it's free, runs in your browser, works on your phone too.

**[play it → littlecity.io](https://littlecity.io/?utm_source=github)**

come hang out on [the discord](https://discord.gg/eGgTMmV2cr): show off your towns, report bugs, ask for things.

[![a hand-drawn island town with a castle, a harbour and a lighthouse](docs/readme/welcome.jpg)](https://littlecity.io/?utm_source=github)

you can fly down into it and just look around. yes, you can nuke it, they'll build it back. or hit "grow a town" and it builds a whole one for you.

| ![flying through a wedding on the square](docs/readme/fly.jpg) | ![a mushroom cloud over the town](docs/readme/nuke.jpg) | ![a whole new town, grown by itself](docs/readme/grow.jpg) |
| --- | --- | --- |

there are over 80 special buildings and events to find: [the guide](https://littlecity.io/guide/) has them all. no art files for the town, every line is drawn in code.

## run it

the code is here, on the `main` branch of [yaoderek/littlecity.io](https://github.com/yaoderek/littlecity.io); the built site is served from its `gh-pages` branch. needs node 22.12 or newer.

```sh
git clone https://github.com/yaoderek/littlecity.io.git
cd littlecity.io
npm install
npm run dev
```

`npm run check` runs the types, the lint and the tests. it's typescript and [three.js](https://threejs.org).

hosting your own copy? keep the analytics key in `.env.production` so plays get counted, and link back to [littlecity.io](https://littlecity.io/).

## license

[MIT](LICENSE). made by [Derek Yao](https://github.com/yaoderek), with [Nano-AI](https://github.com/Nano-AI).
