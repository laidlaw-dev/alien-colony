import { buildingById, committed, freeBeds, storageLimit, totalFreeBeds } from '../sim/buildings.ts';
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
import {
  activity, buildingStatus, income, ProblemTracker, savings, shortSite, staffing, treasuryDaysLeft,
  type Problem, type Target,
} from './advice.ts';
import { stepper, type Stepper } from './controls.ts';
import { el } from './dom.ts';

export const SPEEDS = [0, 1, 3, 10] as const;

export interface HudHandlers {
  onSpeed(speed: number): void;
  onTool(type: BuildingType | null): void;
  onWage(occupation: Occupation, wage: number): void;
  onPrice(good: Good, price: number): void;
  onCancelSite(id: number): void;
  onSelect(selection: Selection): void;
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

const REPORTS = {
  problems: 'Problems', history: 'History', treasury: 'Treasury', resources: 'Resources', growth: 'Growth and roads',
} as const;
type Report = keyof typeof REPORTS;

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
  private readonly stats = el('div', { className: 'stats' });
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
  private readonly cancel: HTMLButtonElement;
  private readonly deselect: HTMLButtonElement;

  private readonly drawer = byId('reports');
  private readonly drawerTitle = el('h2');
  private readonly pages: Record<Report, HTMLElement>;
  private readonly reportButtons = new Map<Report, HTMLButtonElement>();
  private readonly problemList = el('div', { id: 'problems' });
  private readonly noProblems = el('p', { className: 'muted', textContent: 'No current problems.' });
  private readonly logList = el('ul', { id: 'log' });
  private readonly ledger = el('table', { id: 'ledger' });
  private readonly outlook = el('p', { id: 'outlook' });
  private readonly flows = el('table');
  private readonly roads = el('p', { id: 'roads' });
  private readonly migration = el('p', { id: 'migration' });
  private readonly latest = el('span', { id: 'latest' });

  private readonly drawn = new WeakMap<HTMLElement, string>();
  private readonly tracker = new ProblemTracker();
  private problems: Problem[] = [];
  private report: Report | null = null;
  private readonly state: ColonyState;
  private readonly handlers: HudHandlers;

