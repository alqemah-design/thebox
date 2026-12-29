# تطبيق «لعبة الصندوق» للآيفون والأندرويد

التطبيق يغلّف اللعبة نفسها بـ Capacitor:

- **ملفات الصفحات داخل التطبيق** (`dist/`)، بلا `server.url`.
- **يتصل بـ `https://albox.fun` للعب فقط.**
- **الموقع لا يتغير:** كل ما يخص التطبيق يعمل فقط حين تكون اللعبة داخله.

> هذا الدليل لك أنت (المالك). **لا شيء رُفع للمتاجر ولا نُشر.**

## ما في المستودع

| المسار | ما فيه |
|---|---|
| `capacitor.config.ts` | معرّف التطبيق `fun.albox.app`، والاسم «لعبة الصندوق»، و`webDir: dist`، ولون البداية `#1d1438` |
| `ios/` | مشروع Xcode، وتُدار مكتباته بـ Swift Package Manager فلا يحتاج CocoaPods |
| `android/` | مشروع Android Studio |
| `.github/workflows/ios-testflight.yml` | بناء نسخة الآيفون في GitHub ورفعها إلى TestFlight بلا Mac (القسم ٢ب) |
| `.github/workflows/android-build.yml` | بناء نسخة الأندرويد في GitHub بلا حاسوب: ملف AAB لـ Google Play وملف APK للتجربة (القسم ٥) |
| `assets/` | مصدر الأيقونة وشاشة البداية (1024 و2732 بكسل) |
| `client/src/platform.ts` | يعرف هل اللعبة في التطبيق، وعنوان الخادم `API_ORIGIN` |
| `client/src/native.ts` | ميزات الجوال: الاهتزاز، والمشاركة، وإبقاء الشاشة، وشريط الحالة، وروابط الدعوة، والنسخ الاحتياطي للدخول. لا يُحمَّل إلا في التطبيق |
| `client/src/StorePaywall.tsx` و`client/src/purchases.ts` | الشراء من المتجر عبر RevenueCat |
| `client/src/Offline.tsx` | شاشة «ما فيه اتصال» مع «حاول مرة أخرى» |
| `src/worker/app.ts` | في الـ Worker: CORS للتطبيق، وملفات روابط الدعوة، وإشعارات RevenueCat، و«استعادة المشتريات» |
| `src/worker/appAccounts.ts` | معرّف كل حساب عند RevenueCat، وحذف الحساب |
| `src/server/payments/store.ts` | ربط منتجات المتاجر بالخطط والباقات، وقراءة إشعارات RevenueCat |

### الأيقونة وشاشة البداية

- **المصدر:** أصول الشعار في `assets/brand/` (الصندوق البنفسجي). الأمر `node scripts/make-brand.cjs` يصنع منها:
  - `assets/icon-only.png`: أيقونة iOS بدقة ١٠٢٤، الصندوق المغلق على الكريمي `#f8eedc`، بلا شفافية ولا كتابة (Apple لا تقبل الشفافية في الأيقونة).
  - `assets/icon-foreground.png` و`assets/icon-background.png`: أيقونة أندرويد المتكيّفة. الصندوق في الأمام داخل الدائرة الآمنة، والخلفية كريمية `#f8eedc`.
  - `assets/splash.png`: شاشة البداية، وهي نفسها في الوضع الفاتح والداكن.
- **ثم تولَّد ملفات التطبيقين** (بعد `npm run build`):

```bash
npx @capacitor/assets@3 generate --iconBackgroundColor '#f8eedc' --splashBackgroundColor '#1d1438' --ios --android
```

## ما يختلف داخل التطبيق

- **عنوان الخادم:**
  - كل طلبات `/api` والغرف (WebSocket) تذهب إلى `https://albox.fun`.
  - روابط الدعوة والمشاركة تشير دائماً إلى `https://albox.fun`.
  - لتجربة التطبيق على خادم آخر، ابنِه بعد ضبط `VITE_API_ORIGIN=https://…`.
