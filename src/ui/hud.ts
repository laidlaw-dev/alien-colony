import { buildingById, committed, freeBeds, storageLimit, totalFreeBeds } from '../sim/buildings.ts';
import {
  BUILDINGS, IMMIGRATION, MINUTES_PER_DAY, MINUTES_PER_HOUR, PRICE_LIMITS, ROADS, WAGE_LIMITS,
} from '../sim/config.ts';
import { averageHappiness, immigrationBlockers } from '../sim/immigration.ts';
import { roadBlocker } from '../sim/roads.ts';
import {
  BUILDING_TYPES, GOODS, OCCUPATIONS, RESOURCES,
  type Building, type BuildingType, type Colonist, type ColonyState, type Good, type Ledger, type Occupation, type Resource,
} from '../sim/types.ts';
import type { MapView, Selection } from '../render/mapView.ts';
import {
  activity, buildingStatus, dailyChange, daysLeft, duration, income, ProblemTracker, savings, shortSite, staffing,
  type Problem, type Target,
} from './advice.ts';
import { stepper, type Stepper } from './controls.ts';
import { el } from './dom.ts';
import { describeItem, History, type Importance } from './history.ts';
import { siteAt } from '../render/site.ts';
import { cancelTerms, placementFacts } from './placement.ts';
import { buildingName, doing, placeName, Reasons } from './reasons.ts';

export const SPEEDS = [0, 1, 3, 10] as const;

/** Keys matching SPEEDS. */
export const SPEED_KEYS = [' ', '1', '2', '3'];
export const BUILD_KEYS: Record<BuildingType, string> = {
  habitat: 'H', farm: 'F', oxygen: 'O', mine: 'M', entertainment: 'E',
};
const keyHint = (key: string, className = '') => el('kbd', { textContent: key, className, ariaHidden: 'true' });

export interface HudHandlers {
  onSpeed(speed: number): void;
  onTool(type: BuildingType | null, byKeyboard: boolean): void;
  onWage(occupation: Occupation, wage: number): void;
  onPrice(good: Good, price: number): void;
  onCancelSite(id: number): void;
  onSelect(selection: Selection): void;
  onTraffic(show: boolean): void;
  /** Point out a building on the map, or stop. */
  onHighlight(id: number | null): void;
  onHelp(): void;
}

export interface HudView {
  speed: number;
  tool: BuildingType | null;
  selection: Selection;
  traffic: boolean;
  /** A passing message, shown in place of the usual hint. */
  notice: string;
}

const LABEL: Record<Occupation, string> = {
  technician: 'Technician', farmer: 'Farmer', miner: 'Miner', builder: 'Builder',
};
const GOOD_LABEL: Record<Good, string> = { meal: 'Meal', entertainment: 'Entertainment' };

const REPORTS = {
  problems: 'Problems', colonists: 'Colonists', history: 'History', treasury: 'Treasury', resources: 'Resources', growth: 'Growth and roads',
} as const;
type Report = keyof typeof REPORTS;

const FILTERS: Record<Importance | 'all', string> = {
  all: 'Everything', problem: 'Problems', progress: 'Progress', routine: 'Routine',
};

const signed = (n: number) => `${n < 0 ? '−' : '+'}${Math.abs(Math.round(n))}`;

/** Problems named in the alert row; the rest are one click away. */
const ALERTS_SHOWN = 2;

function clock(minute: number): string {
  const inDay = minute % MINUTES_PER_DAY;
  const hh = String(Math.floor(inDay / MINUTES_PER_HOUR)).padStart(2, '0');
  const mm = String(inDay % MINUTES_PER_HOUR).padStart(2, '0');
  return `Day ${Math.floor(minute / MINUTES_PER_DAY) + 1}, ${hh}:${mm}`;
}

const row = (cell: 'td' | 'th', ...cells: string[]) =>
  el('tr', {}, ...cells.map((textContent) => el(cell, { textContent })));

function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const byId = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!;

/** The DOM interface. Controls are built once; only readouts are refreshed. */
export class Hud {
  private readonly time = el('b', { id: 'clock' });
  private readonly stats = new Map<string, Record<'root' | 'value' | 'trend' | 'note', HTMLElement>>();
  private readonly speedButtons: HTMLButtonElement[];
  private readonly tools = new Map<BuildingType, HTMLButtonElement>();
  private readonly wageRows = new Map<Occupation, { control: Stepper; staff: HTMLElement }>();
  private readonly priceRows: Stepper[];

