/** "1 game", "24 games": a count with its word. Pass the plural when it is not just an added "s". */
export const counted = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