- **صفحات المالك غير موجودة في التطبيق:** لا `/admin` ولا `/setup`، ولا زر «شاشة التلفزيون» ولا «ثبّت اللعبة». أما «📺 اعرض على التلفزيون» من داخل الروم فيبقى.
- **الصفحة الرئيسية في التطبيق مختصرة** (`AppHero` و`AppFooter` في `client/src/Landing.tsx`):
  - الشعار، والعنوان، و«؟ كيف نلعب» الذي يفتح الجولة التعريفية.
  - زرّا «إنشاء غرفة جديدة» و«دخول» بالكود، وبجانب كل منهما «؟» يُظهر شرحه عند الضغط (`client/src/HelpTip.tsx`).
  - لا نص طويل ولا أسعار ولا أسئلة شائعة ولا روابط صفحات الموقع. هذه تبقى في الموقع لمحركات البحث.
  - في الأسفل «الخصوصية والشروط» و«راسلنا» ورقم النسخة.
- **لا شريط «نسخة جديدة متاحة» في التطبيق:** صفحات التطبيق ملفات داخله، فإعادة التحميل تعرض النسخة نفسها. النسخة الجديدة تصل من المتجر. أما المحتوى الجديد (أشياء وأسئلة) فيصل للتطبيق من الخادم كالموقع.
- **الدخول محفوظ مرتين:**
  - رمز الدخول ومقعد الروم والاسم والصورة تُحفظ أيضاً في `@capacitor/preferences`.
  - السبب أن iOS قد يمسح بيانات المتصفح الداخلي حين تمتلئ مساحة الجوال.
- **الاهتزاز:** يهتز الجوال حين يأتي دورك، وحين تصل الإجابات، وحين ينفتح صندوق. ويتوقف مع زر كتم الصوت 🔊.
- **المشاركة:** «شارك الرابط» و«شارك النتيجة» (صورة الستوري) يفتحان نافذة المشاركة في الجوال، ومنها «حفظ الصورة». الآيفون يطلب إذن الإضافة إلى الصور أول مرة.
- **الشاشة:** لا تنطفئ طوال فتح التطبيق.
- **شريط الحالة وشاشة البداية:**
  - شاشة البداية بلون `#1d1438`.
  - شريط الحالة يتبع مظهر اللعبة، الليلي أو النهاري.
- **بلا إنترنت:** شاشة هادئة فيها «حاول مرة أخرى». وإذا عاد الاتصال تُعاد تحميل اللعبة. لا تظهر إلا بعد التأكد أن الخادم لا يُوصل إليه: الآيفون يبلّغ «متصل» عند فتح التطبيق، وقد يبلّغ انقطاعاً لحظياً عند العودة إليه، ولا يُظهر أيٌّ منهما الشاشة واللعبة تعمل.
- **الشراء:**
  - من المتجر فقط، أي App Store في الآيفون وGoogle Play في الأندرويد.
  - لا تظهر بوابة الدفع (ميسّر، Tap، Stripe)، ولا شراء الهدايا، ولا كود الهدية، ولا كود الخصم.
  - يظهر زر «🔄 استعادة المشتريات»، ورابطا الخصوصية وشروط آبل (EULA).
  - **أخفيناها في الأندرويد أيضاً،** لأن Google Play يشترط فوترته للمحتوى الرقمي.
- **حذف الحساب:**
  - «حذف الحساب» في شريط الحساب. يشرح ما سيُحذف، ويطلب كتابة «حذف».
  - يحذف من الخادم:
    - الحساب.
    - الاشتراك وما بقي منه.
    - الأقسام المشتراة.
    - جلسات الدخول.
    - التذكيرات.
    - معرّفه عند RevenueCat (وعند RevenueCat أيضاً، إن ضُبط `REVENUECAT_API_KEY`).
  - سجل المدفوعات يبقى بلا البريد، لأن القانون يطلب حفظه.
  - في الموقع لا يظهر الزر، كي يبقى الموقع كما هو.
- **الخصوصية:** رابط «الخصوصية» في شريط الحساب، وفي أسفل الصفحة الرئيسية، وفي شاشة الشراء.
- **إشعارات Push: مؤجلة، وغير موجودة في هذه النسخة.**

## المتطلبات

- **جهاز Mac** عليه Xcode حديث (يدعم iOS 16 فما فوق)، وحساب Apple Developer مدفوع.
- **Node.js 24 أو أحدث**، وهو ما تحتاجه أداة Capacitor 9. بناء الموقع نفسه يعمل كما هو.
- **للأندرويد:** Android Studio، وحساب Google Play Console.
- **حساب RevenueCat** (مجاني حتى حد معيّن من الإيرادات).

## ١) البناء والتجربة على جوالك (iOS)

```bash
npm ci
```

