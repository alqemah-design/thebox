"""Source of truth for game content, in a compact form that is easy to edit.

Run:  python3 scripts/content_source.py   -> rewrites content/*.json
Each question is one property (attribute); every item says which properties are
"yes" or "sometimes" (everything else is "no").
"""
import json
from pathlib import Path

# attr id: (short label, question text, typed variants that should match it)
QUESTIONS = {
    "living": ("كائن حي", "هل هو كائن حي؟", ["حي", "كائن حي", "هل يتنفس", "هل يعيش", "هل فيه روح", "هل يموت"]),
    "animal": ("حيوان", "هل هو حيوان؟", ["حيوان", "حيوانات", "هل هو من الحيوانات"]),
    "pet": ("حيوان أليف", "هل هو حيوان أليف؟", ["اليف", "حيوان اليف", "نربيه في البيت", "نربيه", "يتربى"]),
    "dangerous": ("خطير", "هل هو خطير؟", ["خطير", "يأذي", "يؤذي", "مؤذي", "مفترس", "يعض", "يلدغ"]),
    "fur": ("له فرو أو ريش", "هل له فرو أو ريش؟", ["فرو", "ريش", "شعر", "له شعر", "مكسو بالشعر"]),
    "eggs": ("يبيض", "هل يبيض؟", ["بيض", "يبيض", "يضع بيض", "يفقس"]),
    "legs": ("له أرجل", "هل له أرجل؟", ["رجول", "أرجل", "رجلين", "يمشي", "له رجل", "اقدام", "ارجل"]),
    "flies": ("يطير", "هل يطير؟", ["طيران", "يطير", "له جناح", "اجنحة", "في السماء", "يطير في الجو"]),
    "sea": ("يعيش في الماء", "هل يعيش في البحر أو الماء؟", ["بحر", "يسبح", "في الماء", "في البحر", "بحري", "يعيش في الماء"]),
    "desert": ("في الصحراء", "هل له علاقة بالصحراء؟", ["صحراء", "بر", "في البر", "نلقاه في البر", "صحراوي", "رمل"]),
    "farm": ("في المزرعة", "هل نجده في المزرعة؟", ["مزرعة", "مزارع", "استراحة", "في المزرعه", "حظيرة"]),
    "plant": ("نبات", "هل هو نبات؟", ["نبات", "نبتة", "زرع", "شجر", "هل ينبت في الأرض", "اوراق خضراء"]),
    "grown": ("يُزرع", "هل يُزرع؟", ["يزرع", "زراعة", "يزرعونه", "ينزرع", "نزرعه", "من الأرض"]),
    "fruit": ("فاكهة", "هل هو فاكهة؟", ["فاكهة", "فواكه", "فاكهه", "ثمرة"]),
    "vegetable": ("خضار", "هل هو من الخضار؟", ["خضار", "خضروات", "خضرة", "خضره", "من الخضراوات"]),
    "edible": ("يؤكل", "هل يؤكل؟", ["اكل", "طعام", "هل هو أكل", "ينأكل", "هل نقدر ناكله", "ناكله", "ياكلونه", "اكله", "ماكولات"]),
    "drinkable": ("يُشرب", "هل يُشرب؟", ["مشروب", "شراب", "نشربه", "يشربونه", "ينشرب"]),
    "cooked": ("يُطبخ", "هل يُطبخ أو يُطهى؟", ["يطبخ", "طبخ", "ينطبخ", "نطبخه", "يتطبخ", "يستوي على النار", "مطبوخ"]),
    "sweet": ("حلو", "هل طعمه حلو؟", ["حلو", "سكر", "حالي", "حلويات", "طعمه حالي", "فيه سكر"]),
    "smell": ("له رائحة", "هل له رائحة؟", ["ريحة", "رائحة", "له ريحه", "يفوح", "ريحته قوية"]),
    "hot": ("ساخن", "هل هو ساخن أو يعطي حرارة؟", ["حار", "ساخن", "حرارة", "يسخن", "حامي", "نار"]),
    "fridge": ("في الثلاجة", "هل يُحفظ في الثلاجة؟", ["نحطه في الثلاجة", "بارد", "يتبرد", "في الثلاجة", "مبرد"]),
    "liquid": ("سائل", "هل هو سائل؟", ["سائل", "سوائل", "يسيل", "ينسكب"]),
    "man_made": ("صنعه الإنسان", "هل هو من صنع الإنسان؟", ["مصنوع", "صناعي", "يصنعونه", "مصنع", "من صنع الانسان", "ينصنع"]),
    "metal": ("معدن", "هل هو مصنوع من المعدن؟", ["معدن", "حديد", "معدني", "هل فيه حديد", "مصنوع من حديد", "المنيوم"]),
    "wood": ("خشب", "هل هو مصنوع من الخشب؟", ["خشب", "خشبي", "فيه خشب"]),
    "plastic": ("بلاستيك", "هل هو مصنوع من البلاستيك؟", ["بلاستيك", "بلاستيكي", "بلاستك"]),
    "glass": ("زجاج", "هل فيه زجاج؟", ["زجاج", "قزاز", "زجاجي"]),
    "fabric": ("قماش", "هل هو مصنوع من القماش؟", ["قماش", "قطن", "نسيج", "صوف"]),
    "paper": ("ورق", "هل هو مصنوع من الورق؟", ["ورق", "ورقي", "اوراق", "كرتون"]),
    "transparent": ("شفاف", "هل هو شفاف؟", ["شفاف", "نشوف من خلاله", "يبين اللي وراه"]),
    "electric": ("كهرباء", "هل يعمل بالكهرباء؟", ["كهرباء", "كهربائي", "يشتغل بالكهرباء", "له شاحن", "يشحن", "جهاز", "الكتروني"]),
    "screen": ("شاشة", "هل له شاشة؟", ["شاشة", "فيه شاشة", "شاشه"]),
    "buttons": ("له أزرار", "هل له أزرار؟", ["ازرار", "زر", "فيه أزرار", "فيه ازارير", "ازارير"]),
    "light_source": ("يضيء", "هل يعطي ضوء؟", ["ضوء", "نور", "يضيء", "يضوي", "ينور", "اضاءة"]),
    "wheels": ("عجلات", "هل له عجلات؟", ["عجلات", "كفرات", "عجل", "تواير", "كفر", "يمشي على عجلات"]),
    "vehicle": ("مواصلات", "هل هو وسيلة مواصلات؟", ["مواصلات", "نركبه", "يركبونه", "ينركب", "وسيلة نقل", "نتنقل فيه", "مركبة"]),
    "big": ("أكبر من الكرسي", "هل هو أكبر من الكرسي؟", ["كبير", "حجمه كبير", "ضخم", "اكبر من كرسي", "كبير الحجم"]),
    "small": ("أصغر من الكف", "هل هو أصغر من كف اليد؟", ["صغير", "حجمه صغير", "ينحط في الجيب", "يدخل الجيب", "صغير الحجم", "في الجيب"]),
    "handheld": ("يُحمل باليد", "هل يُحمل باليد؟", ["يحمل باليد", "نشيله بيدنا", "ينشال باليد", "نمسكه بيدنا", "باليد", "يتشال"]),
    "light": ("خفيف", "هل هو خفيف؟", ["خفيف", "وزنه خفيف", "خفيف الوزن"]),
    "heavy": ("ثقيل", "هل هو ثقيل؟", ["ثقيل", "وزنه ثقيل", "ثقيل الوزن", "ما ينشال"]),
    "long": ("طويل", "هل شكله طويل؟", ["طويل", "شكله طويل", "طوله اكثر من عرضه", "ممدود"]),
    "round": ("دائري", "هل شكله دائري؟", ["دائري", "مدور", "كروي", "شكله دائرة", "دائره"]),
    "multi_part": ("أكثر من قطعة", "هل يحتوي على أكثر من قطعة؟", ["اكثر من قطعة", "عدة قطع", "قطع", "يتكون من اجزاء", "مجموعة", "زوج"]),
    "many_colors": ("ألوان متعددة", "هل له عدة ألوان مختلفة؟", ["الوان", "ملون", "عدة الوان", "له الوان كثيرة", "بالوان مختلفة", "لونه يختلف"]),
    "expensive": ("غالي", "هل هو غالي الثمن؟", ["غالي", "سعره غالي", "سعره عالي", "مكلف", "ثمين", "فلوس كثير"]),
    "opens": ("يُفتح ويُغلق", "هل يُفتح ويُغلق؟", ["يفتح", "يتفتح", "يتسكر", "له غطاء", "يقفل"]),
    "container": ("نضع فيه أشياء", "هل نضع فيه أشياء؟", ["نحط فيه", "نحط فيه اغراض", "يتعبى", "وعاء", "نخزن فيه", "يشيل اغراض"]),
    "kitchen": ("في المطبخ", "هل يوجد في المطبخ؟", ["مطبخ", "نلقاه في المطبخ", "من اغراض المطبخ", "يستخدم في المطبخ"]),
    "bathroom": ("في الحمام", "هل يوجد في الحمام؟", ["حمام", "دورة المياه", "في الحمام", "الحمام"]),
    "bedroom": ("غرفة النوم", "هل يوجد في غرفة النوم؟", ["غرفة النوم", "غرفه النوم", "النوم", "في الغرفة"]),
    "home": ("داخل البيت", "هل يوجد داخل البيت؟", ["بيت", "منزل", "داخل البيت", "في البيت", "بالبيت", "داخل المنزل"]),
    "home_only": ("في المنزل فقط", "هل يوجد في المنزل فقط؟", ["في المنزل فقط", "في البيت فقط", "بس في البيت", "ما يطلع من البيت", "فقط في البيت"]),
    "every_home": ("في كل منزل", "هل هو موجود في كل منزل؟", ["في كل بيت", "كل بيت فيه", "في كل منزل", "كل الناس عندهم", "موجود عند الجميع"]),
    "outdoor": ("خارج البيت", "هل يوجد خارج البيت؟", ["برا البيت", "شارع", "خارج", "برا", "في الشارع", "خارج المنزل"]),
    "school": ("للدراسة", "هل يُستخدم في المدرسة أو الدراسة؟", ["مدرسة", "دراسة", "مدرسي", "نستخدمه في المدرسه", "مكتب", "يدرس"]),
    "cleaning": ("للتنظيف", "هل يُستخدم للتنظيف؟", ["تنظيف", "ينظف", "نظافة", "للنظافه", "نغسل فيه"]),
    "personal": ("استخدام شخصي", "هل هو للاستخدام الشخصي؟", ["شخصي", "استخدام شخصي", "خاص", "لشخص واحد", "خاص بشخص"]),
    "daily": ("نراه يومياً", "هل نراه يومياً؟", ["يوميا", "كل يوم", "نشوفه كل يوم", "نستخدمه يوميا", "نراه يوميا"]),
    "wearable": ("يُلبس", "هل يُلبس؟", ["لبس", "ملابس", "نلبسه", "يلبسونه", "ينلبس", "نرتديه"]),
    "play": ("للعب", "هل يُستخدم للعب أو التسلية؟", ["لعب", "لعبة", "تسلية", "ترفيه", "نلعب فيه", "نلعب به", "نتسلى"]),
    "sport": ("رياضة", "هل له علاقة بالرياضة؟", ["رياضة", "رياضي", "رياضه", "تمارين", "مباراة"]),
    "kids": ("للأطفال", "هل هو للأطفال؟", ["اطفال", "للأطفال", "يحبونه الأطفال", "بزارين", "عيال", "صغار"]),
    "sound": ("يصدر صوتاً", "هل يصدر صوتاً؟", ["صوت", "له صوت", "يطلع صوت", "يتكلم", "يزعج", "يصوت"]),
    "sharp": ("حاد", "هل هو حاد؟", ["حاد", "يجرح", "يقطع", "مدبب", "له شوك"]),
    "soft": ("ناعم", "هل هو ناعم أو طري؟", ["ناعم", "طري", "لين", "ملمسه ناعم"]),
    "breakable": ("ينكسر", "هل ينكسر بسهولة؟", ["ينكسر", "هش", "ينكسر بسرعة", "يتكسر"]),
    "travel": ("للسفر", "هل نأخذه معنا في السفر؟", ["سفر", "نسافر", "نسافر فيه", "رحلة", "رحلات"]),
    "health": ("للصحة والعلاج", "هل له علاقة بالصحة أو العلاج؟", ["صحة", "علاج", "دواء", "طبي", "صيدلية", "مستشفى", "صحي"]),
    "gift": ("هدية", "هل يُقدّم كهدية؟", ["هدية", "هديه", "يهدى", "نهديه", "هدايا"]),
}

