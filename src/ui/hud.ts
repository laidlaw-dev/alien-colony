import { buildingById, committed, freeBeds, jobAt, jobs, storageLimit, totalFreeBeds } from '../sim/buildings.ts';
import {
  BUILDINGS, IMMIGRATION, MINUTES_PER_DAY, MINUTES_PER_HOUR, PRICE_LIMITS, ROADS, WAGE_LIMITS,
} from '../sim/config.ts';
import { averageHappiness, immigrationBlockers } from '../sim/immigration.ts';
import { roadBlocker } from '../sim/roads.ts';
import {
  BUILDING_TYPES, GOODS, OCCUPATIONS, RESOURCES,
  type BuildingType, type Colonist, type ColonyState, type Good, type Ledger, type Occupation, type Plan,
} from '../sim/types.ts';
import type { Selection } from '../render/mapView.ts';
import { el } from './dom.ts';

export const SPEEDS = [0, 1, 3, 10] as const;

export interface HudHandlers {
  onSpeed(speed: number): void;
  onTool(type: BuildingType | null): void;
  onWage(occupation: Occupation, wage: number): void;
  onPrice(good: Good, price: number): void;
  onCancelSite(id: number): void;
  onTraffic(show: boolean): void;
}

export interface HudView {
  speed: number;
  tool: BuildingType | null;
  selection: Selection;
  traffic: boolean;
  message: string;
}

const LABEL: Record<Occupation, string> = {
  technician: 'Technician', farmer: 'Farmer', miner: 'Miner', builder: 'Builder',
};

const GOOD_LABEL: Record<Good, string> = { meal: 'Meal', entertainment: 'Entertainment' };

const income = (l: Ledger) => l.sales.meal + l.sales.entertainment;

function clock(minute: number): string {
  const inDay = minute % MINUTES_PER_DAY;
  const hh = String(Math.floor(inDay / MINUTES_PER_HOUR)).padStart(2, '0');
  const mm = String(inDay % MINUTES_PER_HOUR).padStart(2, '0');
  return `Day ${Math.floor(minute / MINUTES_PER_DAY) + 1}, ${hh}:${mm}`;
}

const row = (cell: 'td' | 'th', ...cells: string[]) =>
  el('tr', {}, ...cells.map((textContent) => el(cell, { textContent })));

/** The DOM interface. Controls are built once; only readouts are refreshed. */
export class Hud {
  private readonly stats = el('div', { className: 'stats' });
  private readonly speedButtons: HTMLButtonElement[];
  private readonly tools = new Map<BuildingType, HTMLButtonElement>();
  private readonly wageRows = new Map<Occupation, { value: HTMLElement; staff: HTMLElement }>();
  private readonly priceValues = new Map<Good, HTMLElement>();
  private readonly ledger = el('table', { id: 'ledger' });
  private readonly outlook = el('p', { id: 'outlook' });
  private readonly message = el('p', { id: 'message', role: 'status' });
  private readonly inspector = el('div', { id: 'inspector' });
  private readonly cancel: HTMLButtonElement;
  private readonly roads = el('p', { id: 'roads' });
  private readonly traffic: HTMLButtonElement;
  private readonly migration = el('p', { id: 'migration' });
  private readonly flows = el('table');
  private readonly logList = el('ul', { id: 'log' });
  private readonly state: ColonyState;