  private readonly alerts = el('div', { className: 'alert-list' });
  private readonly calm = el('span', { className: 'muted', textContent: 'No current problems' });
  private readonly allProblems: HTMLButtonElement;
  private readonly announcer = el('p', { className: 'visually-hidden', role: 'status' });

  private readonly message = byId('message');
  private readonly traffic: HTMLButtonElement;
  private readonly detailsTitle = el('h2');
  private readonly inspector = el('div', { id: 'inspector' });
  private readonly note = byId('pointer-note');
  private readonly occupantsTitle = el('h3');
  private readonly occupants = el('div', { className: 'people', id: 'occupants' });
  private readonly roster = el('div', { className: 'people', id: 'roster' });
  private readonly options = el('div', { id: 'options' });
  private readonly calculation = el('details', {}, el('summary', { textContent: 'Show calculation' }),
    el('p', { className: 'muted', textContent: 'Benefit per hour of each option when they last decided. The highest wins. Point at one to see it on the map.' }),
    this.options);
  private readonly cancel: HTMLButtonElement;
  private readonly deselect: HTMLButtonElement;

  private readonly drawer = byId('reports');
  private readonly drawerTitle = el('h2');
  private readonly pages: Record<Report, HTMLElement>;
  private readonly reportButtons = new Map<Report, HTMLButtonElement>();
  private readonly problemList = el('div', { id: 'problems' });
  private readonly noProblems = el('p', { className: 'muted', textContent: 'No current problems.' });
  private readonly filterButtons = new Map<Importance | 'all', HTMLButtonElement>();
  private filter: Importance | 'all' = 'all';
  private readonly logList = el('ul', { id: 'log' });
  private readonly ledger = el('table', { id: 'ledger' });
  private readonly outlook = el('p', { id: 'outlook' });
  private readonly flows = el('table');
  private readonly roads = el('p', { id: 'roads' });
  private readonly migration = el('p', { id: 'migration' });
  private readonly latest = el('span', { id: 'latest' });

  private readonly drawn = new WeakMap<HTMLElement, string>();
  private readonly history = new History();
  private readonly reasons = new Reasons();
  private readonly tracker = new ProblemTracker();
  private problems: Problem[] = [];
  private report: Report | null = null;
  private readonly state: ColonyState;
  private readonly handlers: HudHandlers;

