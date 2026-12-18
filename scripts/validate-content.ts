// Checks the content files for mistakes. Exits with code 1 on errors; warnings don't fail.
import { normalizeArabic, tokenize } from '../src/shared/arabicNormalize';
import { ATTRIBUTES, ITEMS, QUESTIONS, answerFor, sectionOf } from '../src/shared/content';
import { useBuiltInContent } from '../src/shared/builtinContent';

useBuiltInContent();

const errors: string[] = [];
const warnings: string[] = [];
const attrIds = new Set(ATTRIBUTES.map((a) => a.id));

const dupes = <T>(list: T[]) => list.filter((x, i) => list.indexOf(x) !== i);
for (const d of dupes(ITEMS.map((i) => i.id))) errors.push(`معرّف صنف مكرر: ${d}`);
for (const d of dupes(QUESTIONS.map((q) => q.id))) errors.push(`معرّف سؤال مكرر: ${d}`);
for (const d of dupes(ATTRIBUTES.map((a) => a.id))) errors.push(`معرّف صفة مكرر: ${d}`);

// Every name/alias should point to exactly one item of its section.
const nameOwner = new Map<string, string>();
for (const item of ITEMS) {
  for (const n of new Set([item.name, ...item.aliases].map((x) => `${sectionOf(item)}|${normalizeArabic(x)}`))) {
    const owner = nameOwner.get(n);
    if (owner && owner !== item.id) errors.push(`الاسم "${n}" مستخدم في ${owner} و ${item.id}`);
    else if (owner === item.id) warnings.push(`اسم مكرر داخل ${item.id}: ${n}`);
    nameOwner.set(n, item.id);
  }
  for (const a of [...item.yes, ...item.sometimes]) {
    if (!attrIds.has(a)) errors.push(`الصنف ${item.id} يستخدم صفة غير معرّفة: ${a}`);
  }
  for (const a of item.yes) if (item.sometimes.includes(a)) errors.push(`الصنف ${item.id}: الصفة ${a} في yes و sometimes`);
}

for (const q of QUESTIONS) {
  if (!attrIds.has(q.attr)) errors.push(`السؤال ${q.id} يشير لصفة غير معرّفة: ${q.attr}`);
}

// No repeats among the questions: a wording (the text or one of its variants) belongs to one question
// of its section, or the game could not tell which one a player meant. Wordings are compared the way
// the matcher reads them (tokens without «ال», «لل», «هل هو»…), so «للشعر» and «شعر» are the same.
const asTyped = (x: string) => tokenize(x).join(' ') || normalizeArabic(x);
const wordingOwner = new Map<string, string>();
for (const q of QUESTIONS) {
  // Saving from the panel drops a repeated variant, which rewrites the whole questions part.
  if (new Set(q.variants).size !== q.variants.length) errors.push(`السؤال ${q.id} فيه صياغة مكررة`);
  for (const w of new Set([q.text, ...q.variants].map(asTyped).filter(Boolean))) {
    const key = `${sectionOf(q)}|${w}`;
    const owner = wordingOwner.get(key);
    if (owner && owner !== q.id) errors.push(`الصياغة "${w}" مستخدمة في السؤالين ${owner} و ${q.id}`);
    wordingOwner.set(key, q.id);
  }
}
// Two attributes with the same name in a section are one question asked twice.
const labelOwner = new Map<string, string>();
for (const a of ATTRIBUTES) {
  const key = `${sectionOf(a)}|${normalizeArabic(a.label)}`;
  const owner = labelOwner.get(key);
  if (owner) errors.push(`الصفتان ${owner} و ${a.id} بنفس الاسم «${a.label}»`);
  labelOwner.set(key, a.id);
}

// Two items with identical answers on every attribute can never be told apart.
// (Artists, car models and brands are guessed by name: two American singers born in the 70s, or two
// delivery apps, answer alike, which only makes the guess harder. Counted as a warning.)
const NAMED_TWINS: Record<string, string> = { artists: 'فناناً لهم نفس إجابات فنان آخر', cars: 'سيارة لها نفس إجابات سيارة أخرى', brands: 'براند له نفس إجابات براند آخر' };
const signatures = new Map<string, string>();
const twins: Record<string, number> = {};
for (const item of ITEMS) {
  const sig = sectionOf(item) + ATTRIBUTES.map((a) => answerFor(item, a.id)[0]).join('');
  const other = signatures.get(sig);
  if (other && NAMED_TWINS[sectionOf(item)]) twins[sectionOf(item)] = (twins[sectionOf(item)] ?? 0) + 1;
  else if (other) errors.push(`الصنفان ${other} و ${item.id} متطابقان في كل الصفات`);
  signatures.set(sig, item.id);
}
for (const [sec, n] of Object.entries(twins)) warnings.push(`${n} ${NAMED_TWINS[sec]} على كل الأسئلة (يُفرَّق بينهم بالاسم عند التخمين)`);

// Balance warnings for the everyday section (football has a question for every club and league,
// most of them true for few players).
const GENERAL = ITEMS.filter((i) => sectionOf(i) === 'general');
const askedAttrs = new Set(QUESTIONS.map((q) => q.attr));
for (const a of ATTRIBUTES.filter((x) => sectionOf(x) === 'general')) {
  if (!askedAttrs.has(a.id)) warnings.push(`الصفة ${a.id} لا يوجد سؤال عنها`);
  const yes = GENERAL.filter((i) => answerFor(i, a.id) !== 'no').length;
  if (yes < 2) warnings.push(`الصفة ${a.id} صحيحة لعدد قليل من الأصناف (${yes})`);
  if (yes > GENERAL.length * 0.8) warnings.push(`الصفة ${a.id} صحيحة لأغلب الأصناف (${yes}/${GENERAL.length})`);
}

const count = (list: { section?: string }[], sec: string) => list.filter((x) => sectionOf(x as never) === sec).length;
console.log(`الأصناف: ${count(ITEMS, 'general')} | الأسئلة: ${count(QUESTIONS, 'general')} | لاعبو كرة القدم: ${count(ITEMS, 'football')} | أسئلة كرة القدم: ${count(QUESTIONS, 'football')} | الفنانون: ${count(ITEMS, 'artists')} | العواصم: ${count(ITEMS, 'cities')} | أسئلة العواصم: ${count(QUESTIONS, 'cities')} | السيارات: ${count(ITEMS, 'cars')} | أسئلة السيارات: ${count(QUESTIONS, 'cars')} | البراندات: ${count(ITEMS, 'brands')} | أسئلة البراندات: ${count(QUESTIONS, 'brands')}`);
for (const w of warnings) console.log(`⚠️  ${w}`);
for (const e of errors) console.log(`❌ ${e}`);
if (errors.length) process.exit(1);
console.log('✅ المحتوى سليم');
