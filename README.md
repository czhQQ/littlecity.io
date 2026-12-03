# little city

## 小小城手记 · TapTap H5

使用 2026 年 11 月 28 日首次成功生成手机试玩码的小红书原包。H5 构建保留原包的游戏 JavaScript、样式、音乐和图鉴，通过一份浏览器脚本把宿主接口映射到 TapTap，并提供网页存档回退。原作者与依赖的许可随原包保留。

用 Python 3 打包，将当时归档的 `Little-City-XHS-local.zip` 作为参数。构建会核对原包的 SHA-256，并逐文件核对游戏代码和资源。

```sh
python -B taptap-h5/build.py /path/to/Little-City-XHS-local.zip
```

`taptap-h5-dist/game.zip` 是 TapTap H5 包，`taptap-h5-dist/preview/` 是可用本地 HTTP 服务器预览的站点。TapTap 普通小游戏和 H5 使用各自的包体类型和自测码，上传前先核对目标游戏已启用 H5。[TapTap 包体管理与自测](https://developer.taptap.cn/v3/cli/skills/taptap-package-management/)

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
