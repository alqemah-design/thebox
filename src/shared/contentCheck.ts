// Checks a content pack before it is saved from the admin panel.
// Errors block saving (the game would misbehave); warnings are shown but allowed.
import { normalizeArabic } from './arabicNormalize';
import { sectionOf, type ContentPack } from './content';
import { CONTENT_SECTIONS, factSection } from './sections';
import type { Item, SectionId } from './types';
import { DEFAULT_AVATARS, truncate } from './sanitize';
import { countLabel } from './countLabel';

export interface ContentReport {
  errors: string[];
  warnings: string[];
}

export const MIN_ENABLED_ITEMS = 6;
export const MIN_ENABLED_QUESTIONS = 5;
export const MIN_AVATARS = 4;
const ID_RE = /^[a-z0-9_]{1,40}$/;

/**
 * Trim texts, drop empty aliases/variants and limit lengths, so stored content is always tidy.
 * `tidied`: a pack already tidied (the saved content); its very same objects are kept as they are,
 * so a save that changed one thing only tidies that thing.
 */
export function tidyContent(pack: ContentPack, tidied?: ContentPack): ContentPack {
  const done = new Set<object>(tidied ? [...tidied.attributes, ...tidied.items, ...tidied.questions] : []);
  const t = (s: unknown, max: number) => truncate(String(s ?? '').replace(/\s+/g, ' ').trim(), max);
  const list = (xs: unknown, max: number, each: number) =>
    [...new Set((Array.isArray(xs) ? xs : []).map((x) => t(x, each)).filter(Boolean))].slice(0, max);
  return {
    version: Number(pack.version) || 0,
    attributes: (pack.attributes ?? []).map((a) => done.has(a) ? a : ({ id: t(a.id, 40), label: t(a.label, 40), ...section(a) })),
    items: (pack.items ?? []).map((i): Item => {
      if (done.has(i)) return i;
      const base = { id: t(i.id, 40), name: t(i.name, 40), aliases: list(i.aliases, 20, 40), ...(i.hard ? { hard: true } : {}), ...(i.disabled ? { disabled: true } : {}) };
      // A footballer, an artist…: kept as facts, its answers worked out from them. Invalid facts are
      // dropped, and checkContent then reports the item.
      const def = factSection(i.section);
      if (def) {
        const facts = def.clean(i.facts);
        return facts ? def.item({ ...base, facts }) : { ...base, icon: def.icon, category: def.name, yes: [], sometimes: [], section: def.id };
      }
      return { ...base, icon: t(i.icon, 8), category: t(i.category, 30), yes: list(i.yes, 200, 40), sometimes: list(i.sometimes, 200, 40) };
    }),
    questions: (pack.questions ?? []).map((q) => done.has(q) ? q : ({
      id: t(q.id, 40),
      text: t(q.text, 120),
      attr: t(q.attr, 40),
      variants: list(q.variants, 60, 80),
      ...(q.disabled ? { disabled: true } : {}),
      ...section(q),
    })),
    avatars: list(pack.avatars, 40, 8),
    // Saved from the panel, which showed every built-in character: the ones left out were removed.
    knownAvatars: [...new Set([...list(pack.knownAvatars ?? [], 40, 8), ...DEFAULT_AVATARS])],
    ...(Number(pack.baseRevision) > 0 ? { baseRevision: Math.floor(Number(pack.baseRevision)) } : {}),
  };
}

const section = (x: { section?: unknown }) => (x.section && CONTENT_SECTIONS.includes(x.section as SectionId) && x.section !== 'general' ? { section: x.section as SectionId } : {});

