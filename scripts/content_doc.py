"""Writes docs/content.md, a readable list of every question and item.  Run: python3 scripts/content_doc.py"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
q = json.loads((ROOT / "content/questions.json").read_text(encoding="utf-8"))
items = json.loads((ROOT / "content/items.json").read_text(encoding="utf-8"))
GROUPS = [
    ("الكائنات الحية", ["living", "animal", "pet", "dangerous", "fur", "eggs", "legs", "flies", "sea", "desert", "farm", "plant", "grown"]),
    ("الأكل والشرب", ["fruit", "vegetable", "edible", "drinkable", "cooked", "sweet", "smell", "hot", "fridge", "liquid"]),
    ("المادة والصناعة", ["man_made", "metal", "wood", "plastic", "glass", "fabric", "paper", "transparent", "electric", "screen", "buttons", "light_source", "wheels", "vehicle"]),
    ("الحجم والشكل", ["big", "small", "handheld", "light", "heavy", "long", "round", "multi_part", "many_colors", "expensive", "opens", "container"]),
    ("المكان", ["kitchen", "bathroom", "bedroom", "home", "home_only", "every_home", "outdoor"]),
    ("الاستخدام", ["school", "cleaning", "personal", "daily", "wearable", "play", "sport", "kids", "sound", "sharp", "soft", "breakable", "travel", "health", "gift"]),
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
    "> يُعدَّل المحتوى من `scripts/content_source.py`، ثم: `python3 scripts/content_source.py && python3 scripts/content_doc.py`", "",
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
