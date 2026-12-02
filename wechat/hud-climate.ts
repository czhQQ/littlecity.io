import { settings, type Action, type HudState } from './hud-data';
import { type Paint, clamp, ink, muted, paper, type Rect } from './hud-paint';

export type ClimateMode = keyof typeof settings;
export const climateButtons = [['time','时间'],['season','季节'],['weather','天气']] as const;
const previewAction = {time:'previewTime',season:'previewSeason',weather:'previewWeather'};
const yellow = '#ffd96e';
const inset = 26;

/** The card follows the original phone slider: a 44px thumb on a pencil rail,
 * then one picture per stop. All geometry and touch samples use logical pixels. */
export class ClimateSlider {
  mode: ClimateMode | null = null;
  box: Rect = {x:0,y:0,w:1,h:111};
  private position = 0;
  private chosen: number | null = null;
  private dragging = false;
  private previewed = NaN;
  private paintedX = NaN;
  private paintedStop = -1;
  private settle: {from:number; to:number; start:number} | null = null;

  constructor(private readonly dispatch:Action) {}

  toggle(mode:ClimateMode, state:HudState) {
    const same=this.mode===mode;
    this.close();
    if (same) return;
    this.mode=mode;
    this.position=Math.max(0,settings[mode].findIndex(([id])=>id===state[mode]));
    this.chosen=null;
    this.paintedX=NaN;
  }
  close() {
    if (this.mode && this.dragging) this.dispatch('cancelClimate',this.mode);
    this.mode=null;
    this.dragging=false;
    this.settle=null;
  }
  private at(x:number) {
    const last=settings[this.mode!].length-1;
    return clamp((x-this.box.x-inset)/Math.max(1,this.box.w-inset*2)*last,0,last);
  }
  begin(x:number) {
    if (!this.mode) return;
    this.dragging=true;
    this.chosen=null;
    this.settle=null;
    this.previewed=NaN;
    this.move(x);
  }
  move(x:number) {
    if(!this.dragging || !this.mode)return;
    this.position=this.at(x);
    const step=this.mode==='weather'?Math.round(this.position):this.position;
    if(step===this.previewed)return;
    this.previewed=step;
    this.dispatch(previewAction[this.mode],step);
  }
  finish(x:number) {
    if(!this.dragging || !this.mode)return;
    const from=this.at(x), to=Math.round(from);
    this.dragging=false;
    this.chosen=to;
    this.position=from;
    this.settle=from===to ? null : {from,to,start:Date.now()};
    this.dispatch(this.mode,settings[this.mode][to]![0]);
  }
  update(read?: (mode:ClimateMode)=>number) {
    if (!this.mode || this.dragging) return;
    if(this.settle){
      const {from,to,start}=this.settle, t=clamp((Date.now()-start)/220,0,1);
      this.position=to+(from-to)*((1-t)**3);
      if(t>=1)this.settle=null;
    } else if(this.chosen!==null) {
      this.position=this.chosen;
    } else if(read) {
      const p=read(this.mode);
      if(Number.isFinite(p)) this.position=clamp(p,0,settings[this.mode].length-1);
    }
  }
  private thumbX() {
    return this.box.x+inset+(this.box.w-inset*2)*this.position/(settings[this.mode!].length-1);
  }
  private selected() { return this.chosen ?? Math.round(this.position); }
  changed(dpr:number) {
    return this.mode!==null && (Math.round(this.thumbX()*dpr)!==this.paintedX || this.selected()!==this.paintedStop);
  }
  paint(p:Paint,dpr:number,partial=false) {
    if(!this.mode)return;
    const {x,y,w,h}=this.box, mode=this.mode, list=settings[mode], count=list.length;
    // Keep panel border and translucent shadow intact on partial repaints.
    if (partial) {p.ctx.fillStyle=paper;p.ctx.fillRect(x+4,y+7,w-8,h-14);}
    else p.panel(this.box,12);
    const selected=this.selected(), label=climateButtons.find(([name])=>name===mode)![1];
    p.text(label,x+12,y+16,12,muted);
    p.text(list[selected]![1],x+45,y+16,13,ink,'left',true);
    const start=x+inset,end=x+w-inset,step=(end-start)/(count-1), railY=y+44;
    const c=p.ctx;
    c.save();c.lineCap='round';c.strokeStyle=ink;c.lineWidth=1.65;c.beginPath();
    c.moveTo(start,railY); c.quadraticCurveTo(start+(end-start)*.25,railY-1.5,start+(end-start)*.5,railY);
    c.quadraticCurveTo(start+(end-start)*.75,railY+1.4,end,railY-.4);
    for(let i=0;i<count;i++){const sx=start+i*step;c.moveTo(sx,railY-4.5);c.lineTo(sx+.5,railY+4.5);}
    c.stroke();c.restore();
    const thumb=this.thumbX();
    p.circle(thumb+1,railY+2,21,'rgba(76,61,44,.22)');
    p.circle(thumb,railY,21,yellow,ink,1.8);
    for(let i=0;i<count;i++){
      const [id,title]=list[i]!, sx=start+i*step, on=i===selected;
      c.save();c.globalAlpha=on?1:.66;
      p.icon(mode+'-'+id,sx-11,y+66,22);
      // The full current name is always in the heading. Preserve two-character
      // labels on narrow phones, even on the eight-stop weather rail.
      const name=i===0&&step<45?(mode==='time'?'流逝':mode==='season'?'轮转':'自动'):title;
      if(step>=28 || on) p.text(name,sx,y+96,10,on?ink:muted,'center',on,Math.max(25,step+2));
      c.restore();
    }
    c.globalAlpha=1;
    this.paintedX=Math.round(thumb*dpr);
    this.paintedStop=selected;
  }
}
