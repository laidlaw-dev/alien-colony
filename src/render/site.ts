import { BUILDING_SIZE, MAP } from '../sim/config.ts';
import type { Vec } from '../sim/types.ts';

/** Top-left tile of a building centred on the pointer, kept on the map while the pointer is. */
export function siteAt(p: Vec): Vec {
  const fit = (v: number, size: number) => {
    const start = Math.round(v - BUILDING_SIZE / 2);
    return v >= 0 && v <= size ? Math.max(0, Math.min(size - BUILDING_SIZE, start)) : start;
  };
  return { x: fit(p.x, MAP.width), y: fit(p.y, MAP.height) };
}
