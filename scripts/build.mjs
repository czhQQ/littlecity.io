import { build, normalizePath } from 'vite'
import { cp, mkdir, readFile, readdir, writeFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = path.join(root,'minigame')
const from = (...parts) => path.join(root,...parts)
const chineseTable=normalizePath(from('src','i18n','locales','zh.json'))
await mkdir(out,{recursive:true})
const scope = `const window=GameGlobal.littleCityEnvironment,self=window,globalThis=window,document=window.document,navigator=window.navigator,performance=window.performance,AudioContext=window.AudioContext,localStorage=window.localStorage,requestAnimationFrame=window.requestAnimationFrame,cancelAnimationFrame=window.cancelAnimationFrame,queueMicrotask=fn=>Promise.resolve().then(fn);`
await build({
  root, configFile:false, publicDir:false,
  plugins:[{
    name:'wechat-chinese-table',
    enforce:'pre',
    // Keep the release module ID while using the Chinese copy shipped with the native UI.
    load(id){ return id===chineseTable ? readFile(from('wechat','zh.json'),'utf8') : null }
  }],
  resolve:{alias:{'@':from('src')}},
  define:{'import.meta.env.VITE_XHS':JSON.stringify('1')},
  build:{
    target:'es2019', outDir:out, emptyOutDir:false, minify:'oxc', reportCompressedSize:false,
    lib:{entry:from('wechat','main.ts'), formats:['cjs'], fileName:()=>'city.js'},
    rolldownOptions:{output:{codeSplitting:false,banner:"const {WeakRef,FinalizationRegistry,Intl}=require('./native-compat.js');"+scope}}
  }
})
for(const file of ['game.js','game.json','runtime.js','native-compat.js','hud-icons.png']){
  await cp(from('wechat',file),path.join(out,file))
}
const config=JSON.parse(await readFile(from('wechat','project.config.json'),'utf8'))
const configPath=path.join(out,'project.config.json')
let existing={}
try { existing=JSON.parse(await readFile(configPath,'utf8')) } catch {}
const appid=process.env.WECHAT_APPID || existing.appid || config.appid
if(appid!=='touristappid' && !/^wx[a-f0-9]{16}$/i.test(appid)) throw Error('小游戏 AppID 格式有误')
await writeFile(configPath,JSON.stringify({...config,appid},null,2)+'\n')
for(const dir of ['guide','music']){
  await cp(from('public',dir),path.join(out,dir),{recursive:true})
  await writeFile(path.join(out,dir,'game.js'),'// Packaged Little City '+dir+' resources.\n')
}
await cp(from('public','og.jpg'),path.join(out,'share.jpg'))
const licences = {}
for(const [name, file] of Object.entries({'Little City':'LICENSE','three.js':'node_modules/three/LICENSE'})) {
  const text=await readFile(from(file),'utf8')
  // Match the licence strings embedded in WeChat 1.0.0 across Git checkout modes.
  licences[name]=name==='Little City'?text.replace(/\r?\n/g,'\r\n'):text
}
await writeFile(path.join(out,'licenses.json'),JSON.stringify(licences,null,2))
async function bytes(dir) {
  const entries=await readdir(dir,{withFileTypes:true})
  let total=0
  for(const entry of entries) total+=entry.isDirectory()?await bytes(path.join(dir,entry.name)):(await stat(path.join(dir,entry.name))).size
  return total
}
const total=await bytes(out), music=await bytes(path.join(out,'music')), guide=await bytes(path.join(out,'guide'))
const main=total-music-guide
console.log({main,music,guide,total})
if(main>4*1024*1024 || total>30*1024*1024) throw Error('微信代码包超出大小限制')
