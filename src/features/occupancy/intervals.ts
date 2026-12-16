/** Half-open [start, end) in epoch milliseconds. */
export type Interval = readonly [start: number, end: number];

/** The same time covered by `list`, as sorted intervals that do not touch. */
export const merge = (list: Interval[]): Interval[] => {
  const merged: [number, number][] = [];
  for (const [start, end] of [...list].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
};

const without = ([start, end]: Interval, [from, to]: Interval): Interval[] => {
  if (to <= start || from >= end) {
    return [[start, end]];
  }
  const before: Interval[] = from > start ? [[start, from]] : [];
  const after: Interval[] = to < end ? [[to, end]] : [];
  return [...before, ...after];
};

export const subtract = (base: Interval[], holes: Interval[]): Interval[] =>
  holes.reduce((rest, hole) => rest.flatMap((interval) => without(interval, hole)), base);

export const lengthOf = (list: Interval[]) => list.reduce((total, [start, end]) => total + end - start, 0);

/** How much of `list` lies inside `within`. Both must be merged. */
export const coveredLength = (within: Interval[], list: Interval[]) => lengthOf(within) - lengthOf(subtract(within, list));
