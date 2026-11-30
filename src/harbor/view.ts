import {
  BUILD_COST,
  PRICE,
  freeStock,
  ordersFor,
  retailCapacity,
  supplyFor,
  type Goods,
  type HarborState,
  type Stock,
  type Upgrade,
} from './economy';

export type Panel = 'board' | 'ship' | 'bread' | 'apple' | 'bridge' | 'stall' | 'depart' | 'result' | 'photo' | 'replay' | null;
export interface View {
  panel: Panel;
  tab: number;
  qty: number;
}
export const goodName = { bread: '面包', apple: '苹果' };
const buildingName = { bridge: '内河短桥', stall: '广场第二摊位' };
export const room = (s: HarborState) => retailCapacity(s) - s.retail.bread - s.retail.apple;
const total = (stock: Stock) => stock.bread + stock.apple;
const goodsText = (stock: Stock) =>
  (['bread', 'apple'] as const)
    .filter((g) => stock[g] > 0)
    .map((g) => stock[g] + '篮' + goodName[g])
    .join(' ＋ ') || '无';
const applesText = (n: number) => (n === 0 ? '果园休果 · 0篮' : '苹果收成 · ' + n + '篮');
const button = (id: string, label: string, style = '', disabled = false) =>
  '<button class="btn ' + style + '" data-act="' + id + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';
const actions = (...buttons: string[]) => '<div class="actions">' + buttons.join('') + '</div>';
const detail = (message: string) => '<p class="detail">' + message + '</p>';
const forecast = (message: string) => '<div class="forecast">' + message + '</div>';
const line = (key: string, value: string) => '<div class="line"><span>' + key + '</span><strong>' + value + '</strong></div>';
const heading = (label: string) =>
  '<header><h2 id="sheet-title">' +
  label +
  '</h2><button class="close-btn" aria-label="收起面板" data-act="dismiss">×</button></header>';
