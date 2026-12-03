import { placedInfo, type PlacedKind } from '@/core/kinds';
import { RAMPS } from '@/style/palette';
import type { DepthPreference, TownDepth } from '../taptap/depth-check';
import { isToolId, isFloorPiece, isLandTool, drawerItems, type ItemId, type DrawerId } from '@/ui/pieces';

export type Action = (type: string, value?: string | number | boolean) => void;
export interface HudViewport {
  width: number;
  height: number;
  pixelRatio: number;
  /** Actual WebGL screen buffer in physical pixels; window and input sizes stay logical. */
  backingWidth?: number;
  backingHeight?: number;
  safeArea?: { top: number; bottom: number; left: number; right: number };
  capsule?: { top: number; bottom: number; left: number; right: number };
}
export interface HudTown { id: string; name: string; current?: boolean }
export interface HudGuide { id: string; name: string; how: string; group: string; found: boolean; present?: boolean; when?: string; buildable?: boolean }
export interface HudState {
  depthPreference?: DepthPreference;
  activeDepth?: TownDepth;
  showPrivacy?: boolean;
  loginStatus?: string;
  codeShareOnly?: boolean; canAddToDesktop?: boolean; canSavePostcard?: boolean;
  item: string; swatch: number | 'auto'; style: number; length: number;
  canUndo: boolean; canRedo: boolean; flying: boolean; preparingFlight?: boolean;
  townName: string; towns: readonly HudTown[]; guide: readonly HudGuide[];
  music: boolean; sound: boolean; rebuild: boolean; raiders: boolean;
  time: string; season: string; weather: string;
  busy: boolean | string; canSkip?: boolean; population?: number; mood?: number; townEvent?: string;
}
export const defaultState: HudState = {
  item: 'auto', swatch: 'auto', style: 0, length: 1, canUndo: false, canRedo: false,
  flying: false, townName: '我的小镇', towns: [], guide: [],
  music: false, sound: true, rebuild: true, raiders: false, time: 'run', season: 'run', weather: 'auto', busy: false,
};
export const drawers: [DrawerId, string][] = [
  ['build','建造'], ['ground','地面'], ['nature','自然'], ['tools','工具'], ['mischief','捣蛋'],
];
export const toolNames: Record<string, string> = {
  auto:'自动', house:'房屋', tower:'高塔', lighthouse:'灯塔', arch:'拱桥', dock:'码头', marble:'大理石', pillar:'石柱', stairs:'楼梯', windmill:'风车',
  path:'小路', plaza:'广场', field:'球场', fence:'栅栏', wall:'矮墙', stall:'摊位', tree:'树', garden:'花园', fountain:'喷泉', raise:'抬高', dig:'挖低',
  level:'平整', change:'变形', paint:'上色', erase:'移除', torch:'闪电', bomb:'炸弹', nuke:'核弹', raid:'海盗', mallet:'木槌', hand:'提起', ufo:'飞碟', mend:'修补', idle:'自由观察',
};
export const toolTips: Record<string,string> = {
  auto:'点陆地、水面或建筑。自动方块会按周围环境变成不同部件。',
  house:'点空地盖房，点屋顶加一层。相邻的房屋会自然连在一起。',
  dock:'点水面延伸码头。靠近岸边或其他码头更容易接起来。', field:'在房屋旁铺设球场，连成的大小和形状决定运动项目。',
  change:'点一下方块改变种类；点楼梯可转向。', paint:'在工具设置中选好颜色，再点需要上色的方块。', erase:'点需要移除的部件。左侧撤销按钮可退回上一步。',
  raise:'在陆地上点按或拖动，抬高一个地层。拖动海面可以转动视角。', dig:'在陆地上点按或拖动，挖低一个地层。挖到底时会露出水面。',
  level:'从想保留的高度开始，在地面上拖动，让一片地面变平。',
  torch:'点一座建筑或一艘船，引来一道闪电。', bomb:'点一处地面投下炸弹，点海面会溅起水花。',
  nuke:'点下去会炸出一个大坑，波及周围街区。可以撤销。', raid:'点海岸召来海盗。镇民会躲避，守卫会赶来。',
  mallet:'点一座建筑敲击一下，每次加深一层损伤。', hand:'按住镇民、动物或小船，拖动后松手把它放下，快速甩动可以抛出。',
  ufo:'点一处街道，飞碟会去寻找附近的居民。', mend:'点受损建筑进行修补，每次恢复一层。',
};
export const toolsIn = (drawer: DrawerId) => drawerItems(drawer);
export const styleNames = ['随机', '港口', '茅草', '都铎', '庄园', '农舍', '别墅'];
export const settings = {
  time: [['run','自然流逝'], ['dawn','清晨'], ['day','白天'], ['dusk','黄昏'], ['night','夜晚']],
  season: [['run','四季轮转'], ['spring','春天'], ['summer','夏天'], ['autumn','秋天'], ['winter','冬天'], ['festival','节庆']],
  weather: [['auto','自然变化'], ['clear','晴朗'], ['cloudy','多云'], ['wind','大风'], ['fog','薄雾'], ['rain','下雨'], ['storm','雷雨'], ['snow','下雪']],
} as const;
export const townTypes = [['random','随机小镇'],['harbour','港口小镇'],['marble','大理石城'],['castle','城堡小镇'],['market','集市小镇'],['river','河畔小镇'],['farming','农庄村落'],['hill','山地小镇'],['gardens','花园小镇']];
export const islandTypes = [['random','随机海岛'],['plains','平原'],['hills','丘陵'],['mountain','山地'],['valley','河谷'],['islands','群岛']];
export function swatchColors(item: string): readonly string[] {
  const id = item as ItemId;
  const ramp = item === 'idle' || isToolId(id) || isFloorPiece(id) || isLandTool(id) ? 'wall' : placedInfo(id as PlacedKind)?.ramp;
  return RAMPS[ramp && ramp !== 'none' ? ramp : 'wall'];
}
