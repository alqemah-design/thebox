// Checks a content pack before it is saved from the admin panel.
// Errors block saving (the game would misbehave); warnings are shown but allowed.
import { normalizeArabic } from './arabicNormalize';
import { answerFor, type ContentPack } from './content';
import { truncate } from './sanitize';

export interface ContentReport {
  errors: string[];
  warnings: string[];
}

export const MIN_ENABLED_ITEMS = 6;
export const MIN_ENABLED_QUESTIONS = 5;
export const MIN_AVATARS = 4;
const ID_RE = /^[a-z0-9_]{1,40}$/;

/** Trim texts, drop empty aliases/variants and limit lengths, so stored content is always tidy. */
export function tidyContent(pack: ContentPack): ContentPack {
  const t = (s: unknown, max: number) => truncate(String(s ?? '').replace(/\s+/g, ' ').trim(), max);
  const list = (xs: unknown, max: number, each: number) =>
    [...new Set((Array.isArray(xs) ? xs : []).map((x) => t(x, each)).filter(Boolean))].slice(0, max);
  return {
    version: Number(pack.version) || 0,
    attributes: (pack.attributes ?? []).map((a) => ({ id: t(a.id, 40), label: t(a.label, 30) })),
    items: (pack.items ?? []).map((i) => ({
      id: t(i.id, 40),
      name: t(i.name, 40),
      aliases: list(i.aliases, 20, 40),
      icon: t(i.icon, 8),
      category: t(i.category, 30),
      yes: list(i.yes, 200, 40),
      sometimes: list(i.sometimes, 200, 40),
      ...(i.hard ? { hard: true } : {}),
      ...(i.disabled ? { disabled: true } : {}),
    })),
    questions: (pack.questions ?? []).map((q) => ({
      id: t(q.id, 40),
      text: t(q.text, 120),
      attr: t(q.attr, 40),
      variants: list(q.variants, 40, 80),
      ...(q.disabled ? { disabled: true } : {}),
    })),
    avatars: list(pack.avatars, 40, 8),
    ...(Number(pack.baseRevision) > 0 ? { baseRevision: Math.floor(Number(pack.baseRevision)) } : {}),
  };
}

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
  /** normalized name → the active item (id and name) that uses it */
  const nameOwner = new Map<string, { id: string; name: string }>();
  for (const i of pack.items) {
    if (!ID_RE.test(i.id)) errors.push(`معرّف شيء غير صالح: «${i.id}»`);
    if (itemIds.has(i.id)) errors.push(`شيء مكرر: ${i.id}`);
    itemIds.add(i.id);
    if (!i.name) errors.push(`الشيء ${i.id} بدون اسم`);
    if (!i.icon) errors.push(`«${i.name}» بدون أيقونة`);
    if (!i.category) errors.push(`«${i.name}» بدون تصنيف`);
    for (const a of [...i.yes, ...i.sometimes]) if (!attrIds.has(a)) errors.push(`«${i.name}» يستخدم صفة غير موجودة: ${a}`);
    for (const a of i.yes) if (i.sometimes.includes(a)) errors.push(`«${i.name}»: الصفة ${a} نعم وأحياناً في نفس الوقت`);
    if (i.disabled) continue;
    // Every name and alias must point to one active item, or typing it would be ambiguous.
    for (const n of new Set([i.name, ...i.aliases].map(normalizeArabic).filter(Boolean))) {
      const owner = nameOwner.get(n);
      if (owner && owner.id !== i.id) errors.push(`الاسم «${n}» مستخدم في «${owner.name}» و«${i.name}»`);
      nameOwner.set(n, { id: i.id, name: i.name });
    }
  }

  const qIds = new Set<string>();
  const askedAttrs = new Set<string>();
  for (const q of pack.questions) {
    if (!ID_RE.test(q.id)) errors.push(`معرّف سؤال غير صالح: «${q.id}»`);
    if (qIds.has(q.id)) errors.push(`سؤال مكرر: ${q.id}`);
    qIds.add(q.id);
    if (!q.text) errors.push(`السؤال ${q.id} بدون نص`);
    if (!attrIds.has(q.attr)) errors.push(`السؤال «${q.text}» يشير لصفة غير موجودة: ${q.attr}`);
    if (!q.disabled) askedAttrs.add(q.attr);
  }

  const active = pack.items.filter((i) => !i.disabled);
  if (active.length < MIN_ENABLED_ITEMS) errors.push(`يجب أن يبقى ${MIN_ENABLED_ITEMS} أشياء مفعّلة على الأقل`);
  if (pack.questions.filter((q) => !q.disabled).length < MIN_ENABLED_QUESTIONS) errors.push(`يجب أن يبقى ${MIN_ENABLED_QUESTIONS} أسئلة مفعّلة على الأقل`);
  if (pack.avatars.length < MIN_AVATARS) errors.push(`يجب أن تبقى ${MIN_AVATARS} أيقونات لاعبين على الأقل`);

  // Two active items with the same answers to every active question cannot be told apart.
  const seen = new Map<string, string>();
  for (const i of active) {
    const sig = [...askedAttrs].map((a) => answerFor(i, a)[0]).join('');
    const other = seen.get(sig);
    if (other) warnings.push(`«${other}» و«${i.name}» لهما نفس الإجابات على كل الأسئلة، فلا يمكن التفريق بينهما`);
    seen.set(sig, i.name);
  }
  for (const a of pack.attributes) {
    if (!askedAttrs.has(a.id)) continue;
    const yes = active.filter((i) => answerFor(i, a.id) !== 'no').length;
    if (yes === 0) warnings.push(`لا يوجد أي شيء إجابته «نعم» على سؤال «${a.label}»`);
  }
  return { errors: [...new Set(errors)], warnings: [...new Set(warnings)] };
}