```bash
npm run app:ios
```

الأمر الثاني يبني اللعبة، وينسخها إلى التطبيقين (`cap sync`)، ثم يفتح Xcode. بعدها في Xcode:

1. **Signing & Capabilities:** اختر الهدف **App**، ثم تبويب **Signing & Capabilities**، ثم اختر **Team** (فريق حسابك)، واترك **Automatically manage signing** مفعّلاً. المعرّف (Bundle Identifier) هو `fun.albox.app`.
2. **Associated Domains موجودة مسبقاً** في `ios/App/App/App.entitlements` (`applinks:albox.fun`). إن اشتكى Xcode، أضف القدرة نفسها من «+ Capability».
3. **In-App Purchase:** أضف القدرة من «+ Capability» إن لم تظهر.
4. **التشغيل:** صِل الآيفون بالكابل، واختره في أعلى Xcode، ثم اضغط ▶.
   - أول مرة: في الجوال افتح الإعدادات ← عام ← VPN وإدارة الجهاز، ووثّق شهادة المطوّر. وفي iOS 16 فما فوق فعّل «وضع المطوّر» (Developer Mode).

> **بعد كل تعديل في كود اللعبة:** `npm run app:sync`، ثم ▶ في Xcode.

## ٢) TestFlight

1. **App Store Connect ← Apps ← «+» ← New App:**
   - المنصة: iOS.
   - الاسم: «لعبة الصندوق».
   - اللغة الأساسية: العربية.
   - Bundle ID: `fun.albox.app`. سجّله أولاً في developer.apple.com ← Identifiers إن لم يظهر.
   - SKU: أي نص، مثل `albox-ios`.
2. **في Xcode:**
   - اختر الجهاز **Any iOS Device (arm64)**، ثم **Product ← Archive**.
   - بعد الأرشفة: **Distribute App ← App Store Connect ← Upload**.
3. **في App Store Connect ← TestFlight:**
   - تظهر النسخة بعد معالجتها، أي بعد دقائق.
   - التشفير مُجاب عنه مسبقاً في `Info.plist` (`ITSAppUsesNonExemptEncryption = NO`).
   - أضف نفسك ومن تريد في **Internal Testing**، فيصلهم تطبيق TestFlight.
4. **رقم النسخة:** ارفعه مع كل رفع جديد. في Xcode، الهدف App ← General: **Version** مثل 1.0، و**Build** 1 ثم 2 ثم 3…

## ٢ب) بلا Mac: البناء في GitHub والتجربة من الجوال

البناء يتم على جهاز Mac سحابي في GitHub (بأحدث Xcode عليه)، والرفع إلى TestFlight تلقائي. **لا يعمل إلا حين تشغّله أنت.** الملف: `.github/workflows/ios-testflight.yml`.

**أ) المفاتيح الأربعة (مرة واحدة):** هي نفسها التي وضعتها لتطبيقاتك الأخرى في الحساب نفسه (أبناط وألعاب العقل)، فالمفتاح الواحد يخدم كل تطبيقات الفريق. انسخ قيمها كما هي، ولا حاجة لمفتاح جديد.

في المستودع **Settings ← Secrets and variables ← Actions ← New repository secret**، أضف أربعة:

| الاسم | القيمة |
|---|---|
| `APPLE_TEAM_ID` | رقم الفريق: developer.apple.com ← Membership ← Team ID (١٠ أحرف) |
| `ASC_KEY_ID` | Key ID للمفتاح |
| `ASC_ISSUER_ID` | Issuer ID |
| `ASC_KEY_P8` | نص ملف `.p8` كاملاً، من `-----BEGIN PRIVATE KEY-----` إلى `-----END PRIVATE KEY-----` |

**إن لم تعد تملك ملف `.p8`:** أنشئ مفتاحاً جديداً من App Store Connect ← **Users and Access ← Integrations ← App Store Connect API ← Team Keys ← +** بصلاحية **Admin**، ونزّل ملفه فوراً (لا يُنزَّل إلا مرة)، وخذ Key ID بجانبه وIssuer ID فوق الجدول.

**ج) التشغيل:** في المستودع **Actions ← «تطبيق الآيفون ← TestFlight» ← Run workflow**، واكتب رقم النسخة (مثل 1.0)، ثم **Run workflow**. يستغرق البناء نحو ١٥ إلى ٢٥ دقيقة.