  constructor(state: ColonyState, handlers: HudHandlers) {
    this.state = state;
    this.handlers = handlers;
    this.speedButtons = SPEEDS.map((n, i) => {
      const key = n ? SPEED_KEYS[i]! : 'Space';
      const button = el('button', { title: `Key: ${key}`, onclick: () => handlers.onSpeed(n) },
        n ? `${n}×` : 'Pause', keyHint(key, 'wide'));
      button.setAttribute('aria-keyshortcuts', key);
      return button;
    });
    byId('topbar').append(this.buildStats(), el('div', { className: 'speeds' }, ...this.speedButtons));

    this.allProblems = el('button', { onclick: () => this.toggleReport('problems') });
    byId('alerts').append(this.calm, this.alerts, this.allProblems, this.announcer);

    for (const type of BUILDING_TYPES) {
      const spec = BUILDINGS[type];
      const button = el('button', {
        onclick: (e) => handlers.onTool(button.getAttribute('aria-pressed') === 'true' ? null : type, e.detail === 0),
      }, el('span', {}, spec.label, keyHint(BUILD_KEYS[type])),
      el('small', {}, `${spec.minerals} minerals, ${spec.labour}h`, el('span', { className: 'wide', textContent: ' labour' })));
      button.title = `Costs ${spec.minerals} minerals and ${spec.labour} hours of building work`;
      button.setAttribute('aria-keyshortcuts', BUILD_KEYS[type]);
      this.tools.set(type, button);
    }
    byId('build').append(...this.tools.values());

    const wages = OCCUPATIONS.map((o) => {
      const control = stepper({
        label: `${LABEL[o]} wage`, ...WAGE_LIMITS, step: 0.5, digits: 1,
        get: () => state.wages[o], set: (wage) => handlers.onWage(o, wage),
      });
      const staff = el('small', { className: 'staff' });
      this.wageRows.set(o, { control, staff });
      return el('div', { className: 'setting' }, el('span', { textContent: LABEL[o] }), control.root, staff);
    });
    this.priceRows = GOODS.map((good) => stepper({
      label: `${GOOD_LABEL[good]} price`, ...PRICE_LIMITS, step: 1, digits: 0,
      get: () => state.prices[good], set: (price) => handlers.onPrice(good, price),
    }));
    byId('economy').append(
      el('h2', {}, 'Wages offered ', el('small', { textContent: 'credits per hour' })), ...wages,
      el('h2', {}, 'Prices charged ', el('small', { textContent: 'credits' })),
      ...GOODS.map((good, i) => el('div', { className: 'setting' },
        el('span', { textContent: GOOD_LABEL[good] }), this.priceRows[i]!.root)),
    );

    this.cancel = el('button', {
      textContent: 'Cancel construction',
      onclick: () => handlers.onCancelSite(Number(this.cancel.value)),
    });
    this.deselect = el('button', { textContent: '×', ariaLabel: 'Clear selection', onclick: () => handlers.onSelect(null) });
    byId('details').append(
      el('div', { className: 'bar' }, this.detailsTitle, this.cancel, this.deselect),
      el('div', { className: 'scroll' }, this.inspector, this.calculation, this.occupantsTitle, this.occupants));

    this.traffic = el('button', {
      textContent: 'Show traffic',
      onclick: () => handlers.onTraffic(this.traffic.getAttribute('aria-pressed') !== 'true'),
    });
    byId('map-tools').append(this.traffic);

    this.pages = {
      problems: el('div', {}, this.noProblems, this.problemList),
      colonists: el('div', {}, this.roster),
      history: el('div', {}, this.buildFilters(), this.logList),
      treasury: el('div', {}, this.ledger, this.outlook),
      resources: el('div', {}, this.flows),
      growth: el('div', {}, el('h3', { textContent: 'Immigration' }), this.migration,
        el('h3', { textContent: 'Roads' }), this.roads),
    };
    const close = el('button', { textContent: '×', ariaLabel: 'Close reports', onclick: () => this.closeReports() });
    this.drawer.append(el('div', { className: 'bar' }, this.drawerTitle, close),
      el('div', { className: 'pages', tabIndex: 0 }, ...Object.values(this.pages)));
    for (const report of Object.keys(REPORTS) as Report[]) {
      this.reportButtons.set(report, report === 'problems' ? this.allProblems
        : el('button', { textContent: REPORTS[report], onclick: () => this.toggleReport(report) }));
    }
    byId('footer').append(this.latest, el('div', { className: 'report-buttons' },
      ...[...this.reportButtons.values()].filter((b) => b !== this.allProblems),
      el('button', { textContent: 'Help', onclick: () => handlers.onHelp() })));
    this.openReport(null);
  }

  private buildStats(): HTMLElement {
    const names = ['Treasury', 'Oxygen', 'Food', 'Minerals', 'Colonists', 'Happiness'];
    for (const name of names) {
      const value = el('b');
      const trend = el('small', { className: 'trend' });
      const note = el('small', { className: 'roomy' });
      this.stats.set(name, { root: el('span', { className: 'stat' }, `${name} `, value, note, trend,
        el('small', { className: 'trend wide', textContent: '/day', hidden: true })), value, trend, note });
    }
    return el('div', { className: 'stats' }, this.time, ...[...this.stats.values()].map((o) => o.root));
  }

  private buildFilters(): HTMLElement {
    for (const key of Object.keys(FILTERS) as (Importance | 'all')[]) {
      this.filterButtons.set(key, el('button', {
        textContent: FILTERS[key], onclick: () => { this.filter = key; this.refreshHistory(); },
      }));
    }
    return el('div', { className: 'filters', role: 'group', ariaLabel: 'Show in history' }, ...this.filterButtons.values());
  }

  closeReports(): void { this.openReport(null); }

  private toggleReport(report: Report): void { this.openReport(this.report === report ? null : report); }

