/** Room left of a chart's plot for its value labels: 10px monospace, about 6px a character, set 8px off the plot. */
export const AXIS_GAP = 8;
const CHAR = 6.1;
const MIN = 46;

/** As wide as the longest label needs, so a price over 1,000 keeps its first digit; never under the width short ones share. */
export const axisWidth = (labels: string[]): number =>
  Math.max(MIN, Math.ceil(Math.max(0, ...labels.map((l) => l.length)) * CHAR) + AXIS_GAP + 1);