- **قبل أول تشغيل أو بعده:** إن لم يكن التطبيق موجوداً في App Store Connect، يسجّل التشغيل المعرّف `fun.albox.app` في حسابك ثم يتوقف برسالة بذلك. حينها أنشئ التطبيق كما في الخطوة ١ من القسم ٢ أعلاه، ثم شغّل البناء مرة أخرى.
- **رقم البناء يزيد وحده** (1 ثم 2…). ارفع رقم النسخة أنت متى أردت (1.0 ثم 1.1…).
- **رقم الفريق نفسه** (`APPLE_TEAM_ID`) يوضع أيضاً في Cloudflare (القسم ٣)، وبه تفتح روابط الدعوة التطبيقَ.
- **التوقيع:** يُبنى الأرشيف بلا توقيع، ثم يوقّعه Xcode مرة واحدة عند الرفع بشهادة توزيع تحفظها Apple (التوقيع السحابي عبر المفتاح)، كما في تطبيق أبناط. أجهزة GitHub جديدة في كل تشغيل، والأرشيف الموقّع يطلب شهادة تطوير لكل جهاز فترفضها Apple. لا ينشئ هذا الملف شهادات ولا يلغيها، ويحذف المفتاح من جهاز البناء في آخر كل تشغيل.
- **روابط الدعوة:** ملخص كل تشغيل يذكر هل بقي `applinks:albox.fun` في توقيع النسخة. إن ظهر ⚠️ فالروابط تفتح المتصفح بدل التطبيق، ويلزم إصلاح قبل النشر.
- **إن فشل التشغيل:** افتح الخطوة الحمراء وصوّر رسالتها.

**د) التجربة على الجوال:** في App Store Connect ← التطبيق ← **TestFlight ← Internal Testing**، أضف نفسك. بعد أن تنتهي Apple من معالجة النسخة (دقائق عادة)، ثبّتها من تطبيق **TestFlight** في الآيفون.

## ٣) متغيرات الخادم (Cloudflare)

**الأسهل: تبويب «📱 التطبيق» في لوحة التحكم.** فيه حساب المراجعين، ورقم فريق Apple، وبصمة الأندرويد. تعمل فور الحفظ، دون Cloudflare ودون تحديث للموقع، وزر «تحقّق» يفتح ملف روابط الدعوة. ما يُحفظ هناك يحل محل المتغير المقابل أدناه، وإذا تُرك فارغاً يُستخدم المتغير إن وُجد. فالجدول أدناه يلزم منه في Cloudflare سرّا RevenueCat فقط.

**تضيفها أنت من لوحة Cloudflare:** Workers ← thebox ← Settings ← Variables and Secrets. أو بالأوامر: `wrangler secret put` للأسرار، و`vars` في `wrangler.jsonc` للباقي.

| الاسم | النوع | من أين |
|---|---|---|
| `APPLE_TEAM_ID` | متغير (أو تبويب «📱 التطبيق») | developer.apple.com ← Membership ← Team ID (١٠ أحرف) |
| `ANDROID_CERT_SHA256` | متغير (أو تبويب «📱 التطبيق») | Play Console ← التطبيق ← «محمي من خلال Google Play» ← «الحماية في متجر Play» ← «توقيع التطبيق من Google Play» ← «مفتاح كلاسيكي» ← SHA-256 (يمكن إضافة بصمة «مفتاح ما بعد الحوسبة الكمية» معها). أضف معه بصمة مفتاح الرفع إن أردت تجربة نسخة موقّعة محلياً، بفاصلة بينهما |
| `REVENUECAT_WEBHOOK_SECRET` | **سر** | نص عشوائي طويل تختاره أنت، وتضع نفسه في RevenueCat (الخطوة ٤) |
| `REVENUECAT_API_KEY` | **سر** | RevenueCat ← Project settings ← API keys ← Secret API key (v1، يبدأ بـ `sk_`). يحتاجه «استعادة المشتريات» وحذف العميل من RevenueCat |
| `REVIEW_LOGIN` | **سر** (أو تبويب «📱 التطبيق») | حساب مراجعي Apple وGoogle، بالصيغة `review@albox.fun:246810`. انظر «ملاحظات المراجع» أدناه، **واحذفه بعد قبول التطبيق** |

**بعد النشر، تأكد من ملفي روابط الدعوة:**

```text
https://albox.fun/.well-known/apple-app-site-association
https://albox.fun/.well-known/assetlinks.json
```

