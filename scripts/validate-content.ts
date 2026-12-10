// Checks the content files for mistakes. Exits with code 1 on errors; warnings don't fail.
import { normalizeArabic } from '../src/shared/arabicNormalize';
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

// Two items with identical answers on every attribute can never be told apart.
// (Artists are people guessed by name: two American singers born in the 70s answer alike, which only
// makes the guess harder. Counted as a warning.)
const signatures = new Map<string, string>();
let artistTwins = 0;
for (const item of ITEMS) {
  const sig = sectionOf(item) + ATTRIBUTES.map((a) => answerFor(item, a.id)[0]).join('');
  const other = signatures.get(sig);
  if (other && sectionOf(item) === 'artists') artistTwins++;
  else if (other) errors.push(`الصنفان ${other} و ${item.id} متطابقان في كل الصفات`);
  signatures.set(sig, item.id);
}
if (artistTwins) warnings.push(`${artistTwins} فناناً لهم نفس إجابات فنان آخر على كل الأسئلة (يُفرَّق بينهم بالاسم عند التخمين)`);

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
console.log(`الأصناف: ${count(ITEMS, 'general')} | الأسئلة: ${count(QUESTIONS, 'general')} | لاعبو كرة القدم: ${count(ITEMS, 'football')} | أسئلة كرة القدم: ${count(QUESTIONS, 'football')} | الفنانون: ${count(ITEMS, 'artists')} | العواصم: ${count(ITEMS, 'cities')} | أسئلة العواصم: ${count(QUESTIONS, 'cities')}`);
for (const w of warnings) console.log(`⚠️  ${w}`);
for (const e of errors) console.log(`❌ ${e}`);
if (errors.length) process.exit(1);
console.log('✅ المحتوى سليم');
