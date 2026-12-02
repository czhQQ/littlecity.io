// The Builder Hub runtime injects its bridge. The ordinary web build keeps its browser APIs.
export const isMiniTool = import.meta.env.VITE_XHS === '1';

type NativeButton = { width?: number; height?: number; bottom?: number };
type NativeWindowInfo = {
  errMsg?: string;
  safeArea?: { top?: number };
  menuButtons?: Partial<Record<'capsule' | 'back' | 'me' | 'share', NativeButton | null>>;
};
type LaunchOptions = { miniToolEnv?: { buildVersion?: unknown; windowInfo?: NativeWindowInfo } };
type Xiaohongshu = {
  launchOptions?: LaunchOptions;
  miniTool?: Record<string, unknown> & {
    getLaunchOptions?: () => Promise<LaunchOptions>;
    getWindowInfo?: () => Promise<NativeWindowInfo>;
  };
};

function getXhs(): Xiaohongshu | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { xhs?: Xiaohongshu }).xhs;
}

export const getMiniTool = (): Record<string, unknown> | undefined => getXhs()?.miniTool;

function readClientVersion(options: LaunchOptions | undefined): number | null {
  const value = options?.miniToolEnv?.buildVersion;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? Math.floor(n / 1000) : null;
}

export async function getClientVersion(): Promise<number | null> {
  const xhs = getXhs();
  const version = readClientVersion(xhs?.launchOptions);
  if (version !== null) return version;
  if (typeof xhs?.miniTool?.getLaunchOptions !== 'function') return null;
  try {
    return readClientVersion(await xhs.miniTool.getLaunchOptions());
  } catch {
    return null;
  }
}

const positiveExtent = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

function buttonBottom(button?: NativeButton | null): number {
  return positiveExtent(button?.width) && positiveExtent(button?.height) ? positiveExtent(button?.bottom) : 0;
}

/** Keep the upper controls below the native controls, in container-relative logical pixels. */
export function installMiniToolInsets(): void {
  const style = document.documentElement.style;
  // Reserve room while the native buttons are being laid out or when their metrics are unavailable.
  let inset = 72;
  const apply = (info?: NativeWindowInfo): void => {
    const buttons = info?.menuButtons;
    const bottom = buttonBottom(buttons?.capsule)
      || Math.max(buttonBottom(buttons?.back), buttonBottom(buttons?.me), buttonBottom(buttons?.share));
    inset = Math.ceil(Math.max(bottom || inset, positiveExtent(info?.safeArea?.top)));
    style.setProperty('--lc-xhs-top', `${inset}px`);
  };
  apply(getXhs()?.launchOptions?.miniToolEnv?.windowInfo);

  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = async (requested: number): Promise<void> => {
    const miniTool = getXhs()?.miniTool;
    if (typeof miniTool?.getWindowInfo !== 'function') return;
    try {
      const version = await getClientVersion();
      if (version === null || version < 9490 || requested !== generation) return;
      const info = await miniTool.getWindowInfo();
      if (requested === generation && info && (!info.errMsg || info.errMsg === 'getWindowInfo:ok')) apply(info);
    } catch {
      // Keep the last usable clearance if the bridge is temporarily unavailable.
    }
  };
  const schedule = (): void => {
    const requested = ++generation;
    clearTimeout(timer);
    timer = setTimeout(() => void refresh(requested), 100);
  };
  window.addEventListener('resize', schedule);
  window.addEventListener('pageshow', schedule);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) schedule();
  });
  schedule();
}
