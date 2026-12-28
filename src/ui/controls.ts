import { el } from './dom.ts';

const HOLD_DELAY = 400;
const HOLD_INTERVAL = 90;

export interface Stepper {
  root: HTMLElement;
  input: HTMLInputElement;
  /** Show the current value, unless the player is typing. */
  show(): void;
}

/** A number the player can type, step with − and +, or step quickly by holding a button. */
export function stepper(o: {
  label: string; min: number; max: number; step: number; digits: number;
  get(): number; set(value: number): void;
}): Stepper {
  const format = () => o.get().toFixed(o.digits);
  const apply = (value: number) => {
    const rounded = Math.round(value / o.step) * o.step;
    o.set(Math.max(o.min, Math.min(o.max, rounded)));
    input.value = format();
  };
  const input = el('input', {
    type: 'number', min: String(o.min), max: String(o.max), step: String(o.step),
    value: format(), ariaLabel: o.label,
    // An emptied field means "never mind", not zero.
    onchange: () => (input.value === '' ? void (input.value = format()) : apply(Number(input.value))),
    onfocus: () => input.select(),
    onblur: () => { if (input.value === '') input.value = format(); },
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    input.value = format();
    input.select();
  });
  // Scrolling past a focused number field would otherwise change it.
  input.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });

  const button = (text: string, verb: string, direction: number) => {
    let timer = 0;
    const once = () => apply(o.get() + direction * o.step);
    const repeat = () => { once(); timer = window.setTimeout(repeat, HOLD_INTERVAL); };
    const stop = () => clearTimeout(timer);
    const b = el('button', { textContent: text, ariaLabel: `${verb} ${o.label}` });
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      // Commit anything being typed before stepping from it.
      if (document.activeElement === input) input.blur();
      stop();
      once();
      timer = window.setTimeout(repeat, HOLD_DELAY);
      addEventListener('pointerup', stop, { once: true });
      addEventListener('pointercancel', stop, { once: true });
      addEventListener('blur', stop, { once: true });
    });
    b.addEventListener('pointerleave', stop);
    // Keyboard and assistive technology clicks have no preceding pointer press.
    b.addEventListener('click', (e) => { if (e.detail === 0) once(); });
    return b;
  };
  return {
    root: el('div', { className: 'stepper' }, button('−', 'Lower', -1), input, button('+', 'Raise', 1)),
    input,
    show() { if (document.activeElement !== input && input.value !== format()) input.value = format(); },
  };
}
