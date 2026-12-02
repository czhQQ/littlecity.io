type Notice = (text: string) => void;
interface NativeResult {
  success?(): void;
  fail?(): void;
}
interface ShareHost {
  showShareboard?(options: NativeResult & {templateId: string; sceneParam?: string}): void;
}
interface DesktopHost {
  hasHomeScreenWidgetAndPinned?(options: {success(state: {hasWidget: boolean; isAdded: boolean; isPinned?: boolean}): void; fail(): void}): void;
  createHomeScreenWidget?(options: NativeResult): void;
}
const templateId: string = import.meta.env.VITE_TAPTAP_SHARE_TEMPLATE || '';

export function hasShareboard(host: ShareHost) {
  return Boolean(templateId && host.showShareboard);
}

export async function shareTown(
  host: ShareHost, code: string, copy: (data: string) => Promise<boolean>,
  confirm: () => Promise<boolean>, notice: Notice,
) {
  // Keep larger saves out of launch parameters. The clipboard holds the full town.
  const fitsCard = code.length <= 1200;
  async function copyForFriend() {
    const copied = await copy(code);
    notice(copied ? '小镇代码已复制，可发送给朋友。' : '复制失败，请检查剪贴板权限。');
    return copied;
  }
  if (!hasShareboard(host)) {
    await copyForFriend();
    return;
  }
  if (!fitsCard && (!await confirm() || !await copyForFriend())) return;
  const opened = await new Promise<boolean>(resolve => {
    host.showShareboard!({templateId, ...(fitsCard ? {sceneParam: code} : {}),
      success: () => resolve(true), fail: () => resolve(false)});
  }).catch(() => false);
  if (!opened) {
    // A provider error should never lose a user's town or claim a share succeeded.
    const copied = !fitsCard || await copy(code);
    notice(copied ? '分享面板暂未打开，小镇代码已复制，可发送给朋友。' : '分享面板和剪贴板暂不可用，请稍后重试。');
  }
}

export async function addToDesktop(host: DesktopHost, notice: Notice) {
  if (!host.createHomeScreenWidget) return;
  if (host.hasHomeScreenWidgetAndPinned) {
    const alreadyPinned = await new Promise<boolean>(resolve => {
      host.hasHomeScreenWidgetAndPinned!({
        success: state => resolve(Boolean(state.hasWidget && state.isAdded && state.isPinned === true)),
        fail: () => resolve(false),
      });
    }).catch(() => false);
    if (alreadyPinned) {
      notice('这座小镇已经在桌面小游戏列表首位。');
      return;
    }
  }
  // iOS does not return isPinned. Its native flow lets the player finish in Safari.
  host.createHomeScreenWidget({
    success: () => notice('请按系统提示完成桌面添加。'),
    fail: () => notice('暂时无法添加到桌面，可从 TapTap 再次进入。'),
  });
}
