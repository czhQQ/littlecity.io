import qrcode from 'qrcode-generator';

type Modal = (options: Record<string, unknown>) => Promise<{confirm?: boolean; cancel?: boolean}>;

interface PictureHost {
  createCanvas(): HTMLCanvasElement & {toTempFilePathSync(options: {fileType: 'png'}): string};
  previewImage(options: {current: string; urls: string[]; success(): void; fail(): void}): void;
}

/** Give the player their original save even if the host refuses a clipboard write. */
export async function showTownCode(host: PictureHost, code: string, modal: Modal) {
  // A single byte-mode QR at correction level M holds up to 2,331 ASCII bytes.
  if (code.length <= 2331 && typeof host.previewImage === 'function') {
    const choice = await modal({title:'分享小镇代码', content:'未能自动复制。可以把二维码截图发给朋友，也可以长按文字手动复制。',
      confirmText:'看二维码', cancelText:'看文字'});
    if (choice.confirm) {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(code, 'Byte');
        qr.make();
        const modules = qr.getModuleCount();
        const scale = Math.max(4, Math.floor(768 / (modules + 8)));
        const canvas = host.createCanvas();
        canvas.width = canvas.height = (modules + 8) * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('2D canvas unavailable');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#000';
        for (let y = 0; y < modules; y++) for (let x = 0; x < modules; x++) {
          if (qr.isDark(y, x)) ctx.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale);
        }
        const file = canvas.toTempFilePathSync({fileType:'png'});
        const shown = await new Promise<boolean>(resolve => {
          host.previewImage({current:file, urls:[file], success:()=>resolve(true), fail:()=>resolve(false)});
        });
        if (shown) return;
      } catch { /* Native canvas export can be unavailable. Keep the complete text accessible. */ }
    } else if (!choice.cancel) return;
  }
  // Use the native text selection menu. Editing this copy never changes the saved town.
  await modal({title:'长按全选并复制', editable:true, content:code, showCancel:false, confirmText:'关闭'});
}