const wrap = (label: string, html: string) => heading(label) + html;
export function nextDetail(s: HarborState): string {
  const next = s.voyage + 1;
  return next <= 4 ? '第' + next + '趟 · ' + applesText(supplyFor(s, next).apple) : '本趟是最后一艘船';
}
function tabRow(s: HarborState, tab: number) {
  let html = '';
  for (let v = Math.min(s.voyage + (s.phase === 'between' ? 1 : 0), 4); v <= Math.min(4, s.voyage + 2); v++) {
    html += button('tab-' + v, '第' + v + '趟', v === tab ? 'active' : '');
  }
  return '<div class="tabs">' + html + '</div>';
}
function board(s: HarborState, tab: number) {
  const current = tab === s.voyage && s.phase === 'trading';
  const supply = supplyFor(s, tab);
  const orders = ordersFor(tab)
    .map((o) => {
      const selected = current && s.selected === o.id;
      const name =
        '<span><b>' + o.label + '</b><small>' + goodsText(o) + '</small></span><span class="price">' + o.pay + ' 枚</span>';
      return current && !s.shipped
        ? '<button class="order ' + (selected ? 'active' : '') + '" data-act="order-' + o.id + '">' + name + '</button>'
        : '<div class="order">' + name + '</div>';
    })
    .join('');
  const footer = current ? actions(button('open-ship', s.shipped ? '查看本船收据' : '去码头配货', 'primary')) : '';
  return wrap(
    '船期牌',
    tabRow(s, tab) + forecast(applesText(supply.apple) + '　·　面包 ' + supply.bread + ' 篮') + orders + footer,
  );
}
function ship(s: HarborState) {
  if (s.phase !== 'trading') return between(s);
  if (s.shipped) {
    const paid = ordersFor(s.voyage).find((o) => o.id === s.shipped)!;
    return wrap(
      '本船已收货',
      line(paid.label, '+' + paid.pay + ' 枚') +
        detail(room(s) && total(freeStock(s)) ? '离港前街坊还可买 ' + room(s) + ' 篮。' : '本趟货款已到账。') +
        actions(button('open-bread', '看面包'), button('open-apple', '看苹果'), button('open-depart', '准备离港', 'primary')),
    );
  }
  const order = ordersFor(s.voyage).find((o) => o.id === s.selected);
  if (!order) return board(s, s.voyage);
  const free = freeStock(s);
  const canFill = (['bread', 'apple'] as const).some((g) => s.reserved[g] < order[g] && free[g] > 0);
  const ready = s.reserved.bread === order.bread && s.reserved.apple === order.apple;
  const rows = (['bread', 'apple'] as const)
    .filter((g) => order[g])
    .map((g) => line(goodName[g] + '已留', s.reserved[g] + ' / ' + order[g] + ' 篮'))
    .join('');
  const transit = s.inTransit ? detail('送粉人正在过桥，下一炉 ' + s.inTransit + ' 篮面包能赶上。') : '';
  const available = (['bread', 'apple'] as const).map((g) => goodName[g] + ' ' + free[g]).join(' · ');
  return wrap(
    order.label,
    forecast('整单船款 ' + order.pay + ' 枚　·　可分配 ' + available) +
      rows +
      transit +
      actions(
        ready ? button('ship', '装船收款 · ' + order.pay + ' 枚', 'primary') : button('fill', '留给本船', 'primary', !canFill),
        s.inTransit ? button('receive', '收下一炉') : '',
        button('open-board', '换看船单'),
      ) +
      (total(s.reserved) ? actions(button('unreserve', '解开本船货签', 'text')) : ''),
  );
}
function cargo(s: HarborState, good: Goods, qty: number) {
  const name = goodName[good],
    free = freeStock(s)[good],
    inMarket = s.phase === 'trading';
  const max = Math.max(1, free, s.held[good]);
  const order = ordersFor(s.voyage).find((o) => o.id === s.selected);
  const canReserve = inMarket && order && order[good] - s.reserved[good] >= qty && qty <= free;
  let hint = nextDetail(s);
  if (s.voyage === 2 && !s.thirdApples)
    hint =
      good === 'apple'
        ? '第3趟休果。口粮单要1篮苹果，鲜果单要3篮。'
        : '第3趟口粮单要3篮面包、1篮苹果。' + (s.bridge ? '桥可送到4篮面包。' : '下一炉有2篮面包。');
  return wrap(
    name + '货篮',
    forecast(hint) +
      line('在库 ' + s.stock[good] + ' 篮', '可分配 ' + free + ' 篮') +
      detail('本船已留 ' + s.reserved[good] + ' 篮　·　下趟已留 ' + s.held[good] + ' 篮') +
      '<div class="numbers">' +
      button('qty-down', '−', '', qty <= 1) +
      '<strong>' +
      qty +
      ' 篮</strong>' +
      button('qty-up', '＋', '', qty >= max) +
      '</div>' +
      actions(
        inMarket ? button('sell', '上摊出售 · ' + qty * PRICE[good] + '枚', 'primary', qty > free || qty > room(s)) : '',
        s.voyage < 4 ? button('hold', '留给第' + (s.voyage + 1) + '趟', 'gold', qty > free) : '',
        canReserve ? button('tag', '留给本船') : '',
      ) +
      (s.held[good] ? actions(button('unhold', '解开下趟货签', 'text', qty > s.held[good])) : '') +
      (inMarket
        ? detail('街坊本趟还可买 ' + room(s) + ' 篮' + (s.inTransit && good === 'bread' ? '　·　另有2篮面包在途' : ''))
        : ''),
  );
}
function construction(s: HarborState, up: Upgrade) {
  const bridge = up === 'bridge',
    cost = BUILD_COST[up];
  const next = Math.min(4, s.voyage + 1);
  return wrap(
    buildingName[up],
    forecast(nextDetail(s)) +
      line(bridge ? '每趟可送达的面包' : '每趟街坊可买走', bridge ? '2 篮 → 4 篮' : '2 篮 → 4 篮') +
      detail(bridge ? '送粉人从磨坊过桥到面包铺，第二炉能在离港前送到。' : '广场增加一处摊位，两拨街坊各能多买一篮。') +
      (s[up]
        ? line('建设状态', '已建成')
        : s.phase === 'between'
          ? actions(
              button('build', (bridge ? '修桥' : '扩摊') + ' · ' + cost + '枚', 'gold', s.cash < cost),
              button('open-board', '看第' + next + '趟船单'),
            )
          : detail('船离港后可以动工，造价 ' + cost + ' 枚。')),
  );
}
function between(s: HarborState) {
  if (s.phase === 'finished') return result(s);
  const last = s.history[s.history.length - 1];
  return wrap(
    '第' + s.voyage + '趟已离港',
    (last ? line('船款 ' + last.shipIncome + ' 枚', '零售 ' + last.retailIncome + ' 枚') : '') +
      forecast(nextDetail(s)) +
      actions(
        button('open-board', '看船期'),
        !s.bridge ? button('open-bridge', '看桥址') : '',
        !s.stall ? button('open-stall', '看摊位') : '',
      ) +
      actions(button('next', '迎接第' + (s.voyage + 1) + '趟船', 'primary')),
  );
}
function depart(s: HarborState) {
  if (s.phase !== 'trading') return between(s);
  const retail = s.retail.bread * PRICE.bread + s.retail.apple * PRICE.apple;
  const current = ordersFor(s.voyage).find((o) => o.id === s.shipped);
  return wrap(
    '第' + s.voyage + '趟离港',
    line('本船货款', (current?.pay ?? 0) + ' 枚') +
      line('本趟零售', retail + ' 枚') +
      detail(!current ? '本船尚未成交。现在离港，货留下，船单随船离开。' : '剩余货物留在镇上。') +
      (s.inTransit ? detail('还有 ' + s.inTransit + ' 篮在途，立即离港会错过这炉。') : '') +
      actions(button('dismiss', '继续经营'), button('close', s.voyage === 4 ? '离港 · 四趟结算' : '让船离港', 'primary')),
  );
}
function result(s: HarborState) {
  return wrap(
    '四趟航运完成',
    line('手头现金', s.cash + ' 枚') +
      line('剩余货物', goodsText(s.stock)) +
      detail(
        (s.bridge ? '内河短桥' : '原有河道') +
          '　·　' +
          (s.stall ? '两处摊位' : '一处摊位') +
          '　·　同收成最佳 ' +
          (s.best[s.thirdApples] ?? s.cash) +
          ' 枚',
      ) +
      actions(button('photo', '小镇合影', 'gold'), button('replay', '再开一局', 'primary')),
  );
}
export function sheetHtml(s: HarborState, v: View): string {
  switch (v.panel) {
    case 'board':
      return board(s, v.tab);
    case 'ship':
      return ship(s);
    case 'bread':
    case 'apple':
      return cargo(s, v.panel, v.qty);
    case 'bridge':
    case 'stall':
      return construction(s, v.panel);
    case 'depart':
      return depart(s);
    case 'result':
      return result(s);
    case 'photo':
      return wrap(
        '小镇合影',
        '<div id="postcard-slot"></div>' + actions(button('save-photo', '保存合影'), button('share-photo', '分享合影', 'gold')),
      );
    case 'replay':
      return wrap(
        '下一座港湾',
        detail('选择第三趟的果收，比较同一收成下的经营成绩。第二、四趟各收6篮。') +
          actions(button('restart-0', '休果 · 0篮'), button('restart-2', '晚熟 · 2篮'), button('restart-6', '丰收 · 6篮')),
      );
    default:
      return '';
  }
}
export function stripHtml(s: HarborState): string {
  let title: string, message: string, primary: string, target: string;
  if (s.phase === 'finished') {
    title = '四趟航运完成';
    message = '小镇里留下了你的生意';
    primary = '看结算';
    target = 'open-result';
  } else if (s.phase === 'between') {
    title = '第' + s.voyage + '趟已离港';
    message = nextDetail(s);
    primary = '安排下趟';
    target = 'open-depart';
  } else if (s.voyage === 1 && !s.shipped && total(s.retail) === 0 && s.stock.bread === 3) {
    title = '街坊想买面包';
    message = '面包铺有3篮，摆1篮可收4枚';
    primary = '点面包篮';
    target = 'open-bread';
  } else if (!s.shipped) {
    title = '商船已靠港';
    message = s.voyage === 1 ? '船长收2篮面包，整单12枚' : nextDetail(s);
    primary = '去码头';
    target = 'open-ship';
  } else if (room(s) > 0 && total(freeStock(s)) > 0 && s.voyage > 1) {
    title = '船款已到账';
    message = '街坊还可买 ' + room(s) + ' 篮货物';
    primary = '去摆摊';
    target = freeStock(s).bread ? 'open-bread' : 'open-apple';
  } else {
    title = '船款已到账';
    message = '库存留在小镇，准备下一程';
    primary = '准备离港';
    target = 'open-depart';
  }
  return (
    '<div class="strip-text"><strong>' +
    title +
    '</strong><span>' +
    message +
    '</span></div>' +
    button(target, primary, 'primary') +
    (s.phase === 'trading' && target !== 'open-depart' && (s.voyage !== 1 || s.shipped || s.cash > 0)
      ? button('open-depart', '离港', 'text')
      : '')
  );
}
