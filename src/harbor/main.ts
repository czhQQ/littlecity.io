import {
  applyAction,
  freeStock,
  newGame,
  ordersFor,
  replay,
  type Goods,
  type HarborAction,
  type OrderId,
  type ThirdHarvest,
} from './economy';
import { openHarborSave } from './persistence';
import { createHarborScene, type HarborSpot } from './scene';
import { createHarborPostcard, installSafeArea, saveHarborPostcard, shareHarborPostcard } from './platform';
import { goodName, sheetHtml, stripHtml, type Panel, type View } from './view';

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const sceneHost = byId('town-view'),
  spots = byId('spots'),
  sheet = byId('sheet'),
  strip = byId('dock-strip');
const notice = byId('notice'),
  voyageButton = byId<HTMLButtonElement>('voyage'),
  balance = byId('cash');
const cargoName: Record<string, Goods> = { bread: 'bread', apple: 'apple' };
const spotPanel: Record<HarborSpot, NonNullable<Panel>> = {
  board: 'board',
  ship: 'ship',
  bread: 'bread',
  apples: 'apple',
  bridge: 'bridge',
  stall: 'stall',
};

async function start() {
  installSafeArea();
  const session = await openHarborSave();
  let state = session.state ?? newGame();
  const view: View = { panel: null, tab: state.voyage, qty: 1 };
  let card: HTMLCanvasElement | null = null;
  let alertTimer = 0,
    receiveElapsed = 0,
    writeRevision = 0,
    ioWarning = !session.writable;
  let photoBusy = false;
  const scene = createHarborScene(sceneHost, (spot) => open(spotPanel[spot]));
  let focusSpot: HarborSpot | null = null;
  const sites = new Map<HarborSpot, HTMLButtonElement>();
  for (const key of Object.keys(spotPanel) as HarborSpot[]) {
    const element = document.createElement('button');
    element.className = 'spot';
    element.dataset.act = 'open-' + spotPanel[key];
    element.appendChild(document.createElement('span'));
    sites.set(key, element);
    spots.appendChild(element);
  }
  function say(message: string) {
    notice.textContent = message;
    notice.classList.add('show');
    clearTimeout(alertTimer);
    alertTimer = window.setTimeout(() => notice.classList.remove('show'), 2900);
  }
  function open(panel: Panel) {
    if (state.phase === 'finished' && panel && !['result', 'replay', 'photo', 'board'].includes(panel)) panel = 'result';
    if (panel === 'ship' && state.phase === 'trading' && !state.selected && !state.shipped) panel = 'board';
    view.panel = panel;
    view.qty = 1;
    if (panel === 'board') view.tab = Math.min(4, state.voyage + (state.phase === 'between' ? 1 : 0));
    render();
  }
  function persist() {
    const revision = ++writeRevision;
    void session.save(state).then((ok) => {
      if (revision !== writeRevision || ioWarning === !ok) return;
      if (!ok) say('本次进度未存好，请保持小镇打开。');
      ioWarning = !ok;
      renderStrip();
    });
  }
  function update(...actions: HarborAction[]) {
    const next = actions.reduce(applyAction, state);
    if (next === state) return false;
    state = next;
    persist();
    return true;
  }
  function renderStrip() {
    strip.innerHTML = stripHtml(state);
    if (ioWarning) {
      const status = document.createElement('small');
      status.className = 'save-warning';
      status.textContent = '本次进度仅在当前页面保留';
      strip.querySelector('.strip-text')?.appendChild(status);
    }
  }
  function render() {
    const selectedSpot = (Object.keys(spotPanel) as HarborSpot[]).find((key) => spotPanel[key] === view.panel) ?? null;
    if (selectedSpot !== focusSpot) {
      focusSpot = selectedSpot;
      scene.focus(selectedSpot);
    }
    voyageButton.disabled = false;
    voyageButton.textContent = '第 ' + state.voyage + ' / 4 趟';
    balance.textContent = state.cash + ' 枚';
    scene.update({
      bridge: state.bridge,
      stall: state.stall,
      voyage: state.voyage,
      shipPresent: state.phase === 'trading',
      bread: state.stock.bread,
      apples: state.stock.apple,
      thirdApples: state.thirdApples,
      inTransit: state.inTransit,
      reservedApples: state.held.apple + state.reserved.apple,
      reservedBread: state.held.bread + state.reserved.bread,
    });
    const labels: Record<HarborSpot, string> = {
      board: '船期牌',
      ship: state.shipped ? '船款已收' : '商船',
      bread: '面包 ' + state.stock.bread,
      apples: '苹果 ' + state.stock.apple,
      bridge: state.bridge ? '内河短桥' : '＋ 修桥',
      stall: state.stall ? '双摊市集' : '＋ 扩摊',
    };
    for (const [key, element] of sites) {
      element.firstElementChild!.textContent = labels[key];
      element.setAttribute('aria-label', labels[key]);
      element.classList.toggle('selected', spotPanel[key] === view.panel);
      element.classList.toggle('attention', key === 'bread' && state.voyage === 1 && state.cash === 0);
      element.hidden =
        state.phase === 'finished' ||
        (key === 'apples' && state.voyage === 1 && !state.stock.apple) ||
        (key === 'ship' && state.phase !== 'trading') ||
        ((key === 'bridge' || key === 'stall') && state.phase !== 'between' && view.panel !== key);
    }
    sheet.hidden = !view.panel;
    strip.hidden = !!view.panel;
    sheet.dataset.panel = view.panel ?? '';
    sheet.innerHTML = sheetHtml(state, view);
    if (view.panel === 'photo' && card) sheet.querySelector('#postcard-slot')?.appendChild(card);
    renderStrip();
    refreshAnchors();
  }
  function refreshAnchors() {
    const anchors = scene.anchors();
    for (const [key, element] of sites) {
      const a = anchors[key];
      element.style.visibility = a?.visible && !element.hidden ? 'visible' : 'hidden';
      if (a) {
        element.style.left = Math.round(a.x) + 'px';
        element.style.top = Math.round(a.y) + 'px';
      }
    }
  }
  function receive(showMessage: boolean) {
    if (update({ type: 'receive' })) {
      scene.play('harvest');
      if (showMessage) say('第二炉面包已送到，入库 2 篮。');
      receiveElapsed = 0;
      render();
    }
  }
  function fillReserved() {
    const order = ordersFor(state.voyage).find((o) => o.id === state.selected);
    if (!order) return;
    const free = freeStock(state),
      actions: HarborAction[] = [];
    for (const good of ['bread', 'apple'] as const) {
      const delta = Math.min(order[good] - state.reserved[good], free[good]);
      if (delta > 0) actions.push({ type: 'reserve', good, delta });
    }
    if (update(...actions)) say('货篮已挂上本船木牌。');
  }
  function changeCargo(act: string, good: Goods) {
    const n = view.qty;
    if (act === 'sell' && update({ type: 'sell', good, quantity: n })) {
      scene.play('retail');
      say('街坊买走 ' + n + ' 篮' + goodName[good] + '，货款已到账。');
      view.qty = 1;
      view.panel = null;
    } else if (act === 'tag' && update({ type: 'reserve', good, delta: n })) {
      say('已留给本船。');
      view.qty = 1;
    } else if (act === 'hold' && update({ type: 'hold', good, delta: n })) {
      say('已留给第' + (state.voyage + 1) + '趟，余下可分配 ' + freeStock(state)[good] + ' 篮。');
      view.qty = 1;
    } else if (act === 'unhold' && update({ type: 'hold', good, delta: -n })) {
      say('货签已解开。');
      view.qty = 1;
    }
  }
  async function act(action: string) {
    if (action === 'dismiss') {
      open(null);
      return;
    }
    if (action.startsWith('open-')) {
      open(action.slice(5) as Panel);
      return;
    }
    if (action.startsWith('tab-')) {
      view.tab = Number(action.slice(4));
      render();
      return;
    }
    if (action.startsWith('order-')) {
      if (state.phase !== 'trading' || state.shipped) return;
      update({ type: 'select', order: action.slice(6) as OrderId });
      open('ship');
      return;
    }
    if (action.startsWith('restart-') && state.phase === 'finished') {
      state = replay(state, Number(action.slice(8)) as ThirdHarvest);
      card = null;
      receiveElapsed = 0;
      persist();
      open(null);
      return;
    }
    switch (action) {
      case 'qty-up':
        view.qty++;
        break;
      case 'qty-down':
        view.qty = Math.max(1, view.qty - 1);
        break;
      case 'sell':
      case 'hold':
      case 'unhold':
      case 'tag':
        if (view.panel && cargoName[view.panel]) changeCargo(action, cargoName[view.panel]);
        break;
      case 'fill':
        fillReserved();
        break;
      case 'unreserve': {
        const items: HarborAction[] = [];
        for (const good of ['bread', 'apple'] as const)
          if (state.reserved[good]) items.push({ type: 'reserve', good, delta: -state.reserved[good] });
        update(...items);
        say('本船货签已解开。');
        break;
      }
      case 'receive':
        receive(true);
        return;
      case 'ship':
        if (update({ type: 'ship' })) {
          scene.play('ship');
          say('船长收妥货物，船款到账。');
          view.panel = null;
        }
        break;
      case 'build':
        if ((view.panel === 'bridge' || view.panel === 'stall') && update({ type: 'build', upgrade: view.panel })) {
          scene.play(view.panel);
          say(view.panel === 'bridge' ? '内河短桥已通行。' : '广场第二个摊位开张了。');
          view.panel = null;
        }
        break;
      case 'close':
        if (update({ type: 'close' })) {
          scene.play('ship');
          view.panel = state.phase === 'finished' ? 'result' : null;
          card = null;
        }
        break;
      case 'next': {
        const held = state.held;
        if (update({ type: 'next' })) {
          view.panel = null;
          receiveElapsed = 0;
          scene.play('harvest');
          const kept = Object.entries(held)
            .filter(([, count]) => count > 0)
            .map(([good, count]) => count + '篮' + goodName[good as Goods]);
          say('第' + state.voyage + '趟船已靠港。' + (kept.length ? '上趟留下的' + kept.join('、') + '可以装船了。' : ''));
        }
        break;
      }
      case 'photo':
        card = createHarborPostcard(scene.capture(), {
          cash: state.cash,
          apples: state.stock.apple,
          bread: state.stock.bread,
          voyages: 4,
        });
        card.className = 'postcard';
        view.panel = 'photo';
        break;
      case 'save-photo':
      case 'share-photo':
        if (card && !photoBusy) {
          photoBusy = true;
          try {
            const result = await (action === 'save-photo' ? saveHarborPostcard(card) : shareHarborPostcard(card));
            say(result.message);
          } catch {
            say('合影暂未完成，请再试一次。');
          } finally {
            photoBusy = false;
          }
        }
        return;
      case 'replay':
        view.panel = 'replay';
        break;
    }
    render();
  }
  function onClick(event: Event) {
    const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>('button[data-act]');
    if (button && !button.disabled && button.dataset.act) void act(button.dataset.act);
  }
  byId('harbor').addEventListener('click', onClick);
  voyageButton.addEventListener('click', () => open('board'));
  sceneHost.addEventListener(
    'pointerdown',
    () => {
      if (view.panel) open(null);
    },
    { capture: true },
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && view.panel) open(null);
  });
  window.addEventListener('resize', refreshAnchors);
  let lastTick = performance.now();
  window.setInterval(() => {
    const now = performance.now(),
      elapsed = Math.min(300, now - lastTick);
    lastTick = now;
    if (document.hidden) return;
    refreshAnchors();
    if (!view.panel && state.phase === 'trading' && state.inTransit) {
      receiveElapsed += elapsed;
      if (receiveElapsed >= 6200) receive(true);
    }
  }, 150);
  render();
}

void start().catch(() => {
  strip.innerHTML =
    '<div class="strip-text"><strong>小镇暂未就绪</strong><span>重新载入后会尝试恢复经营进度。</span></div><button class="btn primary">重新载入</button>';
  strip.querySelector('button')!.addEventListener('click', () => window.location.reload());
});