- **الملف الأول** يعرض `TEAMID.fun.albox.app`، ويفتح فقط روابط `/?room=XXXX`. بقية صفحات الموقع تبقى في المتصفح.
- **الملف الثاني** يعرض `fun.albox.app` وبصمة الشهادة.
- **إذا لم يُضبط المتغير** يرد الخادم بـ 404، وهذا طبيعي.

> **فرق في الأندرويد:** يطابق المسار فقط، لا ما بعد «?». لذلك فتح رابط الصفحة الرئيسية `https://albox.fun/` يفتح التطبيق أيضاً إن كان مثبّتاً، ويبدأ من صفحته الرئيسية.

## ٤) المنتجات: App Store Connect وGoogle Play وRevenueCat

**الخادم هو من يعطي الاشتراك أو القسم**، بنفس منطق الدفع في الموقع:

- يأتيه إشعار من RevenueCat، فيمدّ الاشتراك بأيام الخطة، أو يفتح القسم للأبد.
- الاسترجاع (Refund) يسحب ما أُعطي.
- لا حاجة لـ Entitlements في RevenueCat.

### App Store Connect

**أنشئ المنتجات من:** التطبيق ← Monetization ← In-App Purchases.

| المنتج | النوع | معرّف مقترح |
|---|---|---|
| ليلة، أسبوع، شهر، سنة | **Non-Renewing Subscription** | `fun.albox.night`، `fun.albox.week`، `fun.albox.month`، `fun.albox.year` |
| كل قسم يُباع للأبد | **Non-Consumable** | `fun.albox.pack.football`، `fun.albox.pack.harmony`… |

**لكل منتج:** السعر، والاسم والوصف بالعربية، وصورة للمراجعة.

**اتفاقية Paid Apps:** وقّعها، وأكمل البنك والضرائب من Business، وإلا لن تعمل المشتريات.

### Google Play Console

1. **ارفع نسخة أولاً إلى Internal testing** (البند ٥).
2. **أنشئ المنتجات** من Monetize ← Products ← **In-app products**: منتج لمرة واحدة لكل خطة وكل قسم، مثل `night` و`month` و`pack_football`.
   - في Google Play لا يوجد «اشتراك غير متجدد»، فالخطط منتجات لمرة واحدة.

### RevenueCat

1. **أنشئ Project**، ثم أضف:
   - **تطبيق App Store** بالمعرّف `fun.albox.app`، مع مفتاح In-App Purchase من App Store Connect.
   - **تطبيق Play Store** بالحزمة `fun.albox.app`، مع حساب الخدمة (Service Account JSON).
2. **Products:** استورد المنتجات من المتجرين.
   - تأكد أن **الخطط في Google Play مستهلكة (consumable)**، حتى يمكن شراؤها مرة ثانية بعد انتهائها.
   - وأن **الأقسام غير مستهلكة (non-consumable)**.
3. **Project settings ← API keys:** انسخ المفتاحين العامين (`appl_…` و`goog_…`).
4. **Integrations ← Webhooks:**
   - URL: `https://albox.fun/api/app/revenuecat`
   - Authorization header value: نفس قيمة `REVENUECAT_WEBHOOK_SECRET`.
   - أرسل «Send test event»، فيرد الخادم بـ 200.

### لوحة التحكم

**افتح /admin ← «💳 الخطط والأسعار»:**

1. تحت كل خطة وقسم: افتح «تطبيق الجوال (معرّف المنتج في كل متجر)»، واكتب معرّف App Store ومعرّف Google Play.
2. في قسم «تطبيق الجوال»: الصق المفتاحين العامين، ثم احفظ.
   - حتى تضعهما تعرض شاشة الشراء في التطبيق «الشراء من داخل التطبيق سيتوفر قريباً».
3. المشتريات تظهر في تقرير المبيعات:
   - برقم الطلب `ios_…` أو `gp_…`.
   - مشتريات التجربة (Sandbox وTestFlight وفريق المراجعة) مسجّلة بمبلغ 0، ومكتوب عليها «شراء تجريبي».

## ٥) الأندرويد

### أ) بلا حاسوب: البناء في GitHub

الملف: `.github/workflows/android-build.yml`. **لا يبني نسخة للمتجر إلا حين تشغّله أنت.** وفي كل طلب دمج يمس التطبيق يتأكد فقط أن البناء ينجح.

