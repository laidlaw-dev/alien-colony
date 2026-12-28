import { Application, Container, Graphics, Text } from 'pixi.js';
import { canPlace, committed } from '../sim/buildings.ts';
import { BUILDINGS, BUILDING_SIZE, MAP, ROADS } from '../sim/config.ts';
import { neighbours, tileCentre } from '../sim/paths.ts';
import type { Building, BuildingType, ColonyState, Vec } from '../sim/types.ts';
import { siteAt } from './site.ts';

const TILE = 24;
const COLOURS: Record<BuildingType, number> = {
  habitat: 0x6f9fd8, farm: 0x69a84f, oxygen: 0x58c4c0, mine: 0xb08a5b, entertainment: 0xc672b8,
};
const LETTERS: Record<BuildingType, string> = {
  habitat: 'H', farm: 'F', oxygen: 'O₂', mine: 'M', entertainment: 'E',
};

/** How close a click must be to a colonist, in tiles. Tight inside buildings, so the building stays clickable. */
const REACH = { open: 0.8, inside: 0.28 };

export type Selection = { kind: 'building' | 'colonist'; id: number } | null;

export interface MapHandlers {
  onPlace(x: number, y: number): void;
  onSelect(selection: Selection): void;
}

/** Draws colony state and turns pointer input into callbacks. Holds no game rules. */
export class MapView {
  placing: BuildingType | null = null;
  selection: Selection = null;
  showTraffic = false;
  /** Building pointed out by the interface. */
  highlight: number | null = null;

  private readonly world = new Container();
  private readonly roads = new Graphics();
  private readonly traffic = new Graphics();
  private readonly buildingLayer = new Container();
  private readonly labels = new Map<number, Text>();
  private readonly buildingShapes = new Graphics();
  private readonly people = new Graphics();
  private readonly ghost = new Graphics();
  private readonly shown = new Map<number, { x: number; y: number }>();
  private pointer: Vec | null = null;
  /** The marker is being moved with the arrow keys rather than the mouse. */
  private byKeyboard = false;
  private state: ColonyState;
  private readonly app: Application;
  private readonly handlers: MapHandlers;
  private readonly host: HTMLElement;

  private constructor(app: Application, host: HTMLElement, state: ColonyState, handlers: MapHandlers) {
    this.host = host;
    this.app = app;
    this.state = state;
    this.handlers = handlers;
    this.buildingLayer.addChild(this.buildingShapes);
    this.world.addChild(this.drawGround(), this.roads, this.traffic, this.buildingLayer, this.people, this.ghost);
    app.stage.addChild(this.world);
    this.listen();
  }

  static async create(host: HTMLElement, state: ColonyState, handlers: MapHandlers): Promise<MapView> {
    const app = new Application();
    await app.init({
      resizeTo: host, background: 0x171210, antialias: true, autoDensity: true,
      resolution: window.devicePixelRatio || 1, autoStart: false,
    });
    host.appendChild(app.canvas);
    return new MapView(app, host, state, handlers);
  }

  private drawGround(): Graphics {
    const g = new Graphics().rect(0, 0, MAP.width * TILE, MAP.height * TILE).fill(0x5a3526);
    for (const i of this.state.ore) {
      g.rect((i % MAP.width) * TILE, Math.floor(i / MAP.width) * TILE, TILE, TILE);
    }
    g.fill(0x8a6a3a);
    for (let x = 0; x <= MAP.width; x++) g.moveTo(x * TILE, 0).lineTo(x * TILE, MAP.height * TILE);
    for (let y = 0; y <= MAP.height; y++) g.moveTo(0, y * TILE).lineTo(MAP.width * TILE, y * TILE);
    return g.stroke({ width: 1, color: 0x000000, alpha: 0.15 });
  }

  /** Pointer position in fractional tiles. */
  private tileAt(e: PointerEvent): { x: number; y: number } {
    const box = this.app.canvas.getBoundingClientRect();
    const scale = this.world.scale.x * TILE;
    return {
      x: (e.clientX - box.left - this.world.x) / scale,
      y: (e.clientY - box.top - this.world.y) / scale,
    };
  }

