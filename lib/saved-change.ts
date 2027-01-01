// A favorite or a layout saved on one page makes the copies the router keeps for Back out of date: it hands those back
// as they were, however long ago. Every such save is noted here from its start, and components/refresh-on-return.tsx
// reads the next page reached by Back (or Forward) again, once no save is still on its way. Not at once, which would
// move the list under the finger that saved it.

let pending = 0;
let saved = false;
let left = false;
const listeners = new Set<() => void>();

/** A save that other pages show is starting. Call what it returns when the save has ended, failed ones too: a save whose
 *  answer was lost may still have landed. */
export function startSave(): () => void {
  pending++;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    pending--;
    saved = true;
    if (rereadDue()) listeners.forEach((l) => l());
  };
}

/** On Back or Forward: true when the page shown may be from before a save. */
export function backAfterSave(): boolean {
  if (saved || pending > 0) left = true;
  return rereadDue();
}

/** On any change of page: one read while a save is on its way may be from before it. */
export function leaveMidSave() {
  if (pending > 0) left = true;
}

/** Still to be read again, by whichever page is on screen. */
export const rereadDue = (): boolean => left && pending === 0;

/** Calls back when the last save under way ends after the page changed. Returns the unsubscribe. */
export function onRereadDue(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Every kept copy was just dropped by a refresh. One that ran beside a save may have missed it, so that one stays due. */
export function rereadDone() {
  if (pending > 0) return;
  saved = false;
  left = false;
}
