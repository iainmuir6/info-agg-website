/** A 44px-tall tap area on a phone for a control that looks smaller: an invisible inset over it (CollapsibleCard's fold
 *  button is the pattern). The control must be positioned (`relative` or `absolute`) and its neighbors spaced so no two
 *  areas overlap. TAP_Y leaves the width to the caller; TAP is 44px square, centered. */
export const TAP_Y =
  "before:absolute before:top-1/2 before:h-11 before:-translate-y-1/2 before:content-[''] sm:before:hidden";
export const TAP = `${TAP_Y} before:left-1/2 before:w-11 before:-translate-x-1/2`;