  private openReport(report: Report | null): void {
    this.report = report;
    this.drawer.hidden = report === null;
    if (report) this.drawerTitle.textContent = REPORTS[report];
    for (const [key, button] of this.reportButtons) {
      button.setAttribute('aria-pressed', String(key === report));
      this.pages[key].hidden = key !== report;
    }
  }

  /** Take the player to whatever a problem is about. */
  private goTo(target: Target): void {
    if (target.kind === 'treasury') return this.openReport('treasury');
    if (target.kind === 'building') return this.handlers.onSelect({ kind: 'building', id: target.id });
    if (target.kind === 'colony') return this.handlers.onSelect(null);
    const { root, input } = this.wageRows.get(target.occupation)!.control;
    input.focus();
    root.classList.remove('flash');
    void root.offsetWidth; // Restarts the animation if it is already running.
    root.classList.add('flash');
  }

  /** Rebuild a readout only when its content differs, so text can be selected and scrolling is undisturbed. */
  private draw(node: HTMLElement, key: string, build: () => Node[]): void {
    if (this.drawn.get(node) === key) return;
    this.drawn.set(node, key);
    node.replaceChildren(...build());
  }

  /** Problem buttons are reused, never rebuilt, so a refresh cannot swallow a click. */
  private drawProblems(host: HTMLElement, problems: Problem[]): void {
    while (host.children.length > problems.length) host.lastElementChild!.remove();
    while (host.children.length < problems.length) {
      const index = host.children.length;
      host.append(el('button', {
        className: 'problem',
        onclick: () => { const p = this.problems[index]; if (p) this.goTo(p.target); },
      }, el('b'), el('span')));
    }
    problems.forEach((p, i) => {
      const button = host.children[i] as HTMLButtonElement;
      button.classList.toggle('urgent', p.urgent);
      if (button.title !== p.cause) button.title = p.cause;
      setText(button.children[0] as HTMLElement, (p.urgent ? '! ' : '') + p.title);
      setText(button.children[1] as HTMLElement, p.cause);
    });
  }

  refresh(view: HudView): void {
    const s = this.state;
    this.problems = this.tracker.update(s);
    this.history.update(s, this.problems);
    this.reasons.update(s);
    this.refreshStats();
    this.refreshAlerts();
    SPEEDS.forEach((speed, i) => this.speedButtons[i]!.setAttribute('aria-pressed', String(speed === view.speed)));
    for (const [type, button] of this.tools) button.setAttribute('aria-pressed', String(type === view.tool));
    const message = view.notice
      || (view.tool ? `Place ${BUILDINGS[view.tool].label}: click, or arrow keys and Enter. Esc to stop.` : view.speed === 0 ? 'Paused. Choose a speed to let time run.' : '');
    setText(this.message, message);
    this.message.hidden = !message;
    this.traffic.setAttribute('aria-pressed', String(view.traffic));

    for (const [o, { control, staff }] of this.wageRows) {
      control.show();
      const text = staffing(s, o);
      setText(staff, text);
      staff.classList.toggle('warning', text.startsWith('0 of'));
    }
    for (const control of this.priceRows) control.show();

    this.refreshDetails(view.selection);
    this.refreshReports();
  }

  /** Beside the pointer: facts about a placement, or what a click would select. Called every frame. */
  point(view: HudView, map: MapView): void {
    const s = this.state;
    const p = map.pointed;
    let lines: string[] = [];
    let bad = false;
    if (p && view.tool) {
      const facts = placementFacts(s, view.tool, siteAt(p));
      lines = facts.lines;
      bad = !facts.ok;
    } else if (map.hovered?.kind === 'colonist') {
      const c = s.colonists.find((o) => o.id === map.hovered!.id);
      if (c) lines = [c.name, doing(s, c)];
    } else if (map.hovered) {
      const b = buildingById(s, map.hovered.id);
      if (b) lines = [buildingName(s, b), ...buildingStatus(s, b).slice(0, 1)];
    }
    this.note.hidden = !lines.length;
    if (!p || !lines.length) return;
    this.draw(this.note, lines.join('\n'), () => lines.map((textContent) => el('div', { textContent })));
    this.note.classList.toggle('warning', bad);
    // Read aloud only when steering by keyboard; with a mouse it would never stop talking.
    this.note.ariaLive = map.usingKeyboard ? 'polite' : 'off';
    // Keep the note inside the map, clear of the pointer and of the building being placed.
    const at = map.toScreen(p);
    const gap = map.toScreen({ x: p.x + 1.4, y: p.y }).x - at.x;
    const area = this.note.parentElement!;
    const left = at.x + gap + this.note.offsetWidth > area.clientWidth ? at.x - gap - this.note.offsetWidth : at.x + gap;
    const top = Math.min(at.y, area.clientHeight - this.note.offsetHeight - 4);
    this.note.style.transform = `translate(${Math.round(Math.max(4, left))}px, ${Math.round(Math.max(4, top))}px)`;
  }

