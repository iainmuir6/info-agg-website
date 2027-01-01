/** "1 game", "1,240 games": a count with its word. Pass the plural when it is not just an added "s". */
export const counted = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
