export const isTapTap = import.meta.env.VITE_TAPTAP === '1';
export const savePrefix = isTapTap ? 'littlecity.tap.' : 'littlecity.wx.';
