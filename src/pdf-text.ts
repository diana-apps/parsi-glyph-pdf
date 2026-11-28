import createBidi from 'bidi-js';

const bidi = createBidi();

// Poppler reads marked replacement text in visual order and uses direction marks at run boundaries.
export function textForActualText(text: string, pageRtl: boolean): string {
  const chars = Array.from(text);
  const direction = (char: string) => {
    const type = bidi.getBidiCharTypeName(char);
    if (type === 'R' || type === 'AL') return 'rtl';
    if (type === 'L' || type === 'EN' || type === 'AN') return 'ltr';
    return undefined;
  };
  const directions = chars.map(direction);
  let before: 'rtl' | 'ltr' | undefined;
  let after: typeof before;
  const nextDirection: (typeof before)[] = new Array(chars.length);
  for (let index = chars.length - 1; index >= 0; index--) {
    nextDirection[index] = after;
    after = directions[index] ?? after;
  }

  const runs: { rtl: boolean; chars: string[] }[] = [];
  const paragraph = pageRtl ? 'rtl' : 'ltr';
  for (const [index, char] of chars.entries()) {
    const strong = directions[index];
    const after = nextDirection[index];
    const resolved = strong ?? (/^\p{M}$/u.test(char) ? before : before === after ? before : undefined);
    const rtl = (resolved ?? paragraph) === 'rtl' && (pageRtl || !/[\p{P}\p{S}]/u.test(char));
    const previous = runs[runs.length - 1];
    if (!previous || previous.rtl !== rtl) runs.push({ rtl, chars: [char] });
    else previous.chars.push(char);
    before = strong ?? before;
  }

  if (pageRtl) runs.reverse();
  return runs.map(run => {
    if (!run.rtl) {
      const value = run.chars.join('');
      return pageRtl && runs.length > 1 ? `\u200f${value}\u200f` : value;
    }
    const reversed = run.chars.reverse();
    return pageRtl
      ? reversed.map(char => /[\p{P}\p{S}]/u.test(char) ? `\u200f${char}\u200f` : char).join('')
      : `\u200f${reversed.join('')}\u200e`;
  }).join('');
}
