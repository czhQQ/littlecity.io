import { build, normalizePath } from 'vite'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, readFile, readdir, writeFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { tapVertexUploads } from './taptap-three.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const tapTarget = process.argv.includes('--taptap')
const platform = tapTarget ? 'taptap' : 'wechat'
const out = tapTarget ? path.join(root,'taptap-dist','game') : path.join(root,'minigame')
const authOrigin = tapTarget ? (process.env.TAPTAP_AUTH_ORIGIN || '').trim() : ''
if (authOrigin) {
  const url = new URL(authOrigin)
  if (url.protocol !== 'https:' || (authOrigin !== url.origin && authOrigin !== url.origin + '/')) {
    throw new Error('TAPTAP_AUTH_ORIGIN 须为 HTTPS 域名，可包含端口。')
  }
}
const from = (...parts) => path.join(root,...parts)
const chineseTable=normalizePath(from('src','i18n','locales','zh.json'))
await mkdir(out,{recursive:true})
const scope = `const window=GameGlobal.littleCityEnvironment,self=window,globalThis=window,document=window.document,navigator=window.navigator,performance=window.performance,AudioContext=window.AudioContext,localStorage=window.localStorage,requestAnimationFrame=window.requestAnimationFrame,cancelAnimationFrame=window.cancelAnimationFrame,queueMicrotask=fn=>Promise.resolve().then(fn);`
await build({
  root, configFile:false, publicDir:false,
  plugins:[tapTarget && tapVertexUploads(),{
    name:'wechat-chinese-table',
    enforce:'pre',
    // Keep the release module ID while using the Chinese copy shipped with the native UI.
    load(id){ return id===chineseTable ? readFile(from('wechat','zh.json'),'utf8') : null }
  }],
  resolve:{alias:{'@':from('src')}},
  define:{
    'import.meta.env.VITE_XHS': JSON.stringify('1'),
    'import.meta.env.VITE_TAPTAP': JSON.stringify(tapTarget ? '1' : ''),
    'import.meta.env.VITE_TAPTAP_SHARE_TEMPLATE': JSON.stringify(tapTarget ? process.env.TAPTAP_SHARE_TEMPLATE || '' : ''),
    'import.meta.env.VITE_TAPTAP_AUTH_ORIGIN': JSON.stringify(authOrigin.replace(/\/$/, '')),
  },
  build:{
    target:'es2019', outDir:out, emptyOutDir:tapTarget, minify:'oxc', reportCompressedSize:false,
    lib:{entry:from('wechat','main.ts'), formats:['cjs'], fileName:()=>'city.js'},
    rolldownOptions:{output:{
      codeSplitting:false,
      banner:"const {WeakRef,FinalizationRegistry,Intl}=require('./native-compat.js');"+scope,
      // Tap's Android GameContext installs tj-proxy in the module scope. Keep
      // private game bindings inside a closure, including after minification.
      ...(tapTarget ? {
        postBanner:';(function () {',
        postFooter:'})();',
        minify:{compress:true, mangle:{reserved:['tj']}, codegen:true}
      } : {})
    }}
  }
})
for(const file of ['runtime.js','native-compat.js','hud-icons.png']){
  await cp(from('wechat',file),path.join(out,file))
}
for(const file of ['game.js','game.json']){
  await cp(from(platform,file),path.join(out,file))
}
const config=JSON.parse(await readFile(from(platform,'project.config.json'),'utf8'))
const configPath=path.join(out,'project.config.json')
if (tapTarget) {
  if (process.env.TAPTAP_APP_ID) config.appid=process.env.TAPTAP_APP_ID
} else {
  let existing={}
  try { existing=JSON.parse(await readFile(configPath,'utf8')) } catch {}
  config.appid=process.env.WECHAT_APPID || existing.appid || config.appid
  if(config.appid!=='touristappid' && !/^wx[a-f0-9]{16}$/i.test(config.appid)) throw Error('微信小游戏 AppID 格式有误')
}
await writeFile(configPath,JSON.stringify(config,null,2)+'\n')
for(const dir of ['guide','music']){
  const source = tapTarget ? from('taptap','media',dir) : from('public',dir)
  await cp(source,path.join(out,dir),{recursive:true})
  if(!tapTarget) await writeFile(path.join(out,dir,'game.js'),'// Packaged Little City '+dir+' resources.\n')
}
await cp(from('public','og.jpg'),path.join(out,'share.jpg'))
const licences = {}
for(const [name, file] of Object.entries({'Little City':'LICENSE','three.js':'node_modules/three/LICENSE'})) {
  const text=await readFile(from(file),'utf8')
  // Match the licence strings embedded in WeChat 1.0.0 across Git checkout modes.
  licences[name]=name==='Little City'?text.replace(/\r?\n/g,'\r\n'):text
}
if (tapTarget) licences['qrcode-generator'] = await readFile(from('taptap','qrcode-LICENSE.txt'),'utf8')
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
if(!tapTarget && (main>4*1024*1024 || total>30*1024*1024)) throw Error('微信代码包超出大小限制')
if (tapTarget && process.argv.includes('--pack')) {
  const python = process.env.TAPTAP_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
  execFileSync(python, ['-B', from('scripts','pack-taptap.py')], {cwd:root, stdio:'inherit'})
}
