import { useTwoClicks } from '@jackofsome/kit';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { Item } from '../engine/types.ts';
import css from '../pdf-sign.module.css';
import type { Size } from './place.ts';

interface Options {
  /** The item that is chosen, as the history has it. */
  chosen: Item | undefined;
  /** What comes of that on its page. */
  place: (item: Item) => Item;
  /** The page under the pointer, and the place on it in points. */
  locate: (event: globalThis.PointerEvent) => { page: number; x: number; y: number };
  /** How large the item is on a page. */
  sizeOn: (item: Item, page: number) => Size;
  /** Where it is by now. Nothing of that counts before it is put down. */
  onHold: (item: Item | null) => void;
  onPut: (item: Item) => void;
  onFocus: (id: string) => void;
}

/**
 * Moves an item for whoever cannot hold a button down while they move. After a press on "Move" its middle goes along with
 * the pointer, and the next press on any of the pages puts it there.
 */
export function useMoving({ chosen, place, locate, sizeOn, onHold, onPut, onFocus }: Options) {
  /** What has pressed the button, as long as the item is on its way. */
  const [by, setBy] = useState<string | null>(null);
  const now = useRef<Item | null>(null);
  const [last, setLast] = useState<{ id: string; isPut: boolean } | null>(null);
  const hold = (item: Item | null) => {
    now.current = item;
    onHold(item);
  };
  const { press, lift } = useTwoClicks<[item?: Item]>({
    // A finger can still scroll to where it is to go.
    rests: () => true,
    // Whatever else changes the item meanwhile, it is done with this.
    waits: (item) => item !== undefined && item === chosen,
    isNothing: () => now.current === null,
    onWait(by) {
      if (by) hold(null);
      setBy(by);
    },
    begin() {},
    move(event) {
      if (!chosen) return;
      const { page, x, y } = locate(event);
      const item = place(chosen);
      const { width, height } = sizeOn(item, page);
      hold({ ...item, page, x: x - width / 2, y: y - height / 2 });
    },
    end() {
      const item = now.current!;
      hold(null);
      onPut(item);
      setLast({ id: item.id, isPut: true });
    },
    drop() {
      hold(null);
      if (chosen) setLast({ id: chosen.id, isPut: false });
    },
  }, { zooms: true });
  // On another page it is another element, and while it was seen there, its own one was hidden. Whoever has pressed
  // something else instead of a place goes on there.
  useEffect(() => {
    if (last && (last.isPut || document.activeElement === document.body)) onFocus(last.id);
  }, [last]);

  return {
    by,
    lift: (event: MouseEvent) => lift(event, chosen),
    /** For what holds all the pages. Nothing that lies there hears of the press: no field opens, and no tool puts anything there. */
    onPointerDownCapture(event: PointerEvent): void {
      if (!by || (event.target as Element).closest(`.${css.itemTools}`)) return;
      event.stopPropagation();
      press(event);
    },
  };
}
