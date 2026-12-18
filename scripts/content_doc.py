"""Writes docs/content.md, a readable list of every question and item.  Run: python3 scripts/content_doc.py"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
q = json.loads((ROOT / "content/questions.json").read_text(encoding="utf-8"))
items = json.loads((ROOT / "content/items.json").read_text(encoding="utf-8"))
GROUPS = [
    ("الكائنات الحية", ["living", "animal", "pet", "dangerous", "fur", "eggs", "legs", "flies", "sea", "desert", "farm", "plant", "grown", "mammal", "insect", "reptile", "bird_kind", "herbivore", "nocturnal", "herd", "safari", "eyes", "poison"]),
    ("الأكل والشرب", ["fruit", "vegetable", "edible", "drinkable", "cooked", "sweet", "smell", "hot", "fridge", "liquid", "citrus", "tree_fruit", "nuts", "salad", "meat_dish", "baked", "crunchy", "dessert", "spice", "spicy", "fast_food", "powder", "gives_food"]),
    ("المادة والصناعة", ["man_made", "metal", "wood", "plastic", "glass", "fabric", "paper", "transparent", "electric", "screen", "buttons", "light_source", "wheels", "vehicle"]),
    ("الحجم والشكل", ["big", "small", "handheld", "light", "heavy", "long", "round", "multi_part", "many_colors", "expensive", "opens", "container"]),
    ("المكان", ["kitchen", "bathroom", "bedroom", "home", "home_only", "every_home", "outdoor"]),
    ("الاستخدام", ["school", "cleaning", "personal", "daily", "wearable", "play", "sport", "kids", "sound", "sharp", "soft", "breakable", "travel", "health", "gift"]),
    ("الملمس والألوان", ["rough", "firm", "shiny", "changes_color", "green", "red", "blue", "brown", "black", "white", "pink", "orange", "yellow", "purple", "gold", "silver"]),
    ("الطعم والأكل", ["taste", "salty", "sour", "seeds", "cold", "peeled", "breakfast", "raw", "fried", "packaged", "dairy", "flour", "ramadan_eid"]),
    ("المادة والشكل والحجم", ["rubber", "leather", "ceramic", "battery", "flat", "hollow", "cylinder", "thin", "foldable", "square", "bigger_than_person", "bigger_than_car", "tiny", "pocket", "handle", "lid", "holes", "sticky", "part_of", "pair", "numbers"]),
    ("من يستخدمه وكيف", ["men", "women", "kids_use", "utensil", "for_cooking", "writing", "cuts", "sleep", "sit", "communication", "decoration", "measure", "repair", "music", "photo", "disposable", "washable", "fragrant", "traditional", "furniture"]),
    ("السلوك والحيوانات", ["moves", "vibrates", "melts", "floats", "flammable", "loud", "needs_water", "wings", "tail", "four_legs", "two_legs", "horns", "shell", "scales", "swims", "jumps", "climbs", "carnivore", "wild", "fast"]),
    ("اللبس والعناية", ["wear_head", "wear_neck", "wear_hand", "wear_feet", "jewelry", "makeup", "hair_care", "ironed", "baby"]),
    ("أشياء أخرى", ["instrument", "money", "internet", "cable", "motor", "fuel", "ridden", "camping", "winter", "garden", "hospital"]),
    ("أين نجده", ["supermarket", "pharmacy", "mall", "in_car", "office", "mosque", "beach", "party", "sky", "underground"]),
]
by_attr = {x["attr"]: x for x in q}
grouped = [a for _, attrs in GROUPS for a in attrs]
missing = set(by_attr) - set(grouped)
assert not missing, f"add these to GROUPS: {missing}"

phrasings = sum(len(x["variants"]) + 1 for x in q)
hard = sum(1 for i in items if i.get("hard"))
out = [
    "# محتوى لعبة الصندوق", "",
    f"**{len(q)} سؤالاً** و**{len(items)} صنفاً** (منها {hard} صنفاً صعباً). كل سؤال له صياغات بديلة يتعرف عليها التطبيق ({phrasings} صياغة).", "",
    "> المصدر هو ملفات `content/*.json` (وتُعدَّل أيضاً من لوحة التحكم ← المحتوى). بعد تعديلها: `npm run validate-content && npm test && python3 scripts/content_doc.py`", "",
    "## الأسئلة", "",
]
n = 1
for title, attrs in GROUPS:
    out += [f"### {title}", ""]
    for a in attrs:
        x = by_attr[a]
        yes = sum(1 for i in items if a in i["yes"])
        out.append(f"{n}. **{x['text']}** — يتعرف أيضاً على: {'، '.join(x['variants'])}. _(نعم لـ {yes} صنفاً)_")
        n += 1
    out.append("")
out += ["## الأصناف", ""]
cats: dict = {}
for i in items:
    cats.setdefault(i["category"], []).append(i)
for c, lst in cats.items():
    out += [f"**{c} ({len(lst)}):** " + "، ".join(f"{i['icon']} {i['name']}" for i in lst), ""]
(ROOT / "docs/content.md").write_text("\n".join(out), encoding="utf-8")
print("wrote docs/content.md")