export function checkContent(pack: ContentPack): ContentReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const attrIds = new Set<string>();

  for (const a of pack.attributes) {
    if (!ID_RE.test(a.id)) errors.push(`معرّف صفة غير صالح: «${a.id}»`);
    if (attrIds.has(a.id)) errors.push(`صفة مكررة: ${a.id}`);
    if (!a.label) errors.push(`الصفة ${a.id} بدون اسم مختصر`);
    attrIds.add(a.id);
  }

  const itemIds = new Set<string>();
  /** section|normalized name → the active item (id and name) that uses it */
  const nameOwner = new Map<string, { id: string; name: string }>();
  for (const i of pack.items) {
    if (!ID_RE.test(i.id)) errors.push(`معرّف شيء غير صالح: «${i.id}»`);
    if (itemIds.has(i.id)) errors.push(`شيء مكرر: ${i.id}`);
    itemIds.add(i.id);
    if (!i.name) errors.push(`الشيء ${i.id} بدون اسم`);
    const def = factSection(i.section);
    if (def && !def.clean(i.facts)) {
      errors.push(def.id === 'football' ? `اللاعب «${i.name}»: معلوماته ناقصة أو غير صحيحة (الميلاد والجنسية والمركز مطلوبة)` : `${def.one} «${i.name}»: معلوماته ناقصة أو غير صحيحة`);
    }
    if (!i.icon) errors.push(`«${i.name}» بدون أيقونة`);
    if (!i.category) errors.push(`«${i.name}» بدون تصنيف`);
    for (const a of [...i.yes, ...i.sometimes]) if (!attrIds.has(a)) errors.push(`«${i.name}» يستخدم صفة غير موجودة: ${a}`);
    const some = new Set(i.sometimes);
    for (const a of i.yes) if (some.has(a)) errors.push(`«${i.name}»: الصفة ${a} نعم وأحياناً في نفس الوقت`);
    if (i.disabled) continue;
    // Every name and alias must point to one active item of its section, or typing it would be ambiguous.
    for (const n of new Set([i.name, ...i.aliases].map(normalizeArabic).filter(Boolean))) {
      const key = `${sectionOf(i)}|${n}`;
      const owner = nameOwner.get(key);
      if (owner && owner.id !== i.id) errors.push(`الاسم «${n}» مستخدم في «${owner.name}» و«${i.name}»`);
      nameOwner.set(key, { id: i.id, name: i.name });
    }
  }

  const qIds = new Set<string>();
  const askedAttrs: Record<SectionId, Set<string>> = { general: new Set(), football: new Set(), artists: new Set(), cities: new Set(), cars: new Set(), brands: new Set(), free: new Set() };
  for (const q of pack.questions) {
    if (!ID_RE.test(q.id)) errors.push(`معرّف سؤال غير صالح: «${q.id}»`);
    if (qIds.has(q.id)) errors.push(`سؤال مكرر: ${q.id}`);
    qIds.add(q.id);
    if (!q.text) errors.push(`السؤال ${q.id} بدون نص`);
    if (!attrIds.has(q.attr)) errors.push(`السؤال «${q.text}» يشير لصفة غير موجودة: ${q.attr}`);
    if (!q.disabled) askedAttrs[sectionOf(q)].add(q.attr);
  }

  // The everyday section is the game's main content: it must stay playable.
  const general = pack.items.filter((i) => !i.disabled && sectionOf(i) === 'general');
  if (general.length < MIN_ENABLED_ITEMS) errors.push(`يجب أن يبقى مفعّلاً على الأقل ${countLabel(MIN_ENABLED_ITEMS, 'شيء')}`);
  if (askedAttrs.general.size < MIN_ENABLED_QUESTIONS) errors.push(`يجب أن يبقى مفعّلاً على الأقل ${countLabel(MIN_ENABLED_QUESTIONS, 'سؤال')}`);
  if (pack.avatars.length < MIN_AVATARS) errors.push(`يجب أن تبقى ${MIN_AVATARS} أيقونات لاعبين على الأقل`);

  for (const sec of CONTENT_SECTIONS) {
    const active = pack.items.filter((i) => !i.disabled && sectionOf(i) === sec);
    // Two active items with the same answers to every active question cannot be told apart.
    const seen = new Map<string, string>();
    const asked = [...askedAttrs[sec]];
    for (const i of active) {
      const yes = new Set(i.yes);
      const some = new Set(i.sometimes);
      const sig = asked.map((a) => (yes.has(a) ? 'y' : some.has(a) ? 's' : 'n')).join('');
      const other = seen.get(sig);
      if (other) warnings.push(`«${other}» و«${i.name}» لهما نفس الإجابات على كل الأسئلة، فلا يمكن التفريق بينهما`);
      seen.set(sig, i.name);
    }
    // (Facts sections have a question for every club, country…, most of them true for nobody yet.)
    if (factSection(sec)) continue;
    const anyYes = new Set(active.flatMap((i) => [...i.yes, ...i.sometimes]));
    for (const a of pack.attributes) {
      if (!askedAttrs[sec].has(a.id)) continue;
      if (!anyYes.has(a.id)) warnings.push(`لا يوجد أي شيء إجابته «نعم» على سؤال «${a.label}»`);
    }
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
