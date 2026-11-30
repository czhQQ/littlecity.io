import { getClientVersion, getMiniTool, isMiniTool } from '@/app/xhs';

type Rect = { top: number; right: number; bottom: number; left: number; width: number; height: number };
type WindowInfo = {
  windowWidth?: number;
  windowHeight?: number;
  safeArea?: Rect;
  menuButtons?: { capsule?: Rect | null; back?: Rect | null; me?: Rect | null; share?: Rect | null };
};
type Bridge = {
  getWindowInfo?: () => Promise<WindowInfo>;
  writeTempFile?: (options: { data: string }) => Promise<{ errMsg: string; filePath?: string }>;
  saveImageToPhotosAlbum?: (options: { filePath: string }) => Promise<{ errMsg: string }>;
  share?: (options: { type: 'image'; image_resource: string }) => Promise<{ errMsg: string }>;
};
type Outcome = { ok: boolean; message: string };
type PostcardResult = { cash: number; apples: number; voyages?: number; bread?: number };
const nativeBridge = (): Bridge | undefined => getMiniTool() as Bridge | undefined;

function applyWindowInfo(info: WindowInfo | undefined): void {
  if (!info?.safeArea) return;
  const { safeArea, menuButtons, windowWidth, windowHeight } = info;
  const visible = (rect?: Rect | null): rect is Rect =>
    !!rect && rect.width > 0 && rect.height > 0 && Number.isFinite(rect.bottom);
  const capsule = menuButtons?.capsule;
  const buttons = visible(capsule) ? [capsule] : [menuButtons?.back, menuButtons?.me, menuButtons?.share].filter(visible);
  const insets = {
    top: Math.max(safeArea.top, ...buttons.map(button => button.bottom)),
    right: (windowWidth ?? safeArea.right) - safeArea.right,
    bottom: (windowHeight ?? safeArea.bottom) - safeArea.bottom,
    left: safeArea.left,
  };
  for (const [edge, value] of Object.entries(insets)) {
    if (Number.isFinite(value)) document.documentElement.style.setProperty('--harbor-safe-' + edge, Math.max(0, value) + 'px');
  }
}

/** Initial native geometry is a snapshot. Re-read it once the controls have a layout. */
export function installSafeArea(): () => void {
  if (!isMiniTool && !nativeBridge()) return () => {};
  const host = window as Window & { xhs?: { launchOptions?: { miniToolEnv?: { windowInfo?: WindowInfo } } } };
  applyWindowInfo(host.xhs?.launchOptions?.miniToolEnv?.windowInfo);
  let request = 0;
  const refresh = async () => {
    const token = ++request;
    try {
      const version = await getClientVersion();
      const api = nativeBridge();
      if (version === null || version < 9490 || !api?.getWindowInfo) return;
      const info = await api.getWindowInfo();
      if (token === request) applyWindowInfo(info);
    } catch {
      // Keep the launch snapshot or the page's CSS safe-area fallback.
    }
  };
  const visibleAgain = () => { if (!document.hidden) void refresh(); };
  const frame = window.requestAnimationFrame(() => { void refresh(); });
  window.addEventListener('resize', refresh);
  document.addEventListener('visibilitychange', visibleAgain);
  return () => {
    request++;
    window.cancelAnimationFrame(frame);
    window.removeEventListener('resize', refresh);
    document.removeEventListener('visibilitychange', visibleAgain);
  };
}