1. **مفتاح الرفع (مرة واحدة):** في المستودع **Settings ← Secrets and variables ← Actions ← New repository secret**، أضف:

   | الاسم | القيمة |
   |---|---|
   | `ANDROID_KEYSTORE_BASE64` | ملف المفتاح مكتوباً نصاً (base64) |
   | `ANDROID_KEYSTORE_PASSWORD` | كلمة سر المفتاح |

   اسم المفتاح داخل الملف `upload`. **احفظ نسخة من الملف وكلمة سره خارج GitHub،** لأن GitHub لا يعرضهما بعد الحفظ. وإن ضاع المفتاح، يمكن طلب مفتاح رفع جديد من Play Console ← App signing.
2. **التشغيل:** **Actions ← «تطبيق الأندرويد» ← Run workflow**، واكتب رقم النسخة (مثل 1.0). يستغرق نحو ١٠ دقائق.
3. **الملفات:** أسفل صفحة التشغيل في **Artifacts**، ملف مضغوط فيه:
   - `albox-….aab`: يُرفع إلى Google Play.
   - `albox-….apk`: يُثبَّت مباشرة على جوال أندرويد للتجربة.
   - يبقى الملف ١٤ يوماً. ورقم البناء يزيد وحده مع كل تشغيل.

### ب) Google Play Console

1. أنشئ التطبيق باسم «لعبة الصندوق». الحزمة `fun.albox.app` تُحدَّد تلقائياً من أول ملف ترفعه.
2. ارفع ملف `.aab` إلى **Testing ← Internal testing**. الرفع الأول يكون يدوياً من الموقع، فـ Google لا تقبل الرفع الآلي قبله.
3. اقبل **Play App Signing**، فتحفظ Google مفتاح توقيع التطبيق، ويبقى مفتاحك للرفع فقط.
4. **بعد الرفع الأول:** انسخ بصمة SHA-256 من «توقيع التطبيق من Google Play» (تحت «محمي من خلال Google Play») إلى تبويب «📱 التطبيق» في اللوحة.

### ج) بحاسوب (Android Studio)

```bash
npm run app:android
```

ثم Build ← Generate Signed App Bundle بمفتاح الرفع نفسه.

## ٦) ملاحظات المراجع (App Review Notes)

**قبل الإرسال:**

- في اللوحة ← «📱 التطبيق» ← «🧪 حساب المراجعين»: اكتب البريد، واضغط «🎲 رمز عشوائي» ثم «حفظ». (أو ضع `REVIEW_LOGIN` بالصيغة `البريد:الرمز` كسر في Cloudflare.)
  - هذا البريد يدخل بالرمز الثابت دون إرسال بريد. وكل حساب آخر يبقى برمز يصل لبريده.
  - **احذفه بعد القبول.**
- في App Store Connect ← App Review Information:
  - اكتب البريد في **Sign-in required ← User name**، والرمز في **Password**.
  - والصق النص التالي في **Notes** كما هو:

```text
"لعبة الصندوق" (The Box) is a family party guessing game played in Arabic, 2 to 12 players, each on their own phone.

DEMO ACCOUNT
Creating a room needs a free account (email sign-in with a 6-digit code). For review:
  Email: review@albox.fun
  Code:  246810
On the home screen tap "ابدأ اللعب الآن" (Play now), type a name, tap "إنشاء روم جديد" (Create a new room), enter the email, tap "أرسل رمز الدخول" (Send code),
then type the code above. No email is sent for this demo account.

PLAYING ALONE (one device)
1. Sign in and create a room as above.
2. In the waiting room tap "🤖 أضف الروبوت" (Add the robot): a computer player joins.
3. Tap "ابدأ اللعبة 🚀" (Start the game). Type or pick a thing to hide in your box (e.g. "قطة" cat) and tap "خبّئه" (Hide it).
4. On your turn pick a question (e.g. "هل هو حي؟" Is it alive?) and send it: the answers appear on the boxes.
5. Tap "🎯 خمّن صندوق" (Guess a box) to guess the robot's thing, or "⏭️ مرّر الدور" (Pass).
6. The round ends when only one box is left closed; the results screen shows the ranking.
To play with two devices, open the app on a second device (or browser at https://albox.fun) and join with the
4-letter room code shown in the waiting room.

IN-APP PURCHASES
Plans (night/week/month/year) are non-renewing subscriptions; each section pack is a non-consumable.
Open them from the account bar ("⭐ اشترك" Subscribe) or a locked section in the waiting room.
"🔄 استعادة المشتريات" (Restore purchases) is on the same screen. Sandbox purchases are activated by our server
within a few seconds.

ACCOUNT DELETION
Account bar → "حذف الحساب" (Delete account) → type "حذف" (delete) → "احذف حسابي نهائياً". This deletes the
account and its data from our server.

PRIVACY
https://albox.fun/privacy (also linked in the account bar and the purchase screen).
```