# id|name|aliases|icon|category|yes attrs|sometimes attrs
ITEMS = """
cat|قطة|قطه,بسة,بس,قط,هرة|🐱|حيوانات|living animal pet fur legs sound soft|home outdoor play handheld light kids daily
dog|كلب|جرو,كلاب|🐶|حيوانات|living animal pet fur legs sound outdoor|home soft play dangerous big kids
camel|جمل|بعير,ناقة,ناقه|🐪|حيوانات|living animal legs sound big heavy desert farm fur|edible cooked expensive travel
fish|سمكة|سمك,سمكه|🐟|حيوانات|living animal sea|edible cooked pet small home fridge smell handheld light many_colors kitchen
bird|عصفور|طير,طائر,عصفوره|🐦|حيوانات|living animal flies sound legs small fur eggs outdoor light|pet home handheld many_colors daily
horse|حصان|خيل,فرس|🐴|حيوانات|living animal big heavy legs sound fur farm outdoor|expensive sport play travel
cow|بقرة|بقره,ثور,بقر|🐄|حيوانات|living animal big heavy legs sound fur farm outdoor|edible cooked
sheep|خروف|غنم,خاروف,نعجة|🐑|حيوانات|living animal legs sound fur farm outdoor soft|edible cooked desert gift
chicken|دجاجة|دجاج,دجاجه,فرخة|🐔|حيوانات|living animal legs sound fur eggs farm|edible cooked fridge flies kitchen
lion|أسد|اسد,سبع|🦁|حيوانات|living animal legs sound fur dangerous big outdoor heavy|
elephant|فيل|فيله,افيال|🐘|حيوانات|living animal legs sound big heavy outdoor long|dangerous
giraffe|زرافة|زرافه|🦒|حيوانات|living animal legs big heavy outdoor long fur|
monkey|قرد|قرده,سعدان|🐒|حيوانات|living animal legs sound fur outdoor|play dangerous
rabbit|أرنب|ارنب,ارانب|🐰|حيوانات|living animal legs fur soft handheld light|pet home outdoor kids play farm edible
turtle|سلحفاة|سلحفاه,سلحفات|🐢|حيوانات|living animal legs eggs|sea pet home outdoor handheld small
snake|ثعبان|حية,افعى,حيه|🐍|حيوانات|living animal long eggs outdoor dangerous|desert
bee|نحلة|نحل,نحله|🐝|حيوانات|living animal flies small light sound legs outdoor|farm dangerous
butterfly|فراشة|فراشه|🦋|حيوانات|living animal flies small light legs outdoor many_colors|
falcon|صقر|شاهين,صقور|🦅|حيوانات|living animal flies legs fur sound eggs outdoor expensive|pet dangerous sport desert
whale|حوت|حيتان|🐋|حيوانات|living animal sea big heavy|dangerous sound
duck|بطة|بطه,بط|🦆|حيوانات|living animal flies legs fur sound eggs sea farm|edible pet kids
ant|نملة|نمل,نمله|🐜|حيوانات|living animal legs small light|home outdoor daily
palm|نخلة|نخله,نخل|🌴|نباتات|living plant grown big heavy outdoor long|farm desert wood
rose|وردة|ورده,ورد,زهرة,زهره|🌹|نباتات|living plant grown smell handheld light many_colors|sharp home outdoor gift
cactus|صبار|صبارة,صباره|🌵|نباتات|living plant grown sharp desert|home outdoor small
tree|شجرة|شجره,شجر|🌳|نباتات|living plant grown big heavy outdoor wood|farm
mint|نعناع|نعنع|🌿|نباتات|living plant grown edible smell light handheld kitchen|farm fridge home drinkable
wheat|قمح|سنبلة,حنطة|🌾|نباتات|living plant grown farm outdoor light|edible
apple|تفاحة|تفاحه,تفاح|🍎|فواكه|grown fruit edible sweet round kitchen home handheld light|small fridge many_colors daily
banana|موزة|موزه,موز|🍌|فواكه|grown fruit edible sweet kitchen home handheld light soft long|daily
dates|تمر|تمرة,تمره,رطب|🌰|فواكه|grown fruit edible sweet small kitchen home handheld light every_home daily desert|soft gift
orange|برتقالة|برتقال,برتقاله|🍊|فواكه|grown fruit edible sweet round kitchen home handheld light smell|fridge drinkable
grapes|عنب|عنبة,عنبه|🍇|فواكه|grown fruit edible sweet kitchen home handheld light multi_part|fridge many_colors small
watermelon|بطيخ|بطيخة,حبحب,جح|🍉|فواكه|grown fruit edible sweet round heavy kitchen home|fridge
strawberry|فراولة|فراوله,فراولا|🍓|فواكه|grown fruit edible sweet small kitchen home handheld light|fridge
mango|مانجو|مانجا,منجا|🥭|فواكه|grown fruit edible sweet kitchen home handheld light smell|fridge
lemon|ليمون|ليمونة,ليمونه,لومي|🍋|فواكه|grown fruit edible round small kitchen home handheld light smell|drinkable fridge
pineapple|أناناس|اناناس|🍍|فواكه|grown fruit edible sweet kitchen home handheld|smell expensive sharp
tomato|طماطم|طماطة,بندورة,طماط|🍅|خضار|grown vegetable edible kitchen home handheld light round cooked every_home|fridge daily small
cucumber|خيار|خياره|🥒|خضار|grown vegetable edible kitchen home handheld light long|fridge
potato|بطاطس|بطاطا,بطاطة|🥔|خضار|grown vegetable edible kitchen home handheld light cooked|
carrot|جزر|جزرة,جزره|🥕|خضار|grown vegetable edible kitchen home handheld light long|fridge sweet cooked
onion|بصل|بصلة,بصله|🧅|خضار|grown vegetable edible kitchen home handheld light round smell cooked every_home|
lettuce|خس|خسة,خسه|🥬|خضار|grown vegetable edible kitchen home handheld light soft|fridge
corn|ذرة|ذره,عرنوس|🌽|خضار|grown vegetable edible kitchen home handheld light long cooked|sweet hot
eggplant|باذنجان|بتنجان,بادنجان|🍆|خضار|grown vegetable edible kitchen home handheld light cooked|long
bread|خبز|عيش,رغيف,خبزة|🍞|طعام|edible kitchen home soft light handheld every_home daily man_made cooked|round hot
milk|حليب|لبن|🥛|طعام|drinkable liquid kitchen home fridge every_home|daily hot sweet
egg|بيضة|بيض,بيضه|🥚|طعام|edible cooked kitchen home small handheld light breakable fridge round every_home|daily
rice|أرز|رز,ارز|🍚|طعام|edible cooked kitchen home every_home daily hot grown|
cheese|جبن|جبنة,جبنه|🧀|طعام|edible kitchen home fridge soft smell man_made|
honey|عسل|عسل سدر|🍯|طعام|edible sweet liquid kitchen home expensive|gift
chocolate|شوكولاتة|شوكولاته,شوكلت,شوكلاته,شكولاته|🍫|طعام|edible sweet handheld light man_made kids|gift fridge
icecream|آيس كريم|ايسكريم,بوظة,ايس كريم,آيسكريم|🍦|طعام|edible sweet fridge soft kids man_made many_colors|
pizza|بيتزا|بيتزه|🍕|طعام|edible cooked hot round smell man_made|multi_part
cake|كيكة|كيك,كيكه,كعكة,تورتة|🎂|طعام|edible sweet cooked soft man_made gift|many_colors fridge
coffee|قهوة|قهوه,كوفي|☕|طعام|drinkable hot liquid smell every_home daily|kitchen home sweet
tea|شاي|شاهي|🍵|طعام|drinkable hot liquid every_home daily kitchen home|sweet smell
water|ماء|موية,مويه,مي|💧|طعام|drinkable liquid every_home daily transparent|fridge kitchen home outdoor
juice|عصير|عصيرات|🧃|طعام|drinkable sweet liquid fridge many_colors|kids
burger|برجر|برغر,همبرجر|🍔|طعام|edible cooked hot man_made multi_part smell|
spoon|ملعقة|معلقة,ملعقه,معلقه,خاشوقة,خاشوقه,مغرفة,مغرفه|🥄|مطبخ|man_made kitchen home handheld light every_home daily|metal plastic small
knife|سكين|سكينة,سكينه|🔪|مطبخ|man_made metal sharp kitchen home handheld every_home dangerous|wood plastic long
cup|كوب|كاسة,كاسه,كاس,فنجان,كأس|🥤|مطبخ|man_made kitchen home round handheld light every_home daily container|glass plastic breakable transparent many_colors
fridge_item|ثلاجة|ثلاجه,براد|🧊|مطبخ|man_made electric big heavy kitchen home every_home metal opens container expensive|sound light_source
plate|صحن|طبق,صحون|🍽️|مطبخ|man_made kitchen home round handheld light every_home daily|breakable glass plastic many_colors
pot|قدر|جدر,طنجرة,طنجره|🍲|مطبخ|man_made metal kitchen home every_home container hot|heavy big opens
pan|مقلاة|مقلايه,طاوة,مقلاه|🍳|مطبخ|man_made metal kitchen home handheld hot round|
oven|فرن|طباخة,فرن غاز|🔥|مطبخ|man_made big heavy kitchen home hot metal opens container every_home|electric buttons light_source
microwave|مايكرويف|ميكرويف,مايكروويف|📟|مطبخ|man_made electric kitchen home hot opens buttons container heavy|sound light_source
blender|خلاط|خلاطه|🌀|مطبخ|man_made electric kitchen home sound multi_part buttons sharp|plastic glass
kettle|غلاية|غلايه,كتل,سخان ماء|🫖|مطبخ|man_made electric kitchen home hot container opens|metal plastic
fork|شوكة|شوكه|🍴|مطبخ|man_made kitchen home handheld light sharp every_home|metal plastic
dallah|دلة|دله,دلال|☕|مطبخ|man_made metal hot container handheld|kitchen home expensive gift
tv|تلفزيون|تلفاز,تلفزيون ذكي|📺|أجهزة|man_made electric screen home sound light_source every_home daily expensive|big play buttons breakable
phone|جوال|موبايل,هاتف,تلفون,تليفون,ايفون|📱|أجهزة|man_made electric screen sound buttons handheld light personal daily expensive|small play glass breakable many_colors light_source
laptop|لابتوب|كمبيوتر,حاسوب,حاسب,لاب توب|💻|أجهزة|man_made electric screen buttons opens sound expensive handheld|personal school play
camera|كاميرا|كامره,كميرا|📷|أجهزة|man_made electric buttons handheld expensive|screen glass travel light_source
headphones|سماعة|سماعات,سماعه,هيدفون|🎧|أجهزة|man_made electric sound personal light handheld wearable|many_colors expensive
ac|مكيف|مكيف هواء,سبلت|❄️|أجهزة|man_made electric home big heavy sound every_home expensive|
washer|غسالة|غساله|🧺|أجهزة|man_made electric home big heavy sound opens container cleaning buttons expensive|bathroom
vacuum|مكنسة كهربائية|مكنسه كهربائيه,مكنسة كهرباء|🔌|أجهزة|man_made electric home sound cleaning|handheld heavy wheels
remote|ريموت|جهاز تحكم,ريموت كنترول|🎛️|أجهزة|man_made electric buttons handheld light home plastic|small daily play
fan|مروحة|مروحه,مراوح|🌀|أجهزة|man_made electric home sound|plastic metal handheld
console|بلايستيشن|بلستيشن,سوني,اكس بوكس,جهاز العاب|🎮|أجهزة|man_made electric play buttons expensive kids home|screen multi_part handheld
chair|كرسي|كرسى,كراسي|🪑|أثاث|man_made home legs every_home daily|wood plastic metal soft
bed|سرير|تخت|🛏️|أثاث|man_made home home_only big heavy soft legs bedroom every_home daily|wood fabric metal expensive
pillow|وسادة|وساده,مخدة,مخده|🛌|أثاث|man_made home soft fabric light handheld bedroom every_home daily|many_colors travel
sofa|كنب|كنبة,كنبه,كنبايه|🛋️|أثاث|man_made home home_only big heavy soft fabric legs|expensive
table|طاولة|طاوله,ماصة,طاولات|🟫|أثاث|man_made home legs every_home big|wood plastic metal glass heavy
wardrobe|خزانة|خزانه,دولاب,كبت|🗄️|أثاث|man_made home home_only big heavy wood opens container bedroom|metal
door|باب|ابواب|🚪|أثاث|man_made big opens every_home daily home|wood metal glass heavy outdoor
window|نافذة|نافذه,شباك,دريشة|🪟|أثاث|man_made glass transparent opens breakable every_home home|outdoor big
carpet|سجادة|سجاده,زولية,موكيت|🧶|أثاث|man_made fabric soft home every_home many_colors|big heavy expensive
mirror|مرآة|مرايه,مراية,مرايا|🪞|أثاث|man_made glass breakable home every_home|bathroom bedroom handheld big
lamp|لمبة|لمبه,مصباح,اضاءة|💡|أثاث|man_made electric light_source glass home every_home daily breakable|small
curtain|ستارة|ستاره,برداية,ستائر|🎭|أثاث|man_made fabric home soft long|many_colors bedroom
toothbrush|فرشاة أسنان|فرشة اسنان,فرشاه اسنان|🪥|حمام وتنظيف|man_made plastic bathroom personal handheld light daily every_home cleaning long|many_colors electric health
toothpaste|معجون أسنان|معجون|🦷|حمام وتنظيف|man_made bathroom handheld light daily every_home smell cleaning|
soap|صابون|صابونة,صابونه|🧼|حمام وتنظيف|man_made bathroom cleaning smell handheld light every_home daily|many_colors liquid small
towel|منشفة|منشفه,فوطة,بشكير|🛁|حمام وتنظيف|man_made fabric soft bathroom personal every_home daily|many_colors travel
shampoo|شامبو|شامبوو|🧴|حمام وتنظيف|man_made liquid bathroom cleaning smell plastic container handheld personal|
broom|مكنسة|مكنسه,مقشة|🧹|حمام وتنظيف|man_made cleaning home long|wood plastic handheld every_home
comb|مشط|مشاط,فرشاة شعر|🪮|حمام وتنظيف|man_made plastic personal handheld light|small bathroom bedroom many_colors
clock|ساعة|ساعه,ساعة يد|⌚|ملابس وإكسسوارات|man_made|round sound electric wearable metal small glass home expensive gift daily personal buttons
glasses|نظارة|نظاره,نظارات|👓|ملابس وإكسسوارات|man_made wearable personal handheld light breakable|glass plastic metal small expensive transparent daily
shirt|قميص|تيشيرت,بلوزة,تيشرت|👕|ملابس وإكسسوارات|man_made fabric wearable soft light personal every_home daily many_colors|
shoe|حذاء|جزمة,جزمه,نعال,كندرة,جوتي|👟|ملابس وإكسسوارات|man_made wearable personal outdoor daily every_home many_colors multi_part|fabric plastic expensive sport
shemagh|شماغ|غترة,غتره|🧣|ملابس وإكسسوارات|man_made fabric wearable soft light personal|many_colors daily gift
abaya|عباءة|عبايه,عباية,بشت|🧥|ملابس وإكسسوارات|man_made fabric wearable soft personal long|expensive daily
cap|قبعة|كاب,طاقية,قبعه|🧢|ملابس وإكسسوارات|man_made fabric wearable light personal handheld|many_colors outdoor sport
ring|خاتم|دبلة,محبس|💍|ملابس وإكسسوارات|man_made metal wearable small light personal round handheld|expensive gift
bag|حقيبة|شنطة,شنطه,حقيبه|👜|ملابس وإكسسوارات|man_made container opens personal handheld|fabric many_colors expensive travel school
wallet|محفظة|محفظه,بوك|👛|ملابس وإكسسوارات|man_made container opens personal handheld light daily|fabric expensive small
perfume|عطر|برفان,عطور,دهن عود|🌸|ملابس وإكسسوارات|man_made liquid smell personal handheld|glass expensive gift transparent
socks|جوارب|جراب,دلاغ,شرابات|🧦|ملابس وإكسسوارات|man_made fabric wearable soft light personal daily multi_part|many_colors
pen|قلم|اقلام,قلم رصاص,قلم حبر|🖊️|مدرسة ومكتب|man_made handheld light school long daily|small plastic metal wood many_colors personal
book|كتاب|كتب,رواية|📖|مدرسة ومكتب|man_made paper handheld opens school|home gift play
scissors|مقص|مقصات|✂️|مدرسة ومكتب|man_made metal sharp handheld opens school|plastic every_home dangerous
ruler|مسطرة|مسطره|📏|مدرسة ومكتب|man_made school long handheld light|plastic wood metal
eraser|ممحاة|ممحاه,محاية,محايه,استيكة|🩹|مدرسة ومكتب|man_made small light handheld school soft|many_colors
notebook|دفتر|كراسة,كشكول,دفاتر|📒|مدرسة ومكتب|man_made paper light handheld school opens|many_colors
calculator|آلة حاسبة|حاسبة,اله حاسبه,الة حاسبة|🧮|مدرسة ومكتب|man_made electric buttons screen handheld school|small
backpack|حقيبة مدرسية|شنطة مدرسة,شنطة ظهر|🎒|مدرسة ومكتب|man_made fabric container opens school kids wearable many_colors|
ball|كرة|كوره,كورة,كره,طابة|⚽|ألعاب ورياضة|man_made round play sport outdoor light kids handheld|soft plastic home many_colors
doll|دمية|دميه,عروسة,عروسه,باربي|🧸|ألعاب ورياضة|man_made play kids soft handheld light|plastic fabric gift many_colors
balloon|بالون|بلونة,نفاخة,بلون|🎈|ألعاب ورياضة|man_made light round play kids breakable many_colors|gift sound
kite|طائرة ورقية|طياره ورق,طائرة ورق|🪁|ألعاب ورياضة|man_made flies play outdoor light kids|paper fabric many_colors
blocks|مكعبات|ليغو,ليقو,مكعب|🧱|ألعاب ورياضة|man_made play kids multi_part many_colors plastic|small home
cards|ورق لعب|بلوت,ورق بلوت,كوتشينة,شدة|🃏|ألعاب ورياضة|man_made paper play multi_part light handheld|home travel
racket|مضرب|مضرب تنس,راكيت|🏸|ألعاب ورياضة|man_made sport play handheld long light|outdoor
car|سيارة|سياره,عربية,عربيه|🚗|مواصلات|man_made vehicle wheels big heavy outdoor metal sound expensive daily travel|electric glass many_colors
bike|دراجة|دراجه,سيكل,بسكليت|🚲|مواصلات|man_made vehicle wheels outdoor metal sport|play kids
plane|طائرة|طياره,طيارة,طائره|✈️|مواصلات|man_made vehicle flies big heavy metal sound expensive travel|wheels
ship|سفينة|سفينه,باخرة,قارب|🚢|مواصلات|man_made vehicle sea big heavy metal expensive travel|sound
train|قطار|قطر,مترو|🚆|مواصلات|man_made vehicle big heavy metal sound electric travel wheels long expensive|
bus|حافلة|باص,اتوبيس,حافله|🚌|مواصلات|man_made vehicle wheels big heavy metal sound outdoor travel|school daily
motorcycle|دراجة نارية|موتر,موتو,دباب,دراجه ناريه|🏍️|مواصلات|man_made vehicle wheels outdoor metal sound heavy expensive|dangerous sport
key|مفتاح|مفاتيح|🔑|أدوات|man_made metal small light handheld personal every_home daily|
hammer|مطرقة|مطرقه,شاكوش|🔨|أدوات|man_made metal handheld|wood dangerous every_home heavy
screwdriver|مفك|مفكات,درنفيس|🪛|أدوات|man_made metal handheld long sharp|plastic every_home
candle|شمعة|شمعه,شموع|🕯️|أدوات|man_made light_source hot handheld light|smell gift many_colors
umbrella|مظلة|مظله,شمسية,شمسيه|☂️|أدوات|man_made opens handheld outdoor long fabric|many_colors travel
rope|حبل|حبال|🪢|أدوات|man_made long light|fabric outdoor play sport
flashlight|كشاف|مصباح يدوي,تورش|🔦|أدوات|man_made electric light_source handheld buttons|travel outdoor
lighter|ولاعة|ولاعه,قداحة,كبريت|🔥|أدوات|man_made hot handheld small light dangerous|plastic metal
battery|بطارية|بطاريه|🔋|أدوات|man_made electric small light handheld|metal
ladder|سلم|سلالم|🪜|أدوات|man_made long big heavy|metal wood outdoor home
misbaha|سبحة|مسبحة,مسباح,سبحه|📿|متفرقات|man_made multi_part handheld light personal|expensive gift many_colors daily
mabkhara|مبخرة|مبخره,مبخر,بخور|🪔|متفرقات|man_made smell hot handheld home|wood metal gift expensive
lantern|فانوس|فانوس رمضان,فوانيس|🏮|متفرقات|man_made light_source handheld|glass metal many_colors gift home outdoor
"""

