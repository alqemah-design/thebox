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
    .map(stripPrefix)
    .filter((t) => t && !STOPWORDS.has(t));
}

/** Optimal string alignment distance (Levenshtein + adjacent swaps). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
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
  if (shorter.length >= 3 && longer.startsWith(shorter) && longer.length - shorter.length <= 2) return 0.85;
  const sim = stringSimilarity(a, b);
  if (shorter.length >= 3 && sim >= 0.7) return sim;
  return 0;
}

/** Dice-like overlap between two token lists, using fuzzy token similarity. */
export function tokenOverlap(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const used = new Set<number>();
  let total = 0;
  for (const ta of a) {
    let best = 0;
    let bestIdx = -1;
    b.forEach((tb, idx) => {
      if (used.has(idx)) return;
      const s = tokenSimilarity(ta, tb);
      if (s > best) {
        best = s;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) used.add(bestIdx);
    total += best;
  }
  return (2 * total) / (a.length + b.length);
}
