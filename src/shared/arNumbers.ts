// Numbers on the public pages: Latin digits (0-9), like the rest of the site.

/** «1319»: the site writes every number with Latin digits. */
export const arNum = (n: number) => String(n);

/** «أكثر من 1300»: rounded down to a round number, for headlines. */
export const moreThan = (n: number) => {
  const step = n >= 500 ? 100 : n >= 100 ? 10 : 1;
  const round = Math.floor(n / step) * step;
  return round === n ? arNum(n) : `أكثر من ${arNum(round)}`;
};