# Hard items: small, unusual or easy to confuse. Shown as "hard ideas" when hiding.
HARD_ITEMS = """
watermelon_seeds|بذور البطيخ|بذور بطيخ,حب البطيخ,بزر بطيخ,بذور|🌱|grown small light handheld multi_part|edible kitchen home living
bottle_cap|غطاء علبة ماء|غطا قارورة,غطاء قارورة,غطاء علبة,غطا علبه موية,غطاء|🔵|man_made plastic small light handheld round every_home daily|kitchen many_colors
bandage|ضماد جروح|لزقة جروح,لزقه,بلاستر,ضمادة,جرح|🩹|man_made small light handheld personal health every_home|soft fabric plastic kids travel bathroom
panadol|بنادول|حبوب,حبة بنادول,مسكن,برسيتامول,حبوب صداع|💊|man_made small light handheld health multi_part every_home|edible bathroom kitchen personal
tennis_ball|كرة تنس|كوره تنس,طابة تنس|🎾|man_made round play sport light handheld outdoor|soft small kids
nose_plug|سدادة أنف|سداده انف,سدادة انف,مشبك انف|👃|man_made small light handheld personal|plastic sport sea health
anklet|خلخال|خلاخيل,حجل|🦶|man_made metal wearable small light personal handheld round|expensive gift sound
gift_wrap|ورق تغليف هدايا|ورق تغليف,ورق هدايا,تغليف|🎁|man_made paper light many_colors gift|handheld home
charger_cable|سلك شاحن|شاحن,كيبل,سلك,وصلة شاحن|🔌|man_made electric long light handheld plastic every_home daily|travel personal
banana_peel|قشر موز|قشرة موز,قشر الموز,قشره|🍂|soft light handheld kitchen|home smell grown
nail_clipper|مقص أظافر|مقص اظافر,قراضة,قراضه,مقص ضفر|💅|man_made metal small light handheld sharp personal bathroom every_home|travel health
shirt_buttons|أزرار قميص|زر قميص,ازرار,ازارير قميص|🔘|man_made small light round multi_part buttons handheld|wearable plastic metal many_colors
zipper|سحاب بنطلون|سحاب,سوستة,سوسته,زمام|🤐|man_made metal long wearable light|plastic small
steam_iron|مكواة بخارية|مكواه,مكواة,كاوية,كاويه,كاويه بخاريه|♨️|man_made electric hot handheld home every_home buttons|heavy plastic metal sound
clothes_peg|مشبك غسيل|ملقط غسيل,مشبك ملابس,ماسك غسيل|📎|man_made small light handheld plastic every_home multi_part|wood many_colors outdoor
toothpick|عود أسنان|خلة,خله,خلال,عود اسنان|🥢|man_made wood small light handheld sharp long personal|kitchen
fridge_magnet|مغناطيس ثلاجة|مغناطيس,مغناطيس ثلاجه|🧲|man_made small light handheld kitchen home|many_colors metal gift travel
bank_card|بطاقة بنك|بطاقة صراف,بطاقة مدى,فيزا,كرت بنك,بطاقه|💳|man_made plastic small light handheld personal daily|metal travel
needle|إبرة خياطة|ابره,ابرة,ابره خياطه|🪡|man_made metal sharp small light long handheld|every_home dangerous health
tape|شريط لاصق|لزق,سلوتيب,شريط لزق,سيلوتيب|🧻|man_made round light handheld school|transparent plastic many_colors every_home
envelope|ظرف|ظرف رسالة,ظروف,مظروف|✉️|man_made paper light handheld opens container|gift school
tea_bag|كيس شاي|اكياس شاي,ليبتون,فتلة شاي|🫖|man_made small light handheld kitchen home every_home smell|drinkable paper
tweezers|ملقط حواجب|ملقط,منتاش,منقاش|🥢|man_made metal small light handheld personal|bathroom sharp health
eye_drops|قطرة عين|قطره,قطرة,قطرة عيون|💧|man_made liquid small light handheld plastic personal health|bathroom container
gum|علكة|علك,لبان,علكه,مستكة|🍬|man_made edible sweet small light handheld soft|kids many_colors smell
salt|ملح|ملح طعام|🧂|edible kitchen home every_home daily light|small cooked
ice_cube|مكعب ثلج|ثلج,ثلجة,قطعة ثلج|🧊|fridge transparent small light handheld|drinkable kitchen home breakable liquid
hair_clip|مشبك شعر|بنسة,بنسه,توكة,توكه,كليب شعر|🎀|man_made small light handheld personal wearable|metal plastic many_colors
pacifier|لهاية|مصاصة,مصاصه,سكاتة,سكاته|🍼|man_made plastic small light handheld kids personal|many_colors
cardamom|هيل|حب الهيل,هيلة,حبة هيل|🌰|grown edible small light handheld kitchen home smell every_home|drinkable multi_part
"""


