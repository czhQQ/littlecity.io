# TapTap 小游戏 · Little City

`taptap` 分支从微信小游戏 1.0.0 移植。TapTap 原生入口和配置在 `taptap/`，与微信共用的游戏源码在 `wechat/` 和 `src/`。平台接口或界面变更须检查相应目标的构建。运行 `npm run pack:taptap` 生成 `taptap-dist/game.zip`，运行 `npm run test:taptap` 验证竖屏交互和存档。

## 小红书小游戏

在 `czhQQ/littlecity.io` 的 `xhs` 分支维护免费中文版 Builder Hub 小工具。`main` 跟踪上游，合入上游更新和维护小红书版本都在 `xhs` 分支进行。版权声明和 MIT 许可随包存放在 `licenses.json`，游戏界面只展示游戏内容和操作说明。

保留现有玩法、资源和存档。小红书版关闭付费、广告、打赏和上游分析。Web 版继续使用常规 Vite 构建。

- 使用 Node.js 22.12+ 和 Python 3。先运行 `npm ci`，再运行 `npm run build:xhs`。构建默认生成预览目录 `xhs-dist` 和 ZIP `Little-City-XHS-local.zip`。可用 `XHS_OUTPUT_DIR`、`XHS_ARCHIVE_PATH` 指定 D 盘产物路径，用 `XHS_PYTHON` 指定 Python 3 入口。
- 推送源码前运行 `npm run typecheck`、`npm run lint` 和 `npm test`。用 `redapp dev --dir ./xhs-dist --agent` 在本地启动官方模拟器。扫码预览、上传、送审和公开发布按当次授权执行。
- 小工具用平台 Storage 保存进度，存档独立于电脑网页版。跨端迁移通过复制和粘贴小镇代码，图片走平台相册或分享。
- 音乐在开始播放时从包内加载，飞行模式的着色器在使用时准备，图鉴首次打开时绘制。修改启动流程后核对首个可交互画面和这些延后加载的功能。

[小红书容器能力清单](https://miniapp-sandbox.xiaohongshu.com/minitool/doc)
