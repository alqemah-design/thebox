// Numbers written the way the site writes them (Arabic digits), for the public pages.

/** «١٣١٩»: Arabic digits, as the rest of the site writes numbers. */
export const arNum = (n: number) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** «أكثر من ١٣٠٠»: rounded down to a round number, for headlines. */
export const moreThan = (n: number) => {
  const step = n >= 500 ? 100 : n >= 100 ? 10 : 1;
  const round = Math.floor(n / step) * step;
  return round === n ? arNum(n) : `أكثر من ${arNum(round)}`;
};
