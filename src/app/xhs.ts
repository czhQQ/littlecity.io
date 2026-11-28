// The Builder Hub runtime injects its bridge. The ordinary web build keeps its browser APIs.
export const isMiniTool = import.meta.env.VITE_XHS === '1';

type LaunchOptions = { miniToolEnv?: { buildVersion?: unknown } };
type Xiaohongshu = {
  launchOptions?: LaunchOptions;
  miniTool?: Record<string, unknown> & { getLaunchOptions?: () => Promise<LaunchOptions> };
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