def main():
    root = Path(__file__).resolve().parent.parent / "content"
    attributes = [{"id": k, "label": v[0]} for k, v in QUESTIONS.items()]
    questions = [{"id": f"q_{k}", "text": v[1], "attr": k, "variants": v[2]} for k, v in QUESTIONS.items()]
    items = []
    for line in ITEMS.strip().splitlines():
        id_, name, aliases, icon, category, yes, sometimes = line.split("|")
        unknown = [a for a in (yes + " " + sometimes).split() if a not in QUESTIONS]
        if unknown:
            raise SystemExit(f"{id_}: unknown attributes {unknown}")
        items.append({
            "id": id_, "name": name, "aliases": [a for a in aliases.split(",") if a],
            "icon": icon, "category": category, "yes": yes.split(), "sometimes": sometimes.split(),
        })
    for line in HARD_ITEMS.strip().splitlines():
        id_, name, aliases, icon, yes, sometimes = line.split("|")
        unknown = [a for a in (yes + " " + sometimes).split() if a not in QUESTIONS]
        if unknown:
            raise SystemExit(f"{id_}: unknown attributes {unknown}")
        items.append({
            "id": id_, "name": name, "aliases": [a for a in aliases.split(",") if a],
            "icon": icon, "category": "أشياء صعبة 🔥", "yes": yes.split(), "sometimes": sometimes.split(), "hard": True,
        })
    for fname, data in [("attributes.json", attributes), ("questions.json", questions), ("items.json", items)]:
        (root / fname).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(items)} items, {len(questions)} questions, {sum(len(q['variants']) + 1 for q in questions)} phrasings")


if __name__ == "__main__":
    main()
