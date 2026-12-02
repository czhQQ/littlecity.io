# little city

## 小小城手记 · 微信小游戏 1.0.0

本分支收录《小小城手记》微信版源码。游戏基于 Derek Yao 与贡献者的 Little City（MIT）开发，微信入口在 [wechat/main.ts](wechat/main.ts)，原生启动文件在 [wechat/game.js](wechat/game.js)。微信适配包括触摸建造与飞行、时间季节天气滑条、本机存档、图鉴和分享。城镇逻辑和渲染代码位于 [src](src)，随包图鉴和音乐位于 [public](public)。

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
