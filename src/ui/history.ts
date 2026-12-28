/** The colony's history as the player reads it: repeats combined, problems included. No DOM. */
import type { ColonyState, LogEntry } from '../sim/types.ts';
import { MINUTES_PER_DAY } from '../sim/config.ts';
import type { Problem } from './advice.ts';

export type Importance = 'problem' | 'progress' | 'routine';

export interface HistoryItem {
  text: string;
  importance: Importance;
  first: number;
  last: number;
  count: number;
}

/** The same trouble returning within this time is one continuing story, not a new event. */
const SAME_EPISODE = 2 * MINUTES_PER_DAY;

/** Problems the simulation does not log itself. Shortages of oxygen and food it does. */
const UNLOGGED: Partial<Record<Problem['id'], string>> = {
  treasury: 'Treasury ran low',
  builders: 'Construction halted: no builders',
  minerals: 'Construction held up: no minerals',
  happiness: 'Colonists became unhappy',
};

const day = (minute: number) => Math.floor(minute / MINUTES_PER_DAY) + 1;

export function describeItem(i: HistoryItem): string {
  if (i.count === 1) return `${i.text}.`;
  const [from, to] = [day(i.first), day(i.last)];
  return `${i.text} (${i.count} times, ${from === to ? `day ${from}` : `days ${from} to ${to}`}).`;
}

/** Follows the simulation's short log, keeping what would otherwise be pushed out of it. */
export class History {
  /** Oldest first, ordered by latest occurrence. */
  readonly items: HistoryItem[] = [];
  private lastSeen: LogEntry | undefined;
  private active = new Set<string>();

  update(s: ColonyState, problems: Problem[]): void {
    const from = this.lastSeen ? s.log.lastIndexOf(this.lastSeen) + 1 : 0;
    for (const entry of s.log.slice(from)) this.read(entry);
    this.lastSeen = s.log[s.log.length - 1];

    const now = new Set<string>();
    for (const { id } of problems) {
      const text = UNLOGGED[id];
      if (!text) continue;
      now.add(id);
      if (!this.active.has(id)) this.trouble(text, s.minute);
    }
    this.active = now;
  }

  private read({ minute, text }: LogEntry): void {
    const shortage = /^(Oxygen|Food) has run out!$/.exec(text);
    if (shortage) return this.trouble(`${shortage[1]} ran out`, minute);
    if (text === 'Oxygen supply restored.') return; // The alert row shows whether it is over.
    const importance = /has immigrated|founded|^(?!Stretch).* completed/.test(text) ? 'progress' : 'routine';
    this.items.push({
      text: text.replace(/ designated\.$/, ' site placed').replace(/\.$/, ''),
      importance, first: minute, last: minute, count: 1,
    });
  }

  private trouble(text: string, minute: number): void {
    const i = this.items.map((o) => o.text).lastIndexOf(text);
    const earlier = this.items[i];
    if (earlier && minute - earlier.last <= SAME_EPISODE) {
      this.items.splice(i, 1);
      this.items.push({ ...earlier, last: minute, count: earlier.count + 1 });
    } else {
      this.items.push({ text, importance: 'problem', first: minute, last: minute, count: 1 });
    }
  }
}