## ٧) لقطات الشاشة للمتجر

### App Store

**المقاسات:** صور PNG أو JPEG بلا شفافية، من ٣ إلى ١٠ لكل مقاس.

| الجهاز | المقاس (طولي) |
|---|---|
| iPhone 6.9″ (مطلوب) | 1320 × 2868، أو 1290 × 2796 |
| iPhone 6.5″ (اختياري إن وُجد 6.9″) | 1284 × 2778، أو 1242 × 2688 |
| iPad 13″ (مطلوب لأن التطبيق يعمل على iPad) | 2064 × 2752، أو 2048 × 2732 |

> **لتجنب لقطات iPad:** اجعل التطبيق للآيفون فقط. في Xcode، الهدف App ← General ← Supported Destinations، احذف iPad.

**اللقطات المقترحة بالترتيب:**

1. الصفحة الرئيسية بالشعار و«ابدأ اللعب».
2. غرفة الانتظار باللاعبين وأنواع اللعب والأقسام.
3. إخفاء شيء في صندوقك، مع الاقتراحات.
4. سؤال وإجابات «نعم، لا، أحياناً» فوق الصناديق.
5. فتح صندوق (التخمين الصحيح).
6. النتائج: الترتيب والنقاط.
7. صناديق التناغم: الإجابات المتطابقة.
8. قسم كرة القدم أو الفنانين في اللوبي.

**طريقة التصوير:**

- **من محاكي Xcode:** iPhone 16 Pro Max مقاسه 6.9″، وiPad Pro 13″. اضغط ⌘S، فتُحفظ اللقطة بالمقاس الصحيح.
- **أو من المتصفح:** `node scripts/screenshots.cjs` يصوّر الشاشات بمقاس الجوال، ثم تكبّرها للمقاس المطلوب.

### Google Play

| العنصر | المقاس |
|---|---|
| أيقونة التطبيق | 512 × 512 PNG |
| صورة العرض (Feature graphic) | 1024 × 500 |
| لقطات الهاتف | من ٢ إلى ٨، بين 320 و3840 بكسل، والنسبة لا تتجاوز 2:1، مثل 1080 × 1920 |

## ٨) أسئلة الخصوصية في المتاجر

**الأساس:** ملف `ios/App/App/PrivacyInfo.xcprivacy`.

**App Store ← App Privacy:**

- **Data Used to Track You:** لا شيء.
- **Data Linked to You:**
  - Contact Info ← Email Address: لعمل التطبيق (App Functionality).
  - Purchases ← Purchase History: لعمل التطبيق.
- **لا** موقع، ولا جهات اتصال، ولا معرّفات إعلانية.

**Google Play ← Data safety:** نفس الإجابات: البريد وسجل المشتريات، مشفّرة أثناء النقل، ويمكن حذفها من داخل التطبيق.

## ما لم يُجرَّب هنا

- **لم يُبنَ التطبيق في Xcode ولا Android Studio**، لأن بيئة العمل هنا Linux بلا Xcode ولا Android SDK. ما جُرِّب:
  - `npx cap sync` ينجح.
  - مشروع Xcode يُقرأ سليماً.
  - الاختبارات تمر، ومنها `tests/e2e-app.mjs`، وهو يعرض شاشات التطبيق في المتصفح.
- **أول بناء على جهازك هو التجربة الحقيقية.** إن ظهر خطأ أرسله لي كما هو.
- **مكتبة إبقاء الشاشة** (`@capacitor-community/keep-awake` 8.0.1) لا تزال على إصدار 8 من Capacitor، ويقبلها التطبيق رسمياً. وكذلك RevenueCat 15.2.
- **الخادم القديم (Node.js، المهمل)** لا يدعم ما يخص التطبيق: CORS، والشراء، والحذف. التطبيق يعمل مع Cloudflare فقط.