  /** Rows that select a colonist. Reused, like the alerts, so that clicks are not lost. */
  private drawPeople(host: HTMLElement, people: Colonist[], describe: (c: Colonist) => string): void {
    while (host.children.length > people.length) host.lastElementChild!.remove();
    while (host.children.length < people.length) {
      const button = el('button', {
        onclick: () => this.handlers.onSelect({ kind: 'colonist', id: Number(button.value) }),
      }, el('b'), el('span'));
      host.append(button);
    }
    people.forEach((c, i) => {
      const button = host.children[i] as HTMLButtonElement;
      button.value = String(c.id);
      setText(button.children[0] as HTMLElement, c.name);
      setText(button.children[1] as HTMLElement, describe(c));
    });
  }

  private refreshOccupants(b: Building | undefined): void {
    const s = this.state;
    const people = b ? s.colonists.filter((c) => c.plan?.placeId === b.id || c.homeId === b.id) : [];
    this.occupantsTitle.hidden = people.length === 0;
    setText(this.occupantsTitle, b?.type === 'habitat' ? 'Residents and visitors' : 'Here or on the way');
    this.drawPeople(this.occupants, people, (c) => doing(s, c));
  }

  private refreshStats(): void {
    const s = this.state;
    const wrong = (id: Problem['id']) => this.problems.some((p) => p.id === id);
    const show = (name: string, amount: number, low: boolean, note: string, title = '', trend = '') => {
      const nodes = this.stats.get(name)!;
      nodes.root.classList.toggle('low', low);
      if (nodes.root.title !== title) nodes.root.title = title;
      setText(nodes.value, amount.toFixed(0) + (low ? ' !' : ''));
      setText(nodes.note, note);
      setText(nodes.trend, trend);
      (nodes.trend.nextElementSibling as HTMLElement).hidden = !/\d/.test(trend);
    };
    const stock = (name: string, of: Resource | 'treasury', amount: number, low: boolean) => {
      const change = dailyChange(s, of);
      const left = daysLeft(s, of);
      const limit = of === 'treasury' ? null : storageLimit(s, of);
      show(name, amount, low, limit === null ? '' : ` / ${limit}`,
        [limit === null ? 'Credits held by the colony.' : `Storage for ${limit}.`,
          change === null ? 'Too early to see a trend.' : `Changing by ${signed(change)} a day, averaged over today and yesterday.`,
          left === null || amount < 1 ? '' : `Lasts ${duration(left)} at that rate.`].join(' ').trim(),
        change === null ? '' : Math.round(change) === 0 ? ' steady' : ` ${signed(change)}`);
    };
    setText(this.time, clock(s.minute));
    stock('Treasury', 'treasury', s.treasury, wrong('treasury'));
    stock('Oxygen', 'oxygen', s.stock.oxygen, wrong('oxygen'));
    stock('Food', 'food', s.stock.food, wrong('food'));
    stock('Minerals', 'minerals', s.stock.minerals, !!shortSite(s));
    const beds = totalFreeBeds(s);
    show('Colonists', s.colonists.length, false, ` (${beds} free beds)`, `${beds} free beds.`);
    show('Happiness', averageHappiness(s), wrong('happiness'), ' / 100',
      `Average, out of 100. Newcomers need at least ${IMMIGRATION.minHappiness}.`);
  }