  constructor(state: ColonyState, handlers: HudHandlers) {
    this.state = state;
    this.handlers = handlers;
    this.speedButtons = SPEEDS.map((n) =>
      el('button', { textContent: n ? `${n}×` : 'Pause', onclick: () => handlers.onSpeed(n) }));
    byId('topbar').append(this.stats, el('div', { className: 'speeds' }, ...this.speedButtons));

    this.allProblems = el('button', { onclick: () => this.toggleReport('problems') });
    byId('alerts').append(this.calm, this.alerts, this.allProblems, this.announcer);

    for (const type of BUILDING_TYPES) {
      const spec = BUILDINGS[type];
      const button = el('button', {
        onclick: () => handlers.onTool(button.getAttribute('aria-pressed') === 'true' ? null : type),
      }, el('span', { textContent: spec.label }),
      el('small', {}, `${spec.minerals} minerals, ${spec.labour}h`, el('span', { className: 'wide', textContent: ' labour' })));
      button.title = `Costs ${spec.minerals} minerals and ${spec.labour} hours of building work`;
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
      el('div', { className: 'bar' }, this.detailsTitle, this.cancel, this.deselect), this.inspector);

    this.traffic = el('button', {
      textContent: 'Show traffic',
      onclick: () => handlers.onTraffic(this.traffic.getAttribute('aria-pressed') !== 'true'),
    });
    byId('map-tools').append(this.traffic);

    this.pages = {
      problems: el('div', {}, this.noProblems, this.problemList),
      history: el('div', {}, this.logList),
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
      ...[...this.reportButtons.values()].filter((b) => b !== this.allProblems)));
    this.openReport(null);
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
      setText(button.children[0] as HTMLElement, p.title);
      setText(button.children[1] as HTMLElement, p.cause);
    });
  }

  refresh(view: HudView): void {
    const s = this.state;
    this.problems = this.tracker.update(s);
    this.refreshStats();
    this.refreshAlerts();
    SPEEDS.forEach((speed, i) => this.speedButtons[i]!.setAttribute('aria-pressed', String(speed === view.speed)));
    for (const [type, button] of this.tools) button.setAttribute('aria-pressed', String(type === view.tool));
    setText(this.message, view.message);
    this.message.hidden = !view.message;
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

  private refreshStats(): void {
    const s = this.state;
    const wrong = (id: Problem['id']) => this.problems.some((p) => p.id === id);
    const items: [label: string, value: string, low?: boolean, note?: string][] = [
      ['Treasury', s.treasury.toFixed(0), wrong('treasury')],
      ['Oxygen', s.stock.oxygen.toFixed(0), wrong('oxygen'), ` / ${storageLimit(s, 'oxygen')}`],
      ['Food', s.stock.food.toFixed(0), wrong('food'), ` / ${storageLimit(s, 'food')}`],
      ['Minerals', s.stock.minerals.toFixed(0), !!shortSite(s), ` / ${storageLimit(s, 'minerals')}`],
      ['Colonists', String(s.colonists.length), false, ` (${totalFreeBeds(s)} free beds)`],
      ['Happiness', averageHappiness(s).toFixed(0), wrong('happiness')],
    ];
    this.draw(this.stats, clock(s.minute) + JSON.stringify(items), () => [
      el('b', { id: 'clock', textContent: clock(s.minute) }),
      ...items.map(([label, value, low, note = '']) => el('span', { className: low ? 'stat low' : 'stat' },
        `${label} `, el('b', { textContent: value + (low ? ' !' : '') }), el('small', { textContent: note }))),
    ]);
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
    const newest = s.log[s.log.length - 1];
    setText(this.latest, newest ? `Latest: ${newest.text} (${clock(newest.minute)})` : '');
    this.draw(this.logList, `${s.log.length} ${newest?.minute} ${newest?.text}`, () =>
      s.log.slice().reverse().map((e) => el('li', { textContent: `${clock(e.minute)}: ${e.text}` })));

    const works = s.roadworks;
    const blocker = roadBlocker(s);
    setText(this.roads, `${s.roads.length} tiles paved. ` + (works
      ? `Roadworks: ${works.tiles.length} to go, ${committed(s, works.id, 'work')} of ${ROADS.slots} builders.`
      : blocker ? `No roadworks: ${blocker}.` : 'Roadworks will start at midnight.'));
    setText(this.migration, this.immigration());

    this.drawTable(this.flows, [
      ['Made / used', 'Today', 'Yesterday'],
      ...RESOURCES.map((r) => [r, ...[s.today, s.yesterday].map(
        (day) => `${day[r].produced.toFixed(0)} / ${day[r].used.toFixed(0)}`)]),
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
    const days = treasuryDaysLeft(s);
    setText(this.outlook, `Colonists hold ${savings(s).toFixed(0)} credits in savings. ` + (problem
      ? `${problem.title}. ${problem.cause}`
      : days !== null && days <= 30 ? `At the recent rate the treasury lasts about ${Math.round(days)} days.` : ''));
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
      `Savings average ${(savings(s) / Math.max(1, s.colonists.length)).toFixed(0)} credits each.`,
      `Immigration. ${this.immigration()}`,
      'Click a colonist or building on the map for details.',
    ];
  }

  private describeBuilding(id: number): string[] {
    const s = this.state;
    const b = buildingById(s, id)!;
    const spec = BUILDINGS[b.type];
    const lines = [spec.label, ...buildingStatus(s, b)];
    if (b.type === 'mine') lines.push(`Ore coverage: ${b.yield * 100}%.`);
    if (b.status === 'active') {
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
