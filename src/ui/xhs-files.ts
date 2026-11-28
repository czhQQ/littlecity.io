import { getClientVersion, getMiniTool } from '@/app/xhs';
import type { World } from '@/core/world';
import { say, t } from '@/i18n';
import { decodeTown } from '@/world/save';
import { el } from './dom';
import { LINK_PREFIX } from './files';

const existingDialog = (): HTMLDialogElement | null => document.querySelector('dialog.lc-town-code[open]');
const textButton = (label: string): HTMLButtonElement =>
  el('button', { class: 'lc-text-btn', text: label, attrs: { type: 'button' } });

function townCodeDialog(title: string, hint: string, submit: string, code?: string): {
  dialog: HTMLDialogElement;
  input: HTMLTextAreaElement;
  error: HTMLElement;
  buttons: HTMLElement;
  action: HTMLButtonElement;
} {
  existingDialog()?.close();
  const input = el('textarea', {
    attrs: { rows: '5', 'aria-label': t('Town code'), spellcheck: 'false', autocapitalize: 'off', 'data-ui': 'town-code-field' },
  });
  if (code !== undefined) {
    input.readOnly = true;
    input.value = code;
  }
  const error = el('p', { class: 'lc-town-code-error', attrs: { role: 'status', hidden: '' } });
  const action = textButton(submit);
  const close = textButton(t('Close'));
  const buttons = el('div', { class: 'lc-town-code-buttons' }, [action, close]);
  const dialog = el('dialog', {
    class: 'lc-pop lc-town-code',
    attrs: { 'aria-label': title, 'data-ui': 'town-code' },
  }, [el('h2', { text: title }), el('p', { text: hint }), input, error, buttons]);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('keydown', (event) => event.stopPropagation());
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, input, error, buttons, action };
}

/** Preserve the original town data as text, which may also be opened by the browser edition. */
export function showTownCode(code: string, sharePicture?: () => Promise<boolean>): void {
  const { input, error, buttons, action } = townCodeDialog(
    t('Export town code'),
    t('Keep this code to open the same town later. Anyone with the code can open a copy.'),
    t('Select all'),
    code,
  );
  action.addEventListener('click', () => {
    input.focus();
    input.select();
  });
  if (sharePicture && typeof getMiniTool()?.share === 'function') {
    const share = textButton(t('Share postcard'));
    share.addEventListener('click', async () => {
      share.disabled = true;
      error.hidden = true;
      try {
        if (await sharePicture()) return;
      } catch {
        // A native sharing or rendering failure leaves the text export available.
      } finally {
        share.disabled = false;
      }
      error.textContent = t('The postcard could not be shared here.');
      error.hidden = false;
    });
    buttons.insertBefore(share, buttons.lastElementChild);
  }
  action.focus();
}

export function showTownCodeImport(open: (world: World) => void): void {
  const { dialog, input, error, action } = townCodeDialog(
    t('Import town code'), t('Paste a town code or a Little City share link.'), t('Open town'),
  );
  action.addEventListener('click', () => {
    const raw = input.value.replace(/\s+/g, '');
    const prefix = raw.indexOf(LINK_PREFIX);
    const result = decodeTown(prefix === -1 ? raw : raw.slice(prefix + LINK_PREFIX.length));
    if (result.ok) {
      dialog.close();
      open(result.world);
    } else {
      error.textContent = say(result.reason);
      error.hidden = false;
    }
  });
  input.focus();
}

type MediaBridge = {
  saveImageToPhotosAlbum?: (options: { filePath: string }) => Promise<{ errMsg: string }>;
  writeTempFile?: (options: { data: string }) => Promise<{ errMsg: string; filePath: string }>;
  share?: (options: { type: 'image'; image_resource: string }) => Promise<{ errMsg: string }>;
};

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Image data is unavailable.'));
    });
    reader.addEventListener('error', () => reject(reader.error));
    reader.readAsDataURL(blob);
  });
}

/** Large images go via a native temporary file when the bridge provides one. */
async function imageReference(blob: Blob, bridge: MediaBridge): Promise<string> {
  const data = await readDataUrl(blob);
  if (blob.size <= 256 * 1024 || typeof bridge.writeTempFile !== 'function') return data;
  const result = await bridge.writeTempFile({ data });
  if (result.errMsg !== 'writeTempFile:ok' || !result.filePath) throw new Error('The image was not written.');
  return result.filePath;
}

export async function savePostcardToAlbum(blob: Blob): Promise<boolean> {
  const bridge = getMiniTool() as MediaBridge | undefined;
  const version = await getClientVersion();
  if (version === null || version < 9420 || typeof bridge?.saveImageToPhotosAlbum !== 'function') return false;
  try {
    const filePath = await imageReference(blob, bridge);
    return (await bridge.saveImageToPhotosAlbum({ filePath })).errMsg === 'saveImageToPhotosAlbum:ok';
  } catch {
    return false;
  }
}

export async function sharePostcard(blob: Blob): Promise<boolean> {
  const bridge = getMiniTool() as MediaBridge | undefined;
  const version = await getClientVersion();
  if (version === null || version < 9530 || typeof bridge?.share !== 'function') return false;
  try {
    const image_resource = await imageReference(blob, bridge);
    return (await bridge.share({ type: 'image', image_resource })).errMsg === 'share:ok';
  } catch {
    return false;
  }
}
