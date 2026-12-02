import { atlasCell, atlasColumns, iconIds } from './hud-icon-index';

export const ink = '#392f29', muted = '#776b5a', paper = '#fffaf0', line = '#a69983', leaf = '#dceac1';
export interface Rect { x: number; y: number; w: number; h: number }
// A full repaint can also report the guaranteed transparent interval between the controls.
export type HudUpdate = boolean | Rect | { clearRows: [number, number] };
export const inside = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const icons = new Map(iconIds.map((id, index) => [id, index]));

export class Paint {
  private atlas?: HTMLImageElement;
  constructor(readonly ctx: CanvasRenderingContext2D, changed: () => void, source?: HTMLImageElement) {
    if (source) {
      source.onload = () => { this.atlas = source; changed(); };
      source.src = 'hud-icons.png';
    }
  }
  font(size: number, bold = false) {
    this.ctx.font = (bold ? 'bold ' : '') + size + 'px "PingFang SC","Microsoft YaHei",sans-serif';
  }
  box(r: Rect, fill: string, stroke = '', radius = 9, width = 1) {
    const {x,y,w,h} = r, c = this.ctx, a = Math.max(0, Math.min(radius, w / 2, h / 2));
    c.beginPath(); c.moveTo(x + a, y); c.lineTo(x + w - a, y);
    c.quadraticCurveTo(x + w, y, x + w, y + a); c.lineTo(x + w, y + h - a);
    c.quadraticCurveTo(x + w, y + h, x + w - a, y + h); c.lineTo(x + a, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - a); c.lineTo(x, y + a);
    c.quadraticCurveTo(x, y, x + a, y); c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  }
  panel(r: Rect, radius = 13) {
    this.box({...r, x:r.x + 1, y:r.y + 3}, 'rgba(99,82,62,.33)', '', radius);
    this.box(r, paper, ink, radius, 1.8);
  }
  circle(x:number, y:number, radius:number, fill:string, stroke = '', width = 1) {
    const c = this.ctx; c.beginPath(); c.arc(x,y,radius,0,Math.PI*2); c.fillStyle=fill; c.fill();
    if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.stroke(); }
  }
  text(text: string, x:number, y:number, size = 14, color = ink, align: CanvasTextAlign = 'left', bold = false, limit?:number) {
    const c = this.ctx; this.font(size, bold); c.textAlign=align; c.textBaseline='middle'; c.fillStyle=color;
    let label = String(text);
    if (limit !== undefined && c.measureText(label).width > limit) {
      const chars = Array.from(label);
      while (chars.length && c.measureText(chars.join('') + '…').width > limit) chars.pop();
      label = chars.join('') + '…';
    }
    c.fillText(label,x,y);
  }
  wrap(text: string, width:number, size = 14) {
    this.font(size);
    const rows = []; let row = '';
    for (const letter of text) {
      if (letter === '\n' || (row && this.ctx.measureText(row + letter).width > width)) {
        rows.push(row); row = '';
      }
      if (letter !== '\n') row += letter;
    }
    if (row) rows.push(row);
    return rows;
  }
  icon(id: string, x:number, y:number, size:number, fallback?:string) {
    const i = icons.get(id) ?? icons.get('unknown')!;
    if (this.atlas) {
      this.ctx.drawImage(this.atlas,(i % atlasColumns)*atlasCell,Math.floor(i / atlasColumns)*atlasCell,atlasCell,atlasCell,x,y,size,size);
    } else {
      // Keep text-only controls legible while the local icon sheet decodes.
      const marks: Record<string,string> = { menu:'≡', undo:'↶', redo:'↷', close:'×', less:'−', more:'＋', guide:'册', wings:'飞', island:'岛', tune:'色' };
      this.text(fallback ?? marks[id] ?? '·',x+size/2,y+size/2,Math.min(20,size*.8),muted,'center');
    }
  }
  clip(r:Rect) {
    this.ctx.save(); this.ctx.beginPath(); this.ctx.rect(r.x,r.y,r.w,r.h); this.ctx.clip();
  }
}
