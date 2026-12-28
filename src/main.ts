import './style.css';
import { MapView } from './render/mapView.ts';
import { buildingById } from './sim/buildings.ts';
import { BUILDINGS } from './sim/config.ts';
import { cancelSite, createColony, placeBuilding, setPrice, setWage, step } from './sim/simulation.ts';
import { BUILDING_TYPES } from './sim/types.ts';
import { BUILD_KEYS, Hud, SPEED_KEYS, SPEEDS, type HudView } from './ui/hud.ts';
import { mineralsShort, refund } from './ui/placement.ts';
import { Intro } from './ui/intro.ts';

/** Simulated minutes per real second at 1x speed. */
const MINUTES_PER_SECOND = 10;
/** Long frames (e.g. a hidden tab) are truncated rather than caught up. */
const MAX_FRAME_SECONDS = 0.25;
const HUD_INTERVAL = 0.2;
const NOTICE_MS = 6000;

async function start(): Promise<void> {
  const param = new URLSearchParams(location.search).get('seed');
  const seed = param !== null && Number.isFinite(Number(param)) ? Number(param) : Date.now();
  const state = createColony(seed);
  const view: HudView = { speed: 0, tool: null, selection: null, traffic: false, notice: '' };

  let noticeTimer = 0;
  /** Say something briefly over the map. */
  const notify = (text: string) => {
    view.notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { view.notice = ''; hud.refresh(view); }, NOTICE_MS);
  };

  const selectTool = (tool: HudView['tool']) => {
    view.tool = tool;
    map.placing = tool;
    if (tool) view.notice = '';
    hud.refresh(view);
  };

  const select = (selection: HudView['selection']) => {
    view.selection = selection;
    map.selection = selection;
    hud.refresh(view);
  };

  const map = await MapView.create(document.querySelector<HTMLElement>('#map')!, state, {
    onPlace(x, y) {
      const type = view.tool!;
      const short = mineralsShort(state, type);
      const result = placeBuilding(state, type, x, y);
      if (result.ok) {
        selectTool(null);
        notify(`${BUILDINGS[type].label} site placed. ${short ? `It will wait for ${short} more minerals.` : 'It needs builders next.'}`);
      } else notify(`Not placed. ${result.reason}.`);
      hud.refresh(view);
    },
    onSelect: select,
  });
  const hud = new Hud(state, {
    onSpeed(speed) { view.speed = speed; hud.refresh(view); },
    onTool(tool, byKeyboard) {
      selectTool(tool);
      if (tool && byKeyboard) map.focus();
    },
    onSelect: select,
    onWage(occupation, wage) {
      setWage(state, occupation, wage);
      notify('Wage changed. Colonists weigh it when they finish what they are doing.');
      hud.refresh(view);
    },
    onPrice(good, price) {
      setPrice(state, good, price);
      notify('Price changed. It applies from the next purchase.');
      hud.refresh(view);
    },
    onTraffic(show) { view.traffic = show; map.showTraffic = show; hud.refresh(view); },
    onHighlight(id) { map.highlight = id; },
    onHelp() { resume = view.speed || resume; view.speed = 0; hud.refresh(view); intro.show(); },
    onCancelSite(id) {
      const site = buildingById(state, id);
      const returned = site ? Math.floor(refund(site)) : 0;
      if (cancelSite(state, id).ok) notify(`Site cancelled. ${returned ? `${returned} minerals returned.` : 'No minerals had been used.'}`);
      hud.refresh(view);
    },
  });
  /** Speed to return to when the introduction or help closes. */
  let resume = 1;
  const intro = new Intro((run) => { if (run) view.speed = resume; hud.refresh(view); });
  intro.show();

  // A button clicked with the mouse should not keep the focus and capture the next Space.
  addEventListener('click', (e) => {
    if (e.detail > 0 && e.target instanceof Element) e.target.closest<HTMLElement>('button, summary')?.blur();
  });
  let running = 1;
  addEventListener('keydown', (e) => {
    if (intro.open || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Escape') {
      if (view.tool) selectTool(null);
      else hud.closeReports();
      return;
    }
    const at = e.target instanceof Element ? e.target : document.body;
    if (at.matches('input') || e.repeat) return;
    if (e.key === ' ') {
      if (at.matches('button, summary')) return;
      e.preventDefault();
      if (view.speed) running = view.speed;
      view.speed = view.speed ? 0 : running;
      hud.refresh(view);
      return;
    }
    const speed = SPEED_KEYS.indexOf(e.key);
    if (speed > 0) {
      view.speed = SPEEDS[speed]!;
      hud.refresh(view);
    }
    const type = BUILDING_TYPES.find((t) => BUILD_KEYS[t] === e.key.toUpperCase());
    if (type) {
      selectTool(view.tool === type ? null : type);
      if (view.tool) map.focus();
    }
  });
  // There are no saves yet, so leaving loses the colony.
  addEventListener('beforeunload', (e) => { if (state.minute > 0) e.preventDefault(); });
  hud.refresh(view);

  let last = performance.now();
  let owed = 0;
  let sinceHud = 0;
  const frame = (now: number) => {
    const seconds = Math.min(MAX_FRAME_SECONDS, (now - last) / 1000);
    last = now;
    owed += seconds * MINUTES_PER_SECOND * view.speed;
    for (; owed >= 1; owed--) step(state);
    sinceHud += seconds;
    if (sinceHud >= HUD_INTERVAL) {
      sinceHud = 0;
      hud.refresh(view);
    }
    map.render(seconds);
    hud.point(view, map);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

start().catch((error: unknown) => {
  console.error(error);
  document.querySelector('#map')!.textContent = `The game could not start: ${String(error)}`;
});
