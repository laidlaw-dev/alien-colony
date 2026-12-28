import { IMMIGRATION } from '../sim/config.ts';
import { el } from './dom.ts';

const swatch = (colour: string, text: string, shape = '') =>
  el('li', {}, Object.assign(el('i', { className: `swatch ${shape}` }), { style: `background:${colour}` }), text);

/** The introduction, shown before time starts and again whenever the player asks for help. */
export class Intro {
  private readonly dialog: HTMLDialogElement;
  private readonly go = el('button', { className: 'primary', autofocus: true });
  private readonly stay = el('button', { textContent: 'Look around first' });
  private started = false;

  /** `onClose` is told whether time should run. */
  constructor(onClose: (run: boolean) => void) {
    const heading = el('h1', { id: 'intro-title', textContent: 'Alien Colony' });
    this.dialog = el('dialog', { id: 'intro' },
      heading,
      el('p', { textContent: 'Grow a small settlement. There is no final goal: keep people fed, breathing and content, and more will come.' }),
      el('h2', { textContent: 'You influence, they decide' }),
      el('p', { textContent: 'You place buildings and set wages and prices. You cannot give orders. Colonists choose for themselves whether to work, eat, rest or relax.' }),
      el('ul', {},
        el('li', { textContent: 'Nobody taking a job? Raise its wage. Colonists with plenty of savings are harder to tempt.' }),
        el('li', { textContent: 'Wages come from the treasury. Selling meals and entertainment refills it.' }),
        el('li', { textContent: 'Buildings need minerals, then builders. They are supplied in the order you place them.' }),
        el('li', { textContent: `Newcomers need a free bed, a vacant job, reserves of food and oxygen, and happiness of ${IMMIGRATION.minHappiness} or more.` })),
      el('h2', { textContent: 'On the map' }),
      el('ul', { className: 'legend' },
        swatch('#6f9fd8', 'H: habitation, a place to live and rest'),
        swatch('#69a84f', 'F: farm, grows and sells food'),
        swatch('#58c4c0', 'O₂: generator, makes oxygen'),
        swatch('#b08a5b', 'M: mine, digs minerals'),
        swatch('#c672b8', 'E: entertainment, restores leisure'),
        swatch('#8a6a3a', 'Ore: mines must be placed on it'),
        el('li', { textContent: 'Hourglass: site waiting for minerals' }),
        el('li', { textContent: '! on a site: no builders' }),
        swatch('#f4f1e8', 'Circle: content colonist', 'round'),
        swatch('#ffd166', 'Square: uneasy colonist', 'small'),
        swatch('#ff5c4d', 'Triangle: unhappy colonist', 'triangle')),
      el('p', { textContent: 'Problems appear in the row under the top bar, with their causes. Click one to go to the control that matters.' }),
      el('p', { textContent: 'Keys: Space pauses; 1, 2 and 3 set the speed; H, F, O, M and E choose a building. Arrow keys and Enter place it, or select what is on the map. Esc cancels.' }),
      el('div', { className: 'choices' }, this.stay, this.go));
    this.dialog.setAttribute('aria-labelledby', heading.id);
    this.go.onclick = () => this.dialog.close('run');
    this.stay.onclick = () => this.dialog.close('');
    this.dialog.addEventListener('close', () => {
      const run = this.dialog.returnValue === 'run';
      this.started ||= run;
      onClose(run);
    });
    document.body.append(this.dialog);
  }

  get open(): boolean { return this.dialog.open; }

  show(): void {
    if (this.dialog.open) return;
    this.go.textContent = this.started ? 'Back to the game' : 'Start the colony';
    this.stay.hidden = this.started;
    this.dialog.returnValue = '';
    this.dialog.showModal();
  }
}
