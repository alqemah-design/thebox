// Shared pieces of the «tags» facts sections (cars, brands): an item is a few choices (a make, a
// body, a country…) plus a list of yes/no properties («tags»), some of which are only partly true
// («some»: a hybrid version exists, some years had a V8…). The answers are worked out from them.
// Each section also describes its fields (FieldSpec) so the admin panel can show one form for both.

/** A form field in the admin panel. */
export interface FieldSpec {
  key: string;
  label: string;
  /** one choice, several choices, a year, or yes / partly / no for each of the section's tags. */
  kind: 'one' | 'many' | 'year' | 'tags';
  /** For one / many: id → shown name. */
  options?: Record<string, string>;
  optional?: boolean;
  help?: string;
}

/** A yes/no property of a section, with its question. */
export interface TagDef {
  label: string;
  q: string;
  variants: string[];
}

export const pickOne = <T extends string>(v: unknown, allowed: Record<T, unknown>): T | undefined => {
  const s = String(v ?? '').trim();
  return Object.prototype.hasOwnProperty.call(allowed, s) ? (s as T) : undefined;
};

export const pickMany = <T extends string>(v: unknown, allowed: Record<T, unknown>, max = 12): T[] =>
  [...new Set((Array.isArray(v) ? v : []).map((x) => pickOne<T>(x, allowed)).filter((x): x is T => !!x))].slice(0, max);

export const pickYear = (v: unknown, now = new Date()): number | undefined => {
  const n = Math.round(Number(v));
  return v !== undefined && v !== '' && v !== null && n >= 1800 && n <= now.getFullYear() + 1 ? n : undefined;
};

/** tags and some, cleaned: a tag in both is a yes. */
export function pickTags(r: Record<string, unknown>, tags: Record<string, TagDef>): { tags: string[]; some?: string[] } {
  const yes = pickMany(r.tags, tags, 60);
  const some = pickMany(r.some, tags, 60).filter((t) => !yes.includes(t));
  return { tags: yes, ...(some.length ? { some } : {}) };
}

export const checkedOf = (r: Record<string, unknown>) => (/^\d{4}-\d{2}$/.test(String(r.checked ?? '')) ? { checked: String(r.checked) } : {});

/** A collector of yes / partly answers (yes wins). */
export function answers() {
  const yes = new Set<string>();
  const sometimes = new Set<string>();
  return {
    yes: (a: string) => yes.add(a),
    some: (a: string) => sometimes.add(a),
    put: (a: string, v: 'yes' | 'sometimes' | 'no') => (v === 'yes' ? yes.add(a) : v === 'sometimes' ? sometimes.add(a) : undefined),
    done: () => {
      for (const a of yes) sometimes.delete(a);
      return { yes: [...yes], sometimes: [...sometimes] };
    },
  };
}