  constructor(topbar: HTMLElement, panel: HTMLElement, state: ColonyState, handlers: HudHandlers) {
    this.state = state;
    this.speedButtons = SPEEDS.map((n) =>
      el('button', { textContent: n ? `${n}×` : 'Pause', onclick: () => handlers.onSpeed(n) }));
    topbar.append(this.stats, el('div', { className: 'speeds' }, ...this.speedButtons));

    for (const type of BUILDING_TYPES) {
      const spec = BUILDINGS[type];
      const button = el('button', {
        onclick: () => handlers.onTool(button.getAttribute('aria-pressed') === 'true' ? null : type),
      }, spec.label, el('small', { textContent: `${spec.minerals} minerals, ${spec.labour}h labour` }));
      this.tools.set(type, button);
    }

    const wages = OCCUPATIONS.map((o) => {
      const value = el('span');
      const staff = el('small', { className: 'muted' });
      const slider = el('input', {
        type: 'range', min: String(WAGE_LIMITS.min), max: String(WAGE_LIMITS.max), step: '0.5',
        value: String(state.wages[o]), ariaLabel: `${LABEL[o]} wage`,
        oninput: () => handlers.onWage(o, Number(slider.value)),
      });
      this.wageRows.set(o, { value, staff });
      return el('div', { className: 'wage' }, LABEL[o], slider, value, staff);
    });

    const prices = GOODS.map((good) => {
      const value = el('span');
      const slider = el('input', {
        type: 'range', min: String(PRICE_LIMITS.min), max: String(PRICE_LIMITS.max), step: '1',
        value: String(state.prices[good]), ariaLabel: `${GOOD_LABEL[good]} price`,
        oninput: () => handlers.onPrice(good, Number(slider.value)),
      });
      this.priceValues.set(good, value);
      return el('div', { className: 'wage' }, GOOD_LABEL[good], slider, value);
    });

    this.cancel = el('button', {
      textContent: 'Cancel construction',
      onclick: () => handlers.onCancelSite(Number(this.cancel.value)),
    });

    this.traffic = el('button', {
      textContent: 'Show traffic',
      onclick: () => handlers.onTraffic(this.traffic.getAttribute('aria-pressed') !== 'true'),
    });

    panel.append(
      el('h2', { textContent: 'Designate building' }),
      el('div', { className: 'build' }, ...this.tools.values()), this.message,
      el('h2', { textContent: 'Wages offered' }), ...wages,
      el('h2', { textContent: 'Prices charged' }), ...prices,
      el('h2', { textContent: 'Treasury' }), this.ledger, this.outlook,
      el('h2', { textContent: 'Selected' }), this.inspector, this.cancel,
      el('h2', { textContent: 'Roads' }), this.roads, this.traffic,
      el('h2', { textContent: 'Immigration' }), this.migration,
      el('h2', { textContent: 'Resource flow' }), this.flows,
      el('h2', { textContent: 'Events' }), this.logList,
    );
  }

  refresh(view: HudView): void {
    const s = this.state;
    const n = s.colonists.length;
    const stat = (label: string, value: string, low = false, note = '') =>
      el('span', { className: low ? 'stat low' : 'stat' }, `${label} `, el('b', { textContent: value }),
        el('small', { textContent: note }));
    this.stats.replaceChildren(
      el('b', { id: 'clock', textContent: clock(s.minute) }),
      stat('Treasury', s.treasury.toFixed(0), s.treasury < 300),
      stat('Oxygen', s.stock.oxygen.toFixed(0), s.stock.oxygen < n * 12, ` / ${storageLimit(s, 'oxygen')}`),
      stat('Food', s.stock.food.toFixed(0), s.stock.food < n, ` / ${storageLimit(s, 'food')}`),
      stat('Minerals', s.stock.minerals.toFixed(0), false, ` / ${storageLimit(s, 'minerals')}`),
      stat('Colonists', String(n), false, ` (${totalFreeBeds(s)} free beds)`),
      stat('Happiness', averageHappiness(s).toFixed(0), averageHappiness(s) < IMMIGRATION.minHappiness),
    );
    SPEEDS.forEach((speed, i) => this.speedButtons[i]!.setAttribute('aria-pressed', String(speed === view.speed)));
    for (const [type, button] of this.tools) button.setAttribute('aria-pressed', String(type === view.tool));
    this.message.textContent = view.message;

    for (const [o, row] of this.wageRows) {
      let filled = 0;
      let slots = 0;
      for (const job of jobs(s)) {
        if (job.occupation !== o) continue;
        slots += job.slots;
        filled += committed(s, job.placeId, 'work');
      }
      row.value.textContent = `${s.wages[o].toFixed(1)} cr/h`;
      row.staff.textContent = slots ? `${filled}/${slots} jobs` : 'no jobs';
    }

    for (const [good, value] of this.priceValues) value.textContent = `${s.prices[good]} cr`;
    this.refreshLedger();

    this.inspector.replaceChildren(...this.describe(view.selection).map((textContent) => el('p', { textContent })));
    const site = view.selection?.kind === 'building' ? buildingById(s, view.selection.id) : undefined;
    this.cancel.hidden = !site || site.status === 'active';
    this.cancel.value = String(site?.id ?? '');

    const works = s.roadworks;
    const blocker = roadBlocker(s);
    this.roads.textContent = `${s.roads.length} tiles paved. ` + (works
      ? `Roadworks: ${works.tiles.length} to go, ${committed(s, works.id, 'work')} of ${ROADS.slots} builders.`
      : blocker ? `No roadworks: ${blocker}.` : 'Roadworks will start at midnight.');
    this.traffic.setAttribute('aria-pressed', String(view.traffic));

    const blockers = immigrationBlockers(s);
    this.migration.textContent = blockers.length
      ? `Held back by: ${blockers.join(', ')}.`
      : `Attractive: one arrival every ${IMMIGRATION.intervalHours} hours.`;

    this.flows.replaceChildren(
      row('th', 'Made / used', 'Today', 'Yesterday'),
      ...RESOURCES.map((r) => row('td', r,
        `${s.today[r].produced.toFixed(0)} / ${s.today[r].used.toFixed(0)}`,
        `${s.yesterday[r].produced.toFixed(0)} / ${s.yesterday[r].used.toFixed(0)}`)),
    );
    this.logList.replaceChildren(
      ...s.log.slice(-12).reverse().map((e) => el('li', { textContent: `${clock(e.minute)}: ${e.text}` })));
  }