/** Paper border around the player's own harbor. Fit the full scene, including shore and boat. */
export function createHarborPostcard(scene: HTMLCanvasElement, result: PostcardResult): HTMLCanvasElement {
  const card = document.createElement('canvas');
  card.width = 900;
  const inset = 40;
  const photoWidth = card.width - 2 * inset;
  const ratio = scene.width / Math.max(1, scene.height);
  const photoHeight = Math.min(1180, Math.max(400, Math.round(photoWidth / Math.max(0.1, ratio))));
  const photoTop = 135;
  card.height = photoTop + photoHeight + 154;
  const ctx = card.getContext('2d');
  if (!ctx) throw new Error('合影画布暂时不可用');
  const ink = '#363d37';
  const paper = '#faf5e7';
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, card.width, card.height);
  ctx.strokeStyle = '#a9a395';
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 16, card.width - 32, card.height - 32);
  ctx.fillStyle = ink;
  ctx.font = 'bold 58px "Songti SC","SimSun",serif';
  ctx.fillText('港口小镇', inset, 92);
  ctx.textAlign = 'right';
  ctx.font = '25px "Microsoft YaHei",sans-serif';
  ctx.fillText((result.voyages ?? 4) + ' 趟航运纪念', card.width - inset, 89);
  ctx.fillStyle = '#eee9db';
  ctx.fillRect(inset, photoTop, photoWidth, photoHeight);
  if (scene.width && scene.height) {
    const scale = Math.min(photoWidth / scene.width, photoHeight / scene.height);
    const width = scene.width * scale;
    const height = scene.height * scale;
    ctx.drawImage(scene, inset + (photoWidth - width) / 2, photoTop + (photoHeight - height) / 2, width, height);
  }
  ctx.strokeStyle = '#746e60';
  ctx.strokeRect(inset, photoTop, photoWidth, photoHeight);
  const row = photoTop + photoHeight + 50;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#645f52';
  ctx.font = '26px "Microsoft YaHei",sans-serif';
  ctx.fillText('港口现金', inset, row);
  ctx.fillText('剩余货物', 365, row);
  ctx.fillStyle = ink;
  ctx.font = 'bold 39px "Microsoft YaHei",sans-serif';
  ctx.fillText(result.cash + ' 枚', inset, row + 53);
  const cargo = ['苹果 ' + result.apples + ' 篮'];
  if (result.bread) cargo.push('面包 ' + result.bread + ' 篮');
  ctx.fillText(cargo.join('  ·  '), 365, row + 53, card.width - 365 - inset);
  card.setAttribute('role', 'img');
  card.setAttribute('aria-label', '港口小镇航运合影，现金 ' + result.cash + ' 枚，' + cargo.join('、'));
  return card;
}

async function nativeImage(card: HTMLCanvasElement, api: Bridge): Promise<string> {
  const data = card.toDataURL('image/png');
  if (data.length < 340_000 || typeof api.writeTempFile !== 'function') return data;
  const temp = await api.writeTempFile({ data });
  if (temp.errMsg !== 'writeTempFile:ok' || !temp.filePath) throw new Error('无法生成合影文件');
  return temp.filePath;
}

const asPng = (card: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => card.toBlob(blob => blob ? resolve(blob) : reject(new Error('无法生成合影图片')), 'image/png'));

export async function saveHarborPostcard(card: HTMLCanvasElement): Promise<Outcome> {
  try {
    if (isMiniTool || nativeBridge()) {
      const api = nativeBridge();
      const version = await getClientVersion();
      if (version === null || version < 9420 || typeof api?.saveImageToPhotosAlbum !== 'function') {
        return { ok: false, message: '此环境暂不支持存入相册，可以截屏保存合影。' };
      }
      const filePath = await nativeImage(card, api);
      const result = await api.saveImageToPhotosAlbum({ filePath });
      if (result.errMsg !== 'saveImageToPhotosAlbum:ok') throw new Error(result.errMsg);
      return { ok: true, message: '合影已存入相册。' };
    }
    const url = URL.createObjectURL(await asPng(card));
    const link = document.createElement('a');
    link.href = url;
    link.download = '港口小镇-航运合影.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { ok: true, message: '已发起合影下载。' };
  } catch {
    return { ok: false, message: '合影保存未完成，可以重试或截屏保存。' };
  }
}

let sharing = false;
export async function shareHarborPostcard(card: HTMLCanvasElement): Promise<Outcome> {
  if (sharing) return { ok: false, message: '分享面板已打开。' };
  sharing = true;
  try {
    if (isMiniTool || nativeBridge()) {
      const api = nativeBridge();
      const version = await getClientVersion();
      if (version === null || version < 9530 || typeof api?.share !== 'function') {
        return { ok: false, message: '当前环境无法打开分享面板，可以先保存合影。' };
      }
      const reference = await nativeImage(card, api);
      const result = await api.share({ type: 'image', image_resource: reference });
      if (result.errMsg !== 'share:ok') throw new Error(result.errMsg);
      return { ok: true, message: '已调起分享。' };
    }
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && typeof File === 'function') {
      const file = new File([await asPng(card)], '港口小镇-航运合影.png', { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ title: '港口小镇', files: [file] });
        return { ok: true, message: '已调起系统分享。' };
      }
    }
    return { ok: false, message: '浏览器未提供图片分享，请用“保存合影”下载图片。' };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return { ok: false, message: '已取消分享。' };
    return { ok: false, message: '分享未完成，可以在全屏打开后重试，或先保存合影。' };
  } finally {
    sharing = false;
  }
}
