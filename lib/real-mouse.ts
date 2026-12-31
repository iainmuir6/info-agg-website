/** Whether the reader has a real mouse. A phone tap sends `mouseenter` too and often never the leave, so anything that
 *  opens on hover would stay open. */
export const hasRealMouse = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