  private refreshHistory(): void {
    const { items } = this.history;
    const newest = items[items.length - 1];
    setText(this.latest, newest ? `Latest: ${describeItem(newest)} ${clock(newest.last)}` : '');
    for (const [key, button] of this.filterButtons) button.setAttribute('aria-pressed', String(key === this.filter));
    this.draw(this.logList, `${this.filter} ${items.length} ${newest?.last} ${newest?.text} ${newest?.count}`, () => {
      const shown = items.filter((i) => this.filter === 'all' || i.importance === this.filter).reverse();
      return shown.length ? shown.map((i) => el('li', { className: `is-${i.importance}` },
        el('span', { textContent: clock(i.last) }), el('span', { textContent: (i.importance === 'problem' ? '! ' : '') + describeItem(i) })))
        : [el('li', { textContent: 'Nothing yet.' })];
    });
  }

  /** Option buttons are reused, so pointing at one is not interrupted by a refresh. */
  private refreshCalculation(c: Colonist | undefined): void {
    const s = this.state;
    const considered = c?.considered ?? [];
    this.calculation.hidden = considered.length === 0;
    while (this.options.children.length < considered.length) {
      const index = this.options.children.length;
      const target = () => Number((this.options.children[index] as HTMLButtonElement).value) || null;
      const button = el('button', { onclick: () => {
        const id = target();
        if (buildingById(s, id)) this.handlers.onSelect({ kind: 'building', id: id! });
      } }, el('span'), el('b'));
      button.addEventListener('pointerenter', () => this.handlers.onHighlight(target()));
      button.addEventListener('pointerleave', () => this.handlers.onHighlight(null));
      button.addEventListener('focus', () => this.handlers.onHighlight(target()));
      button.addEventListener('blur', () => this.handlers.onHighlight(null));
      this.options.append(button);
    }
    if (!considered.length) this.handlers.onHighlight(null);
    [...this.options.children].forEach((child, i) => {
      const button = child as HTMLButtonElement;
      const p = considered[i];
      button.hidden = !p;
      if (!p) return;
      button.value = String(p.placeId ?? '');
      const verb = { work: 'Work', eat: 'Eat', play: 'Relax', rest: 'Rest' }[p.kind];
      setText(button.children[0] as HTMLElement, `${verb} at ${placeName(s, p.placeId)}`);
      // Adding zero turns a rounded "-0.0" into "0.0".
      setText(button.children[1] as HTMLElement, (Math.round(p.score * 10) / 10 + 0).toFixed(1));
    });
  }

  private refreshAlerts(): void {
    const n = this.problems.length;
    this.drawProblems(this.alerts, this.problems.slice(0, ALERTS_SHOWN));
    this.drawProblems(this.problemList, this.problems);
    this.calm.hidden = n > 0;
    this.noProblems.hidden = n > 0;
    this.allProblems.hidden = n === 0 && this.report !== 'problems';
    setText(this.allProblems, `All problems (${n})`);
    // Titles contain counts that change constantly, so announce the kinds of problem only.
    setText(this.announcer, n ? `Problems: ${this.problems.map((p) => p.id).join(', ')}` : '');
  }

  private refreshDetails(selection: Selection): void {
    const s = this.state;
    const colonist = selection?.kind === 'colonist' ? s.colonists.find((c) => c.id === selection.id) : undefined;
    const building = selection?.kind === 'building' ? buildingById(s, selection.id) : undefined;
    this.refreshCalculation(colonist);
    this.refreshOccupants(building);
    const [title, ...lines] = colonist ? this.describeColonist(colonist)
      : building ? this.describeBuilding(building.id) : this.describeColony();
    setText(this.detailsTitle, title!);
    this.draw(this.inspector, lines.join('\n'), () => lines.map((textContent) => el('p', { textContent })));
    this.deselect.hidden = !colonist && !building;
    this.cancel.hidden = !building || building.status === 'active';
    this.cancel.value = String(building?.id ?? '');
  }