  private refreshLedger(): void {
    const s = this.state;
    const days = [s.ledgerToday, s.ledgerYesterday];
    const line = (label: string, value: (l: Ledger) => number) =>
      row('td', label, ...days.map((l) => Math.round(value(l)).toString()));
    this.ledger.replaceChildren(
      row('th', 'Credits', 'Today', 'Yesterday'),
      line('Meals sold', (l) => l.sales.meal),
      line('Entertainment sold', (l) => l.sales.entertainment),
      line('Wages paid', (l) => -l.wages),
      line('Net', (l) => income(l) - l.wages),
    );
    const savings = s.colonists.reduce((n, c) => n + c.credits, 0);
    const loss = s.ledgerYesterday.wages - income(s.ledgerYesterday);
    const daysLeft = Math.ceil(s.treasury / Math.max(loss, 1));
    const empty = s.treasury < Math.max(...Object.values(s.wages));
    this.outlook.textContent = `Colonists hold ${savings.toFixed(0)} credits in savings. ` + (empty
      ? 'The treasury cannot cover wages: raise prices or lower wages.'
      : loss > 1 && daysLeft <= 30 ? `At yesterday's rate the treasury is empty in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}.` : '');
    this.outlook.className = empty || (loss > 1 && daysLeft <= 10) ? 'warning' : '';
  }

  private describe(selection: Selection): string[] {
    const s = this.state;
    if (selection?.kind === 'colonist') {
      const c = s.colonists.find((o) => o.id === selection.id);
      if (c) return this.describeColonist(c);
    }
    const b = selection?.kind === 'building' ? buildingById(s, selection.id) : undefined;
    if (!b) return ['Click a colonist or building on the map.'];

    const spec = BUILDINGS[b.type];
    const lines: string[] = [spec.label];
    const job = jobAt(s, b);
    if (b.status === 'awaiting') lines.push(`Waiting for ${spec.minerals} minerals.`);
    if (b.status === 'building') lines.push(`Under construction: ${b.labourDone.toFixed(1)} of ${spec.labour} labour hours.`);
    if (job) lines.push(`${LABEL[job.occupation]} jobs filled: ${committed(s, b.id, 'work')} of ${job.slots}.`);
    if (b.status === 'active') {
      if (spec.industry && !job) lines.push('Not hiring: storage is full.');
      if (b.type === 'mine') lines.push(`Ore coverage: ${b.yield * 100}%.`);
      if (b.type === 'habitat') lines.push(`Beds free: ${freeBeds(s, b)} of ${spec.capacity}.`);
      if (b.type === 'entertainment') lines.push(`Visitors: ${committed(s, b.id, 'play')} of ${spec.capacity}.`);
    }
    return lines;
  }

  private describeColonist(c: Colonist): string[] {
    const name = (p: Plan) => {
      const b = buildingById(this.state, p.placeId);
      const place = b ? BUILDINGS[b.type].label.toLowerCase()
        : p.kind === 'work' ? 'roadworks' : 'open ground';
      return `${p.kind} at ${place}${p.survival ? ' (to end the shortage)' : ''}`;
    };
    return [
      c.name + (c.homeId === null ? ' (homeless)' : ''),
      `Energy ${c.energy.toFixed(0)}, leisure ${c.leisure.toFixed(0)}, happiness ${c.happiness.toFixed(0)}, ${c.credits.toFixed(0)} credits`,
      c.plan ? `${c.phase === 'travel' ? 'Travelling to' : 'Now:'} ${name(c.plan)}` : 'Deciding what to do',
      ...(c.considered.length ? ['Options weighed at last decision (benefit per hour):'] : []),
      ...c.considered.map((p) => `${p.score.toFixed(1)}  ${name(p)}`),
    ];
  }
}
