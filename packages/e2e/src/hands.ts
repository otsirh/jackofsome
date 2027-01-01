import type { CDPSession } from '@playwright/test';
import type { Place } from './site.ts';

type Point = { x: number; y: number };

/** Everything that is on the glass at the same time: a pen or a mouse that writes, and beside it the palm or a finger. See `site.hands()`. */
export class Hands {
  private down = 0;

  constructor(private readonly browser: CDPSession, private readonly onGlass: (place: Place) => Point) {}

  /** Where the fingers are from now on. Without a place all of them are lifted: Chromium has no way to lift only one of two. */
  async fingers(...places: Place[]): Promise<void> {
    await this.touch(places.length === 0 ? 'touchEnd' : places.length > this.down ? 'touchStart' : 'touchMove', places);
  }

  /** The system takes the fingers away from the page, as it does once it has found out that they are a palm. */
  async takeFingersBack(): Promise<void> {
    await this.touch('touchCancel', []);
  }

  /** Writes through these places. `beside` is what else happens on the glass, before each of them: step 0 comes before the press. */
  async write(tool: 'pen' | 'mouse', places: Place[], beside: (step: number) => Promise<void> = async () => {}): Promise<void> {
    for (const [step, place] of places.entries()) {
      await beside(step);
      // A mouse has to get there first. A pen comes from above.
      if (step > 0 || tool === 'mouse') await this.tell(tool, 'mouseMoved', place, step === 0 ? 0 : 1);
      if (step === 0) await this.tell(tool, 'mousePressed', place, 1);
    }
    await this.tell(tool, 'mouseReleased', places.at(-1)!, 0);
  }

  /** A stroke of the pen that is so quick, on a phone that is so busy, that the page hears only of its two ends. */
  async flick(from: Place, to: Place): Promise<void> {
    await this.tell('pen', 'mousePressed', from, 1);
    await this.tell('pen', 'mouseReleased', to, 0);
  }

  private async tell(tool: 'pen' | 'mouse', type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', place: Place, buttons: number): Promise<void> {
    const button = type === 'mouseMoved' ? { button: 'none', clickCount: 0 } as const : { button: 'left', clickCount: 1 } as const;
    await this.browser.send('Input.dispatchMouseEvent', { type, buttons, ...button, ...this.onGlass(place), pointerType: tool });
  }

  private async touch(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', places: Place[]): Promise<void> {
    this.down = places.length;
    await this.browser.send('Input.dispatchTouchEvent', { type, touchPoints: places.map((place, id) => ({ ...this.onGlass(place), id })) });
  }
}

/** What a palm that lies in this place does while the pen writes, for `write()`. The line has to have more than 14 places. */
export type Palm = (hands: Hands, at: Place) => (step: number) => Promise<void>;

export const PALMS = {
  'comes down, slips and is lifted': (hands, [x, y]) => async (step) => {
    if (step >= 6 && step < 14) await hands.fingers([x + step, y - step]);
    if (step === 14) await hands.fingers();
  },
  'was there first, and stays a while': (hands, [x, y]) => async (step) => {
    if (step === 0) for (const slip of [0, 6, 12, 18]) await hands.fingers([x - slip, y]);
    if (step === 14) await hands.fingers();
  },
  'was there first, and the system takes it back': (hands, [x, y]) => async (step) => {
    if (step > 0) return;
    for (const slip of [0, 6, 12, 18]) await hands.fingers([x - slip, y]);
    await hands.takeFingersBack();
  },
} satisfies Record<string, Palm>;