  private refreshReports(): void {
    const s = this.state;
    this.refreshHistory();
    this.drawPeople(this.roster, s.colonists, (c) =>
      `${doing(s, c)} Energy ${c.energy.toFixed(0)}, leisure ${c.leisure.toFixed(0)}, happiness ${c.happiness.toFixed(0)}, ${c.credits.toFixed(0)} credits.`);

    const works = s.roadworks;
    const blocker = roadBlocker(s);
    setText(this.roads, `${s.roads.length} tiles paved. ` + (works
      ? `Roadworks: ${works.tiles.length} to go, ${committed(s, works.id, 'work')} of ${ROADS.slots} builders.`
      : blocker ? `No roadworks: ${blocker}.` : 'Roadworks will start at midnight.'));
    setText(this.migration, this.immigration());

    this.drawTable(this.flows, [
      ['', 'In stock', 'Change a day', 'Lasts', 'Made / used today', 'Yesterday'],
      ...RESOURCES.map((r) => {
        const change = dailyChange(s, r);
        const left = daysLeft(s, r);
        return [r[0]!.toUpperCase() + r.slice(1), `${s.stock[r].toFixed(0)} of ${storageLimit(s, r)}`,
          change === null ? 'too early' : signed(change), s.stock[r] < 1 ? 'none left' : left === null ? '' : duration(left),
          ...[s.today, s.yesterday].map((day) => `${day[r].produced.toFixed(0)} / ${day[r].used.toFixed(0)}`)];
      }),
    ]);

    const line = (label: string, value: (l: Ledger) => number) =>
      [label, ...[s.ledgerToday, s.ledgerYesterday].map((l) => Math.round(value(l)).toString())];
    this.drawTable(this.ledger, [
      ['Credits', 'Today', 'Yesterday'],
      line('Meals sold', (l) => l.sales.meal),
      line('Entertainment sold', (l) => l.sales.entertainment),
      line('Wages paid', (l) => -l.wages),
      line('Net', (l) => income(l) - l.wages),
    ]);
    const problem = this.problems.find((p) => p.id === 'treasury');
    const days = daysLeft(s, 'treasury');
    setText(this.outlook, `Colonists hold ${savings(s).toFixed(0)} credits in savings. ` + (problem
      ? `${problem.title}. ${problem.cause}`
      : days !== null && days <= 30 ? `At the recent rate the treasury lasts ${duration(days)}.` : ''));
    this.outlook.className = problem ? 'warning' : '';
  }

  private drawTable(table: HTMLElement, rows: string[][]): void {
    this.draw(table, JSON.stringify(rows), () => rows.map((cells, i) => row(i ? 'td' : 'th', ...cells)));
  }

  private immigration(): string {
    const blockers = immigrationBlockers(this.state);
    return blockers.length ? `Held back by: ${blockers.join(', ')}.`
      : `Attractive: one arrival every ${IMMIGRATION.intervalHours} hours.`;
  }

  // Each description is a title followed by lines of text.

  private describeColony(): string[] {
    const s = this.state;
    return [
      'Colony',
      `Colonists now: ${activity(s)}`,
      `Savings average ${(savings(s) / Math.max(1, s.colonists.length)).toFixed(0)} credits each. The more they have, the less a wage tempts them.`,
      `Immigration. ${this.immigration()}`,
      'Click a colonist or building on the map for details.',
    ];
  }

  private describeBuilding(id: number): string[] {
    const s = this.state;
    const b = buildingById(s, id)!;
    const spec = BUILDINGS[b.type];
    const lines = [buildingName(s, b), ...buildingStatus(s, b)];
    if (b.type === 'mine') lines.push(`Ore coverage: ${b.yield * 100}%.`);
    if (b.status !== 'active') lines.push(cancelTerms(b));
    if (b.status === 'active') {
      if (b.type === 'habitat') lines.push(`Beds free: ${freeBeds(s, b)} of ${spec.capacity}.`);
      if (b.type === 'entertainment') lines.push(`Visitors: ${committed(s, b.id, 'play')} of ${spec.capacity}.`);
    }
    return lines;
  }

  private describeColonist(c: Colonist): string[] {
    return [
      c.name + (c.homeId === null ? ' (homeless)' : ''),
      `${doing(this.state, c)} ${this.reasons.of(c)}`.trim(),
      `Energy ${c.energy.toFixed(0)}, leisure ${c.leisure.toFixed(0)} and happiness ${c.happiness.toFixed(0)}, each out of 100.`,
      `Savings: ${c.credits.toFixed(0)} credits.`,
    ];
  }
}
