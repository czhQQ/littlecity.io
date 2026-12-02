import { keyY, CELL_H } from '@/core/grid';
import { mischiefOf } from '@/life/mischief/director';
import { ufosOf } from '@/life/mischief/ufo.system';
import { raidsOf } from '@/life/raid/raids';
import type { TownView } from '@/render/api';
import type { ShapePlan } from '@/resolve/plan';
import { createHand } from '@/ui/hand';
import type { MischiefToolId } from '@/ui/pieces';
import { pickCell, type Pick } from '@/ui/pick';
import { say } from '@/i18n';

export function createTownMischief(view: TownView, shapeNow: () => ShapePlan | null) {
  const director = mischiefOf(view.stage);
  const hand = createHand(view, (x, y) => {
    const shape = shapeNow();
    if (!shape) return null;
    const picked = pickCell(view.screenToRay(x, y), shape.world, shape.terrain);
    if (picked?.hit !== 'block') return null;
    const kind = shape.kinds.get(picked.cell);
    if (!kind || !['house', 'tower', 'lighthouse', 'windmill', 'marble', 'stall'].includes(kind)) return null;
    return shape.structureAt.get(picked.cell) ?? null;
  });
  function use(tool: MischiefToolId, picked: Pick | null, visible?: (sx: number, sy: number) => boolean): string | null {
    if (tool === 'hand') return '按住居民、动物或建筑，再拖动松手';
    if (tool === 'raid') {
      const at = picked ? { x: picked.point[0], z: picked.point[2] } : null;
      const reason = raidsOf(view.stage).summon({ at });
      return reason ? say(reason) : null;
    }
    if (!picked) return '请点一下岛上的位置';
    const [x, y, z] = picked.point;
    if (tool === 'ufo') {
      const ufos = ufosOf(view.stage);
      if (!ufos) return '小镇正在准备中';
      ufos.call(x, y, z, (wx, wy, wz) => {
        const [sx, sy] = view.worldToScreen([wx, wy, wz]);
        return sx >= 12 && sy >= 12 && sx <= view.canvas.clientWidth - 12 &&
          sy <= view.canvas.clientHeight - 12 && (!visible || visible(sx, sy));
      });
      return null;
    }
    if (tool === 'bomb' || tool === 'nuke') {
      const elevation = picked.hit === 'block' && picked.normal[1] > 0 ? (keyY(picked.cell) + 1) * CELL_H : y;
      if (tool === 'bomb') director.dropBomb([x, elevation, z]);
      else director.dropNuke([x, elevation, z]);
      return null;
    }
    if (picked.hit !== 'block') {
      if (tool === 'torch') {
        const vessel = director.vesselAt(x, z);
        if (!vessel) return '请点一座建筑或一艘船';
        director.strikeVessel([vessel[0], y + 0.9, vessel[1]]);
        return null;
      }
      return tool === 'mend' ? '请点一座受损的建筑' : '请点一座建筑';
    }
    if (tool === 'torch') return director.strike(picked.cell, picked.point) ? null : '这里点不着';
    if (tool === 'mallet') return director.knock(picked.cell) ? null : '这座建筑已经变成废墟了';
    return director.mend(picked.cell, false) ? null : '这座建筑完好无损';
  }
  function undo() {
    if (director.active) {
      director.cancel();
      return true;
    }
    director.undoing();
    return false;
  }
  return { director, hand, use, undo };
}
