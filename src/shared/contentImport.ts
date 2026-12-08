// Content made with an AI outside the admin panel: the owner copies instructions (importPrompt), pastes
// them in any AI chat, and imports the file it gives back (readImport). Nothing in the file goes into
// the game directly: every thing / question / correction becomes a suggestion in «🤖 الاقتراحات»,
// approved or rejected one by one, and checked like any other change.
//
// The same simple format is used to export the everyday section (exportPack), so an AI can review the
// answers and send corrections back ("edits"). Nothing in an imported file is trusted: unknown
// property and thing ids are dropped, texts are cleaned, names already in the game become other
// names or corrections, and what cannot be used is listed with the reason.
import { normalizeArabic } from './arabicNormalize';
import type { ContentPack } from './content';
import {
  NAME_MAX, TEXT_MAX, categoriesOf, generalAttributes, generalItems, generalQuestions,
  type EditData, type MergeData, type NewItemData, type NewQuestionData, type SuggestionAction, type SuggestionData, type SuggestionKind,
} from './contentReview';
import { cleanText } from './sanitize';
import type { Item } from './types';

export const IMPORT_FORMAT = 'albox-content-v1';
/** An imported file: at most this big (characters), this many entries read, and this many suggestions made. */
export const IMPORT_MAX_CHARS = 1_000_000;
export const IMPORT_MAX_ENTRIES = 3000;
export const IMPORT_MAX_SUGGESTIONS = 500;

export type PromptKind = 'items' | 'questions' | 'review';

export interface ImportedSuggestion {
  kind: SuggestionKind;
  action: SuggestionAction;
  data: SuggestionData;
}
export interface ImportResult {
  suggestions: ImportedSuggestion[];
  /** Entries that could not be used, with why (shown to the owner). */
  skipped: { what: string; reason: string }[];
  /** Used, but something in them was dropped (unknown ids, a name of another thing…). */
  warnings: string[];
}

export class ImportError extends Error {}

/**
 * The JSON in a file or in text pasted from an AI chat: the text may come wrapped in a ```json block
 * or with words around it.
 */
export function parseImportText(text: string): unknown {
  if (text.length > IMPORT_MAX_CHARS) throw new ImportError('الملف أكبر من المسموح (١ ميجابايت)');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  let body = (fenced ? fenced[1] : text).trim();
  if (!body.startsWith('{') && !body.startsWith('[')) {
    const a = body.indexOf('{');
    const b = body.lastIndexOf('}');
    if (a < 0 || b <= a) throw new ImportError('لم أجد بيانات JSON في الملف');
    body = body.slice(a, b + 1);
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new ImportError('الملف ليس JSON صحيحاً: اطلب من النموذج إعادة الملف كاملاً بصيغة JSON');
  }
}