  private listen(): void {
    const canvas = this.app.canvas;
    canvas.addEventListener('pointermove', (e) => {
      this.pointer = this.tileAt(e);
      this.byKeyboard = false;
    });
    canvas.addEventListener('pointerleave', () => { if (!this.byKeyboard) this.pointer = null; });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const p = this.tileAt(e);
      this.choose(p);
    });
    this.host.addEventListener('keydown', (e) => {
      const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (e.ctrlKey || e.altKey || e.metaKey || !(move || e.key === 'Enter')) return;
      e.preventDefault();
      const p = this.showMarker();
      if (move) {
        this.pointer = {
          x: Math.max(0.5, Math.min(MAP.width - 0.5, p.x + move[0]!)),
          y: Math.max(0.5, Math.min(MAP.height - 0.5, p.y + move[1]!)),
        };
      } else this.choose(p);
    });
    this.host.addEventListener('blur', () => {
      if (this.byKeyboard) this.pointer = null;
      this.byKeyboard = false;
    });
  }

  private choose(p: Vec): void {
    if (this.placing) {
      const at = siteAt(p);
      this.handlers.onPlace(at.x, at.y);
    } else this.handlers.onSelect(this.pick(p.x, p.y));
  }

  /** Bring the keyboard marker up where the pointer was, or mid-map, on a tile centre. */
  private showMarker(): Vec {
    this.byKeyboard = true;
    const p = this.pointer ?? { x: MAP.width / 2, y: MAP.height / 2 };
    this.pointer = { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 };
    return this.pointer;
  }

  /** Hand the arrow keys to the map. */
  focus(): void {
    this.host.focus();
    this.showMarker();
  }

  get usingKeyboard(): boolean { return this.byKeyboard; }

  private pick(x: number, y: number): Selection {
    const b = this.state.buildings.find(
      (o) => x >= o.x && y >= o.y && x < o.x + BUILDING_SIZE && y < o.y + BUILDING_SIZE,
    );
    let best: Selection = null;
    let nearest = b ? REACH.inside : REACH.open;
    for (const [id, p] of this.shown) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < nearest) {
        nearest = d;
        best = { kind: 'colonist', id };
      }
    }
    if (best) return best;
    return b ? { kind: 'building', id: b.id } : null;
  }

  /** Tile the pointer is over, or null when it is off the map area. */
  get pointed(): Vec | null { return this.pointer; }

  /** What a click would select now. */
  get hovered(): Selection {
    return this.pointer && !this.placing ? this.pick(this.pointer.x, this.pointer.y) : null;
  }

  /** Position within the map element of a point given in tiles. */
  toScreen(p: Vec): Vec {
    const scale = this.world.scale.x * TILE;
    return { x: this.world.x + p.x * scale, y: this.world.y + p.y * scale };
  }

  render(seconds: number): void {
    const { width, height } = this.app.screen;
    const scale = Math.min(width / (MAP.width * TILE), height / (MAP.height * TILE));
    this.world.scale.set(scale);
    this.world.position.set((width - MAP.width * TILE * scale) / 2, (height - MAP.height * TILE * scale) / 2);

    const cursor = this.placing ? 'crosshair' : this.hovered ? 'pointer' : 'default';
    if (this.app.canvas.style.cursor !== cursor) this.app.canvas.style.cursor = cursor;

    this.drawRoads();
    this.drawTraffic();
    this.drawBuildings();
    this.drawPeople(seconds);
    this.drawGhost();
    this.app.render();
  }

  private drawRoads(): void {
    const g = this.roads.clear();
    const paved = new Set(this.state.roads);
    const at = (i: number) => ({ x: tileCentre(i).x * TILE, y: tileCentre(i).y * TILE });
    for (const i of paved) {
      const from = at(i);
      for (const n of neighbours(i)) {
        if (n < i || !paved.has(n)) continue;
        const to = at(n);
        g.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({ width: 11, color: 0xa39a90, cap: 'round' });
      }
      g.circle(from.x, from.y, 5.5).fill(0xa39a90);
    }
    for (const i of this.state.roadworks?.tiles ?? []) {
      const p = at(i);
      g.rect(p.x - 7, p.y - 7, 14, 14).stroke({ width: 2, color: 0xffc07a });
    }
  }

  /** Overlay reaching full strength at three times the traffic that justifies a road. */
  private drawTraffic(): void {
    const g = this.traffic.clear();
    if (!this.showTraffic) return;
    this.state.traffic.forEach((trips, i) => {
      if (trips < 0.5) return;
      const alpha = Math.min(0.75, 0.1 + (0.65 * trips) / (ROADS.minTrips * 3));
      g.rect((i % MAP.width) * TILE, Math.floor(i / MAP.width) * TILE, TILE, TILE).fill({ color: 0x4db5ff, alpha });
    });
  }

  private drawBuildings(): void {
    const g = this.buildingShapes.clear();
    const size = BUILDING_SIZE * TILE;
    const live = new Set<number>();
    const hovered = this.hovered;
    for (const b of this.state.buildings) {
      live.add(b.id);
      const x = b.x * TILE;
      const y = b.y * TILE;
      const selected = this.selection?.kind === 'building' && this.selection.id === b.id;
      g.roundRect(x + 2, y + 2, size - 4, size - 4, 5)
        .fill({ color: COLOURS[b.type], alpha: b.status === 'active' ? 1 : b.status === 'building' ? 0.3 : 0.1 })
        .stroke({ width: selected ? 3 : 1.5, color: selected ? 0xffffff : COLOURS[b.type] });
      if (hovered?.kind === 'building' && hovered.id === b.id && !selected) {
        g.roundRect(x + 2, y + 2, size - 4, size - 4, 5).stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
      }
      if (b.id === this.highlight) {
        g.roundRect(x - 3, y - 3, size + 6, size + 6, 8).stroke({ width: 3, color: 0xffc07a });
      }
      if (b.status === 'awaiting') this.drawHourglass(g, x + size / 2, y + size / 2 + 4);
      if (b.status === 'building') {
        if (committed(this.state, b.id, 'work') === 0) this.drawWarning(g, x + size - 12, y + 12);
        const done = Math.min(1, b.labourDone / BUILDINGS[b.type].labour);
        g.rect(x + 6, y + size - 10, size - 12, 4).fill(0x000000);
        if (done > 0) g.rect(x + 6, y + size - 10, (size - 12) * done, 4).fill(0xffc07a);
      }
      this.label(b);
    }
    for (const [id, text] of this.labels) {
      if (live.has(id)) continue;
      text.destroy();
      this.labels.delete(id);
    }
  }

  /** Waiting for minerals. */
  private drawHourglass(g: Graphics, x: number, y: number): void {
    g.poly([x - 7, y - 9, x + 7, y - 9, x, y]).fill(0xffd28a);
    g.poly([x - 7, y + 9, x + 7, y + 9, x, y]).fill(0xffd28a);
  }

  /** Has minerals but no builders. */
  private drawWarning(g: Graphics, x: number, y: number): void {
    g.circle(x, y, 8).fill(0xffd28a);
    g.rect(x - 1.25, y - 5, 2.5, 6).fill(0x201510);
    g.rect(x - 1.25, y + 2.5, 2.5, 2.5).fill(0x201510);
  }

  private label(b: Building): void {
    if (this.labels.has(b.id)) return;
    const text = new Text({
      text: LETTERS[b.type],
      style: { fontFamily: 'system-ui, sans-serif', fontSize: 15, fontWeight: '700', fill: 0xffffff },
    });
    text.position.set(b.x * TILE + 7, b.y * TILE + 5);
    this.buildingLayer.addChild(text);
    this.labels.set(b.id, text);
  }

  private drawPeople(seconds: number): void {
    const g = this.people.clear();
    const ease = 1 - Math.exp(-seconds * 12);
    const present = new Map<string, number>();
    const hovered = this.hovered;
    for (const c of this.state.colonists) {
      // Colonists sharing a building would coincide, so fan them out in a ring.
      const place = c.phase === 'act' && c.plan ? `${c.x},${c.y}` : null;
      const n = place ? (present.get(place) ?? 0) : 0;
      if (place) present.set(place, n + 1);
      const tx = c.x + (place ? Math.cos(n * 1.05) * 0.6 : 0);
      const ty = c.y + (place ? Math.sin(n * 1.05) * 0.6 : 0);

      const p = this.shown.get(c.id) ?? { x: tx, y: ty };
      p.x += (tx - p.x) * ease;
      p.y += (ty - p.y) * ease;
      this.shown.set(c.id, p);

      const colour = c.happiness >= 65 ? 0xf4f1e8 : c.happiness >= 45 ? 0xffd166 : 0xff5c4d;
      const selected = this.selection?.kind === 'colonist' && this.selection.id === c.id;
      const [cx, cy, r] = [p.x * TILE, p.y * TILE, selected ? 7 : 4.5];
      // Shape repeats what colour says: circle content, square uneasy, triangle unhappy.
      if (c.happiness >= 65) g.circle(cx, cy, r);
      else if (c.happiness >= 45) g.rect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
      else g.poly([cx, cy - r * 1.25, cx + r * 1.15, cy + r * 0.85, cx - r * 1.15, cy + r * 0.85]);
      g.fill(colour)
        .stroke({ width: selected ? 2.5 : 1, color: selected ? 0x2f7bff : 0x201510 });
      if (hovered?.kind === 'colonist' && hovered.id === c.id && !selected) {
        g.circle(p.x * TILE, p.y * TILE, 8).stroke({ width: 2, color: 0xffffff });
      }
    }
  }

  private drawGhost(): void {
    const g = this.ghost.clear();
    if (!this.pointer) return;
    if (!this.placing) {
      if (this.byKeyboard) {
        const [tx, ty] = [Math.floor(this.pointer.x) * TILE, Math.floor(this.pointer.y) * TILE];
        g.rect(tx, ty, TILE, TILE).stroke({ width: 2, color: 0xffc07a });
      }
      return;
    }
    const { x, y } = siteAt(this.pointer);
    const ok = canPlace(this.state, this.placing, x, y).ok;
    g.rect(x * TILE, y * TILE, BUILDING_SIZE * TILE, BUILDING_SIZE * TILE)
      .fill({ color: ok ? 0x9be27a : 0xff4d3d, alpha: 0.45 });
  }
}
