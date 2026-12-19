// Arabic text normalization so that different spellings of the same word compare equal.

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const PUNCT = /[?؟!.,،؛;:"'()\[\]{}\-_/\\]+/g;
const ARABIC_DIGITS = /[٠-٩]/g;

export function normalizeArabic(input: string): string {
  return input
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(ARABIC_DIGITS, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(PUNCT, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Filler words that carry no meaning for matching (already normalized). */
const STOPWORDS = new Set(
  [
    'هل', 'هو', 'هي', 'يكون', 'تكون', 'كان', 'شي', 'شيء', 'الشي', 'الشيء', 'عن', 'في', 'فيه', 'من', 'على', 'علي',
    'ممكن', 'انه', 'انها', 'اذا', 'يعني', 'ايش', 'وش', 'شو', 'اللي', 'الي', 'ذا', 'هذا', 'هذه', 'هاذا', 'او', 'و',
    'يوجد', 'موجود', 'له', 'لها', 'عنده', 'مصنوع', 'مصنوعه', 'ب', 'ما', 'يا', 'لو', 'سمحت', 'الصندوق', 'صندوق',
    // «هل اللاعب برازيلي؟» = «هل هو برازيلي؟» (football section)
    'اللاعب', 'لاعب',
  ].map(normalizeArabic),
);

const PREFIXES = ['بال', 'وال', 'فال', 'كال', 'لل', 'ال'];

function stripPrefix(token: string): string {
  for (const p of PREFIXES) {
    if (token.startsWith(p) && token.length - p.length >= 2) return token.slice(p.length);
  }
  return token;
}

/** Normalized meaningful tokens of a phrase. */
export function tokenize(input: string): string[] {
  return normalizeArabic(input)
    .split(' ')
    .filter((t) => t && !STOPWORDS.has(t))
    // A word is kept whole when its «prefix» leaves only a filler word: «بالاو» (Palau) is not «او».
    .map((t) => {
      const s = stripPrefix(t);
      return STOPWORDS.has(s) ? t : s;
    })
    .filter(Boolean);
}

// Rows reused between calls (this runs thousands of times for each typed question).
let rows = [new Int32Array(64), new Int32Array(64), new Int32Array(64)];

/** Optimal string alignment distance (Levenshtein + adjacent swaps). */
export function editDistance(a: string, b: string): number {
  // Three rolling rows (i-2, i-1, i) instead of the whole table.
  const n = b.length;
  if (rows[0].length < n + 1) rows = [0, 1, 2].map(() => new Int32Array(2 * (n + 1)));
  let [prev2, prev, cur] = rows;
  prev2.fill(0, 0, n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ai = a.charCodeAt(i - 1);
    const aPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    for (let j = 1; j <= n; j++) {
      const bj = b.charCodeAt(j - 1);
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === bj ? 0 : 1));
      if (i > 1 && j > 1 && ai === b.charCodeAt(j - 2) && aPrev === bj) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[n];
}

const bag = new Int16Array(0x10000);

/**
 * A quick lower bound of the edit distance: letters one text has more of than the other (each needs
 * at least one edit). Used to skip the full edit distance when it can't change a result.
 */
export function letterDistance(a: string, b: string): number {
  for (let i = 0; i < a.length; i++) bag[a.charCodeAt(i)]++;
  for (let i = 0; i < b.length; i++) bag[b.charCodeAt(i)]--;
  let more = 0;
  let fewer = 0;
  for (let i = 0; i < a.length; i++) {
    const c = a.charCodeAt(i);
    if (bag[c] > 0) more += bag[c];
    else if (bag[c] < 0) fewer -= bag[c];
    bag[c] = 0;
  }
  for (let i = 0; i < b.length; i++) {
    const c = b.charCodeAt(i);
    if (bag[c] < 0) fewer -= bag[c];
    bag[c] = 0;
  }
  return Math.max(more, fewer);
}

/** Similarity of two normalized strings in [0, 1]. */
export function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  return 1 - editDistance(a, b) / Math.max(a.length, b.length);
}

/** Similarity of two single tokens, tolerant to small typos and suffixes. */
export function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  // Both rules below need 3 letters, and the similarity can't beat shorter/longer: skip the
  // edit distance when it can't reach 0.7 (same results, much less work).
  if (shorter.length < 3) return 0;
  if (longer.startsWith(shorter) && longer.length - shorter.length <= 2) return 0.85;
  if (shorter.length / longer.length < 0.7) return 0;
  const sim = stringSimilarity(a, b);
  if (shorter.length >= 3 && sim >= 0.7) return sim;
  return 0;
}

/** Dice-like overlap between two token lists, using fuzzy token similarity (or `sim`, e.g. cached). */
export function tokenOverlap(a: string[], b: string[], sim: (x: string, y: string) => number = tokenSimilarity): number {
  if (!a.length || !b.length) return 0;
  // Each token of b can be matched once (plain loops and a bit mask: this runs for every wording).
  const used: boolean[] = b.length > 31 ? new Array(b.length).fill(false) : [];
  let mask = 0;
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    let best = 0;
    let bestIdx = -1;
    for (let j = 0; j < b.length; j++) {
      if (b.length > 31 ? used[j] : mask & (1 << j)) continue;
      const s = sim(a[i], b[j]);
      if (s > best) {
        best = s;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0) {
      if (b.length > 31) used[bestIdx] = true;
      else mask |= 1 << bestIdx;
    }
    total += best;
  }
  return (2 * total) / (a.length + b.length);
}