const list = (raw: unknown): Record<string, unknown>[] => (Array.isArray(raw) ? raw.filter((x) => x && typeof x === 'object') as Record<string, unknown>[] : []);
const strings = (raw: unknown) => (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[،,]/) : []).map((x) => String(x).trim()).filter(Boolean);
const ICON = /^\p{Extended_Pictographic}/u;
const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** The suggestions an imported file makes, against the content as it is now. */
/** The snapshot number a file was written against (the «ref» copied from the instructions or the export). */
export function importRef(raw: unknown): number | null {
  const n = Number((raw as { ref?: unknown } | null)?.ref);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * The suggestions an imported file makes, against the content as it is now. `ref` is the snapshot its
 * answers were written against (kept in each suggestion, see missingAnswers).
 */
export function readImport(raw: unknown, pack: ContentPack, ref?: number): ImportResult {
  const stamp = ref ? { ref } : {};
  const out: ImportResult = { suggestions: [], skipped: [], warnings: [] };
  const r = (Array.isArray(raw) ? { items: raw } : raw ?? {}) as Record<string, unknown>;
  const rawItems = list(r.items ?? r.things);
  const rawQuestions = list(r.questions);
  const rawEdits = list(r.edits);
  if (rawItems.length + rawQuestions.length + rawEdits.length === 0) throw new ImportError('الملف لا يحتوي أشياء أو أسئلة أو تعديلات (items / questions / edits)');
  if (rawItems.length + rawQuestions.length + rawEdits.length > IMPORT_MAX_ENTRIES) throw new ImportError(`الملف فيه أكثر من ${IMPORT_MAX_ENTRIES} عنصر: قسّمه إلى عدة ملفات`);
  const tooMany = () => new ImportError(`الملف فيه أكثر من ${IMPORT_MAX_SUGGESTIONS} اقتراح: قسّمه إلى عدة ملفات`);

  const items = generalItems(pack);
  const questions = generalQuestions(pack);
  const attrs = new Set(generalAttributes(pack).map((a) => a.id));
  const itemIds = new Set(items.map((i) => i.id));
  const cats = categoriesOf(pack);
  const byName = new Map<string, Item>();
  for (const i of items) for (const n of [i.name, ...i.aliases]) byName.set(normalizeArabic(n), i);
  const seen = new Set<string>();

  /** Known property ids of a list; unknown ones are reported once per entry. */
  const answerIds = (raw: unknown, allowed: Set<string>, who: string) => {
    const all = strings(raw);
    const kept = [...new Set(all.filter((x) => allowed.has(x)))];
    const dropped = all.filter((x) => !allowed.has(x));
    if (dropped.length) out.warnings.push(`«${who}»: أُهمل ${dropped.length} معرّف غير موجود (${dropped.slice(0, 4).join('، ')}${dropped.length > 4 ? '…' : ''})`);
    return kept;
  };
  const push = (kind: SuggestionKind, action: SuggestionAction, data: SuggestionData) => {
    if (out.suggestions.length >= IMPORT_MAX_SUGGESTIONS) throw tooMany();
    out.suggestions.push({ kind, action, data });
  };

  /** Corrections for an existing thing: only when they change something. */
  const edit = (item: Item, t: Record<string, unknown>, what: string, answersToo = true): boolean => {
    const given = Array.isArray(t.yes) || Array.isArray(t.sometimes);
    const hasAnswers = given && answersToo;
    const yes = hasAnswers ? answerIds(t.yes, attrs, what) : item.yes;
    const sometimes = hasAnswers ? answerIds(t.sometimes, attrs, what).filter((a) => !yes.includes(a)) : item.sometimes;
    const names = new Set([item.name, ...item.aliases].map(normalizeArabic));
    const aliases: string[] = [];
    for (const a of strings(t.aliases).map((x) => cleanText(x, NAME_MAX)).filter(Boolean)) {
      const other = byName.get(normalizeArabic(a));
      if (other && other !== item) out.warnings.push(`«${a}» اسم لشيء آخر (${other.name}): لم يُضف كاسم لـ ${item.name}`);
      else if (!names.has(normalizeArabic(a))) { names.add(normalizeArabic(a)); aliases.push(a); }
    }
    const typedName = cleanText(t.name, NAME_MAX);
    if (typedName && !names.has(normalizeArabic(typedName)) && byName.get(normalizeArabic(typedName)) === undefined) aliases.push(typedName);
    if (given && !answersToo) {
      const theirs = answerIds(t.yes, attrs, what);
      if (!same(theirs, item.yes)) out.warnings.push(`«${what}» موجود في اللعبة (${item.name}): لم تُغيَّر إجاباته من قائمة الأشياء الجديدة؛ التصحيح يكون في edits`);
    }
    if (same(yes, item.yes) && same(sometimes, item.sometimes) && !aliases.length) {
      out.skipped.push({ what, reason: answersToo ? 'موجود بنفس الإجابات' : 'موجود في اللعبة' });
      return false;
    }
    if (!yes.length && hasAnswers) {
      out.skipped.push({ what, reason: 'كل إجاباته «لا»: غالباً خطأ في الملف' });
      return false;
    }
    const data: EditData = { targetId: item.id, name: item.name, yes, sometimes, ...(aliases.length ? { aliases } : {}), ...(t.reason ? { reason: cleanText(t.reason, 120) } : {}), ...stamp };
    push('item', 'edit', data);
    return true;
  };

  for (const t of rawItems) {
    const name = cleanText(t.name, NAME_MAX);
    const id = String(t.id ?? '');
    const what = name || id || 'شيء بلا اسم';
    const existing = (itemIds.has(id) ? items.find((i) => i.id === id) : undefined) ?? (name ? byName.get(normalizeArabic(name)) : undefined);
    if (!name && !existing) { out.skipped.push({ what, reason: 'بلا اسم' }); continue; }
    const key = existing ? `id:${existing.id}` : normalizeArabic(name);
    if (seen.has(key)) { out.skipped.push({ what, reason: 'مكرر في الملف' }); continue; }
    // A thing in the game counts once it gives a correction (an unchanged copy does not block one later in the file).
    // A «new» thing already in the game: only its new names are taken (answers are corrected in «edits»).
    if (existing) { if (edit(existing, t, what, false)) seen.add(key); continue; }
    seen.add(key);
    const yes = answerIds(t.yes, attrs, name);
    const sometimes = answerIds(t.sometimes, attrs, name).filter((a) => !yes.includes(a));
    if (!yes.length) { out.skipped.push({ what, reason: 'بلا إجابات «نعم» (yes)' }); continue; }
    const aliases: string[] = [];
    for (const a of strings(t.aliases).map((x) => cleanText(x, NAME_MAX)).filter(Boolean)) {
      const other = byName.get(normalizeArabic(a));
      if (other) out.warnings.push(`«${a}» اسم لشيء موجود (${other.name}): لم يُضف كاسم لـ ${name}`);
      else if (normalizeArabic(a) !== normalizeArabic(name) && !aliases.some((x) => normalizeArabic(x) === normalizeArabic(a))) aliases.push(a);
    }
    const icon = cleanText(t.icon, 8);
    const category = cleanText(t.category, 30);
    if (category && !cats.includes(category)) out.warnings.push(`«${name}»: التصنيف «${category}» غير موجود، فوُضع في «متفرقات»`);
    const data: NewItemData = {
      name,
      aliases: aliases.slice(0, 10),
      icon: ICON.test(icon) ? icon : '📦',
      category: cats.includes(category) ? category : 'متفرقات',
      yes,
      sometimes,
      pending: false,
      ...(t.reason ? { reason: cleanText(t.reason, 120) } : {}),
      ...stamp,
    };
    push('item', 'new', data);
  }

  for (const t of rawEdits) {
    const id = String(t.id ?? '');
    const name = cleanText(t.name, NAME_MAX);
    const item = (itemIds.has(id) ? items.find((i) => i.id === id) : undefined) ?? (name ? byName.get(normalizeArabic(name)) : undefined);
    const what = name || id || 'تعديل بلا معرّف';
    if (!item) { out.skipped.push({ what, reason: 'الشيء غير موجود في اللعبة' }); continue; }
    const key = `id:${item.id}`;
    if (seen.has(key)) { out.skipped.push({ what, reason: 'مكرر في الملف' }); continue; }
    if (edit(item, t, what)) seen.add(key);
  }

  const byQuestion = new Map<string, (typeof questions)[number]>();
  for (const q of questions) for (const n of [q.text, ...q.variants]) byQuestion.set(normalizeArabic(n), q);
  for (const t of rawQuestions) {
    const text = cleanText(t.text, TEXT_MAX);
    const what = text || 'سؤال بلا نص';
    if (!text) { out.skipped.push({ what, reason: 'بلا نص' }); continue; }
    const existing = (t.id ? questions.find((q) => q.id === String(t.id)) : undefined) ?? byQuestion.get(normalizeArabic(text));
    const key = existing ? `q:${existing.id}` : `q:${normalizeArabic(text)}`;
    if (seen.has(key)) { out.skipped.push({ what, reason: 'مكرر في الملف' }); continue; }
    seen.add(key);
    const variants = strings(t.variants).map((v) => cleanText(v, 80)).filter(Boolean);
    if (existing) {
      // An existing question: its new wordings become «merge» suggestions; its answers are the things'.
      const known = new Set([existing.text, ...existing.variants].map(normalizeArabic));
      const fresh = [text, ...variants].filter((v) => {
        const n = normalizeArabic(v);
        if (known.has(n) || byQuestion.has(n)) return false;
        known.add(n);
        return true;
      });
      if (!fresh.length) { out.skipped.push({ what, reason: 'السؤال موجود بنفس الصيغ' }); continue; }
      for (const v of fresh.slice(0, 10)) push('question', 'merge', { targetId: existing.id, text: v } satisfies MergeData);
      if (Array.isArray(t.yes) && t.yes.length) out.warnings.push(`«${text}» سؤال موجود: أُضيفت صيغه فقط، وإجاباته تُعدَّل من الأشياء نفسها (edits)`);
      continue;
    }
    const yes = answerIds(t.yes, itemIds, text);
    const sometimes = answerIds(t.sometimes, itemIds, text).filter((i) => !yes.includes(i));
    if (!yes.length) { out.skipped.push({ what, reason: 'بلا أشياء إجابتها «نعم» (yes)' }); continue; }
    const data: NewQuestionData = {
      text,
      label: cleanText(t.label, 30) || text.replace(/^هل\s+/, '').replace(/[؟?]$/, '').slice(0, 30),
      variants: [...new Set(variants)].filter((v) => normalizeArabic(v) !== normalizeArabic(text) && !byQuestion.has(normalizeArabic(v))).slice(0, 20),
      yes,
      sometimes,
      pending: false,
      ...(t.reason ? { reason: cleanText(t.reason, 120) } : {}),
      ...stamp,
    };
    push('question', 'new', data);
  }
  return out;
}

/* ---------------- Export: the everyday section in the same format ---------------- */

export function exportPack(pack: ContentPack, now = new Date(), ref?: number) {
  const byAttr = new Map(generalQuestions(pack).map((q) => [q.attr, q.text]));
  return {
    format: IMPORT_FORMAT,
    ...(ref ? { ref } : {}),
    exported: now.toISOString().slice(0, 10),
    properties: generalAttributes(pack).map((a) => ({ id: a.id, question: byAttr.get(a.id) ?? a.label })),
    categories: categoriesOf(pack),
    items: generalItems(pack).map((i) => ({ id: i.id, name: i.name, aliases: i.aliases, icon: i.icon, category: i.category, yes: i.yes, sometimes: i.sometimes })),
    questions: generalQuestions(pack).map((q) => ({ id: q.id, text: q.text, property: q.attr, variants: q.variants })),
  };
}

/* ---------------- Instructions to paste in an AI chat ---------------- */

const GAME_AR = `«الصندوق» لعبة جماعية عربية للعائلة والأصدقاء تُلعب على الجوال (السعودية والخليج غالباً).
كل لاعب يخبّئ شيئاً عادياً مألوفاً في صندوقه (ملعقة، قطة، سيارة، مانجو…)، والباقون يسألون أسئلة نعم/لا
(«هل هو معدن؟»، «هل يؤكل؟»)، فيجيب كل صندوق: نعم أو لا أو أحياناً، من بيانات اللعبة.
الشيء يجب أن يكون ملموساً يمكن تخيّله داخل صندوق، ومعروفاً للكبار والصغار في الخليج، وليس شخصاً أو علامة تجارية أو اسم مكان أو شيئاً مسيئاً.
لا ظواهر ولا أصوات ولا أضواء ولا مشاعر ولا أفكار (مثل: الظل، النور، الظلام، الرعد، البرق، قوس قزح، الهواء، بصمة الإصبع).`;

const propertyLines = (pack: ContentPack) => {
  const byAttr = new Map(generalQuestions(pack).map((q) => [q.attr, q.text]));
  return generalAttributes(pack).map((a) => `${a.id} | ${byAttr.get(a.id) ?? a.label}`).join('\n');
};

/** Instructions for an AI chat, with what it needs of the content and the exact file to give back. */
export function importPrompt(kind: PromptKind, pack: ContentPack, ref?: number, count = kind === 'questions' ? 5 : 20): string {
  const refNote = ref ? `\nانسخ "ref": ${ref} كما هو في أول الملف${kind === 'review' ? ' (أو الرقم الموجود في ملف التصدير)' : ''}: تعرف به اللعبة ما أُضيف بعد هذه التعليمات.` : '';
  const end = `${refNote}\n\nأعطني النتيجة ملف JSON واحداً فقط (بدون أي شرح قبله أو بعده)، بهذا الشكل بالضبط:`;
  const head = `{"format": "${IMPORT_FORMAT}"${ref ? `, "ref": ${ref}` : ''}`;
  if (kind === 'items') {
    return `${GAME_AR}

المطلوب: اقترح ${count} أشياء جديدة غير موجودة في اللعبة، مع إجاباتها على كل الأسئلة.

الصفات (المعرّف | السؤال الذي يسأل عنها):
${propertyLines(pack)}

التصنيفات: ${categoriesOf(pack).join('، ')}

الأشياء الموجودة (لا تكررها ولا تكرر أسماءها الأخرى):
${generalItems(pack).map((i) => i.name).join('، ')}

لكل شيء:
- name: الاسم بالعربية الفصحى المختصرة، مثل أسماء الموجود.
- aliases: حتى ٦ أسماء أخرى يكتبها الناس (لهجة خليجية، أخطاء إملائية شائعة).
- icon: إيموجي واحد يمثله.
- category: تصنيف من القائمة.
- yes: معرّفات الصفات التي إجابتها «نعم» بوضوح.
- sometimes: معرّفات الصفات التي إجابتها «أحياناً» (تختلف حسب النوع أو الحالة).
- كل صفة غير مذكورة تُعتبر «لا». استخدم المعرّفات من القائمة فقط، وفكّر في الشيء كما يعرفه أغلب الناس.${end}
${head}, "items": [{"name": "مهفة", "aliases": ["مروحة يد"], "icon": "🪭", "category": "متفرقات", "yes": ["معرّف", "معرّف"], "sometimes": ["معرّف"]}]}`;
  }
  if (kind === 'questions') {
    return `${GAME_AR}

المطلوب: اقترح ${count} أسئلة نعم/لا جديدة لا يسألها أي سؤال موجود، وتساعد على التفريق بين الأشياء، مع إجابتها لكل شيء.

الأسئلة الموجودة (لا تكررها بصيغة أخرى):
${generalQuestions(pack).map((q) => q.text).join('\n')}

الأشياء (المعرّف | الاسم):
${generalItems(pack).map((i) => `${i.id} | ${i.name}`).join('\n')}

لكل سؤال:
- text: السؤال بالعربية الفصحى، بصيغة «هل …؟».
- label: وصف قصير للصفة (كلمتان أو ثلاث).
- variants: حتى ١٠ صيغ أخرى قد يكتبها اللاعبون (باللهجة الخليجية أيضاً).
- yes: معرّفات الأشياء التي إجابتها «نعم».
- sometimes: معرّفات الأشياء التي إجابتها «أحياناً».
- كل شيء غير مذكور إجابته «لا». استخدم المعرّفات من القائمة فقط.${end}
${head}, "questions": [{"text": "هل يباع في الصيدلية؟", "label": "من الصيدلية", "variants": ["نلقاه بالصيدلية"], "yes": ["معرّف"], "sometimes": ["معرّف"]}]}`;
  }
  return `${GAME_AR}

المطلوب: راجع إجابات الأشياء في الملف المرفق (ملف التصدير من لوحة التحكم). لكل شيء: yes هي الصفات التي إجابتها «نعم»،
وsometimes «أحياناً»، وأي صفة غير مذكورة إجابتها «لا». الصفات وأسئلتها في الملف نفسه (properties).

أعد فقط الأشياء التي فيها خطأ واضح، كل واحد بإجاباته الكاملة بعد التصحيح (كل yes وكل sometimes، لا الفرق فقط)،
مع سبب مختصر بالعربية. لا تغيّر المعرّفات (id)، ولا تضف صفات غير موجودة.${end}
${head}, "edits": [{"id": "spoon", "name": "ملعقة", "yes": ["معرّف"], "sometimes": ["معرّف"], "reason": "الملعقة قد تكون بلاستيك"}]}`;
}
