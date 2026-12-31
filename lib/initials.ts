/** The masthead bubble's one or two characters: the first of a display name's first and last words, else the first two of
 *  the email. Whole characters, never half of an emoji; a name with no letter in it gives way to the email. */
export function bubbleInitials(displayName: string | undefined, email: string | undefined): string {
  const name = displayName?.trim() ?? "";
  if (!name) return email?.slice(0, 2).toUpperCase() || "??";
  if (!/\p{L}/u.test(name)) return email?.slice(0, 1).toUpperCase() || "??";
  const words = name.split(/\s+/);
  const picked = words.length > 1 ? [words[0], words[words.length - 1]] : [words[0]];
  return picked.map(firstCharacter).join("").toUpperCase();
}

function firstCharacter(word: string): string {
  const [first] = new Intl.Segmenter("en", { granularity: "grapheme" }).segment(word);
  return first?.segment ?? "";
}
