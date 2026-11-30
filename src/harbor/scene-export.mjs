/* global window, document, Image */
// Browser globals above belong to the explicitly serialized Playwright page callbacks.
// Run with node src/harbor/scene-export.mjs from the worktree. Requires the installed Chromium browser.
// It renders the source town once per building state, keeping the WebGL engine out of the mobile bundle.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import console from 'node:console';
import { createServer } from 'node:http';
import { build } from 'vite';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here,'../..');
const art = path.join(here,'scene-art');
const temp = path.join(art,'.bake-work');
if (process.platform === 'win32' && !/^D:/i.test(temp)) throw new Error('Use a D: worktree for the scene bake');
await fs.mkdir(temp,{recursive:true});
for (const key of ['TMP','TEMP','TMPDIR']) process.env[key]=temp;
const dist=path.join(temp,'web');
await build({configFile:false,root,base:'/',publicDir:false,resolve:{alias:{'@':path.join(root,'src')}},
  build:{outDir:dist,emptyOutDir:true,minify:false,rollupOptions:{input:path.join(here,'scene-bake.html')}}});
const server=createServer(async(req,res)=>{
  try{
    const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const f=path.resolve(dist,'.'+name);
    if(!f.startsWith(dist+path.sep))throw Error('Outside bake');
    res.setHeader('Content-Type',f.endsWith('.html')?'text/html':f.endsWith('.js')?'text/javascript':'application/octet-stream');
    res.end(await fs.readFile(f));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  const executable=process.env.CHROME_PATH || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':undefined);
  browser=await chromium.launchPersistentContext(path.join(temp,'chromium'),{executablePath:executable, headless:true,
    viewport:{width:1080,height:1660},downloadsPath:temp, artifactsDir:temp,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disk-cache-dir='+path.join(temp,'cache'),'--disable-background-networking']});
  const page=await browser.newPage();
  page.on('pageerror',e=>console.error(e)); page.on('console',m=>{if(m.type()==='error')console.error(m.text());});
  await page.goto('http://127.0.0.1:'+server.address().port+'/src/harbor/scene-bake.html');
  await page.waitForFunction(()=>typeof window.harborBake==='function');
  const files=await page.evaluate(async()=>{
    const pictures={};
    async function pixels(bridge,stall,boat){
      const url=await window.harborBake(bridge,stall,boat);
      const image=new Image();image.src=url;await image.decode();
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(image,0,0);
      return {c,g,bytes:g.getImageData(0,0,c.width,c.height)};
    }
    const base=await pixels(false,false,false);
    pictures.town=base.c.toDataURL('image/webp',.90);
    const thumbnail=document.createElement('canvas');
    thumbnail.width=320;thumbnail.height=Math.round(base.c.height*thumbnail.width/base.c.width);
    thumbnail.getContext('2d').drawImage(base.c,0,0,thumbnail.width,thumbnail.height);
    pictures.thumbnail=thumbnail.toDataURL('image/jpeg',.68);
    const offset=(base.c.width-1080)/2;
    // Co-located variants share their scene except for the actual footprint, shadows and adjoining street.
    for(const [name,bridge,stall,ship,box] of [
      ['boat',false,false,true,[360,880,730,1380]],
      ['bridge',true,false,false,[180,470,540,890]],
      ['stall',false,true,false,[530,540,940,1010]],
    ]){
      const layer=await pixels(bridge,stall,ship);
      const diff=layer.bytes,ref=base.bytes;
      let l=base.c.width,t=base.c.height,r=0,b=0;
      for(let y=0;y<base.c.height;y++)for(let x=0;x<base.c.width;x++){
        const idx=(y*base.c.width+x)*4;
        const changed=Math.abs(diff.data[idx]-ref.data[idx])>2 || Math.abs(diff.data[idx+1]-ref.data[idx+1])>2 || Math.abs(diff.data[idx+2]-ref.data[idx+2])>2;
        if(changed && x>=box[0]+offset && y>=box[1] && x<box[2]+offset && y<box[3]){
          l=Math.min(x,l);t=Math.min(y,t);r=Math.max(x,r);b=Math.max(y,b);
        }else diff.data[idx+3]=0;
      }
      if(r<=l||b<=t)throw Error('Empty plate '+name);
      layer.g.putImageData(diff,0,0);
      const tight=document.createElement('canvas');
      tight.width=r-l+1;tight.height=b-t+1;
      tight.getContext('2d').drawImage(layer.c,l,t,tight.width,tight.height,0,0,tight.width,tight.height);
      pictures[name]=tight.toDataURL('image/png');
      pictures[name+'Box']=[l-offset,t,r-l+1,b-t+1];
    }
    return pictures;
  });
  const placements={};
  for(const [name,value] of Object.entries(files)){
    if(name.endsWith('Box')){placements[name.slice(0,-3)]=value;continue;}
    if(name==='thumbnail'){
      await fs.writeFile(path.join(here,'scene-thumb.ts'),'// Embedded preview from the same Little City plate.\nexport const previewUrl = '+JSON.stringify(value)+';\n');
      continue;
    }
    const ext=name==='town'?'webp':'png';
    await fs.writeFile(path.join(art,name+'.'+ext),Buffer.from(value.slice(value.indexOf(',')+1),'base64'));
  }
  await fs.writeFile(path.join(art,'placement.json'),JSON.stringify(placements,null,2)+'\n');
  console.log(placements);
}finally{
  if(browser)await browser.close();
  server.close();
  if(!process.env.HARBOR_KEEP_BAKE && path.dirname(temp)===art && path.basename(temp)==='.bake-work')
    await fs.rm(temp,{recursive:true,force:true,maxRetries:3});
}
