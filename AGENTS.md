# 港口小镇

本目录是基于 Little City 的独立经营游戏开发分支，网页和小红书均从 `src/harbor/main.ts` 启动。保留上游及第三方许可，独立保存经营记录。

运行环境为 Node.js 22.12+。安装依赖后用 `npm run dev` 启动网页，用 `npm run build:xhs` 生成小红书产物。预览目录为 `../交付/小工具预览`，发布包为 `../交付/港口小镇.zip`。开发与交付使用 D 盘。

- 交付前运行类型检查、相关测试、静态包审计和官方模拟器回归。用 `redapp dev --dir "../交付/小工具预览" --agent` 启动官方模拟器。
- 平台存档、全屏分享及相册按当次公开接口执行。扫码、上传和发布按当次授权执行。

[小红书容器能力清单](https://miniapp-sandbox.xiaohongshu.com/minitool/doc)
