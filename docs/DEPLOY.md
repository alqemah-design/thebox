# نشر لعبة الصندوق (الخادم القديم Node.js — مُهمل)

> **هذا الدليل للخادم القديم.** النسخة الحالية تعمل على Cloudflare: اتبع `docs/DEPLOY-CLOUDFLARE.md`. الواجهة الحالية لم تعد تعمل مع الخادم القديم.

## ماذا تحتاج اللعبة من الاستضافة

اللعبة **ليست موقعاً عادياً بصفحات PHP**. هي برنامج Node.js يجب أن:

1. **يعمل باستمرار** (عملية دائمة، وليس سكربتاً يُشغَّل عند كل طلب).
2. **يقبل اتصالات WebSocket** تبقى مفتوحة طوال اللعب، لأن كل اللاعبين متصلون بالخادم في نفس اللحظة.
3. يعمل بـ **Node.js 20 أو أحدث**.

## SiteGround

الاستضافة المشتركة (StartUp / GrowBig / GoGeek) مصممة لمواقع PHP مثل ووردبريس، ولا تشغّل عادةً برنامج Node.js دائماً مع WebSocket. لم أستطع قراءة صفحات SiteGround الرسمية للتأكد من خطتك تحديداً، فاسأل دعمهم بهذه الصيغة:

> هل تسمح خطتي بتشغيل تطبيق Node.js 20 بشكل دائم (عملية تبقى تعمل) يستمع على منفذ، مع تمرير اتصالات WebSocket إليه عبر النطاق الخاص بي؟

- **إذا كان الجواب نعم** (غالباً في الخوادم المخصصة/السحابية مع صلاحية root): اتبع «الطريقة أ».
- **إذا كان الجواب لا**: اتبع «الطريقة ب»، ويبقى نطاقك وموقعك على SiteGround كما هما.

## الطريقة أ: خادم يدعم Node.js (SSH)

```bash
git clone https://github.com/alqemah-design/thebox.git
cd thebox
npm ci
npm run build
npm prune --omit=dev
```

شغّل اللعبة بشكل دائم بـ PM2 (يعيد تشغيلها تلقائياً بعد أي توقف أو إعادة تشغيل للخادم):

```bash
npm install -g pm2
PORT=3001 TRUST_PROXY=true ADMIN_PASSWORD='كلمة-مرور-طويلة-وعشوائية' pm2 start npm --name thebox -- start
pm2 save
pm2 startup
```

ثم اجعل خادم الويب (Nginx) يمرر النطاق، مثلاً `play.yourdomain.com`، إلى المنفذ 3001 مع دعم WebSocket:

```nginx
server {
  server_name play.yourdomain.com;
  location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 3600s;
  }
}
```

وفعّل HTTPS (شهادة Let's Encrypt المجانية). **HTTPS ضروري**: بدونه لا يعمل تثبيت اللعبة على الشاشة الرئيسية، ولا منع انطفاء الشاشة، ولا المشاركة من الجوال.

للتحديث لاحقاً:

```bash
git pull && npm ci && npm run build && npm prune --omit=dev && pm2 restart thebox
```

## الطريقة ب: نطاقك على SiteGround واللعبة على خادم Node.js

1. شغّل اللعبة على أي خدمة تدعم Node.js وWebSocket (خادم VPS، أو Render، أو Railway، أو Fly.io). الملف `render.yaml` جاهز لـ Render.
2. في SiteGround: **Site Tools ← Domain ← DNS Zone Editor**، أضف سجل **CNAME** باسم `play` يشير إلى عنوان الخدمة.
3. أضف `play.yourdomain.com` كنطاق مخصص في لوحة الخدمة، وهي تصدر شهادة HTTPS تلقائياً.

النتيجة: اللاعبون يفتحون `https://play.yourdomain.com`، وموقعك الحالي على SiteGround لا يتأثر.

## متغيرات البيئة

| المتغير | الافتراضي | الوظيفة |
|---|---|---|
| `PORT` | `3001` | المنفذ الذي يستمع عليه الخادم |
| `TRUST_PROXY` | مُعطّل | فعّله (`true`) عندما يكون خلف Nginx أو خدمة استضافة، ليُحسب حد الطلبات لكل لاعب بعنوانه الحقيقي |
| `ALLOWED_ORIGINS` | فارغ | إذا كانت الصفحة تُفتح من نطاق غير نطاق الخادم، اكتبه هنا (مثل `https://yourdomain.com`) |
| `ROOMS_PER_IP` | `20` | عدد الرومات التي يستطيع عنوان واحد إنشاءها كل ١٠ دقائق |
| `ADMIN_PASSWORD` | فارغ | كلمة مرور لوحة التحكم `/admin`. بدونها اللوحة مُعطّلة |
| `SETTINGS_FILE`، `ACCOUNTS_FILE`، `ORDERS_FILE` | داخل `data/` | مكان حفظ إعدادات اللوحة (ومنها مفتاح بوابة الدفع) والحسابات والطلبات. اجعلها على قرص دائم وخذ نسخة احتياطية، ولا تشاركها مع أحد |
| `REQUIRE_ACCOUNT`، `FREE_GAMES`، `PAYMENT_URL`، `MAILER` | | قيم البداية للحسابات، والتحكم بعدها من اللوحة. انظر README |

## ملاحظات

- الرومات محفوظة في ذاكرة الخادم: إعادة تشغيله تنهي الجولات المفتوحة.
- خادم واحد يكفي لمئات الرومات في نفس الوقت. للتوسع لاحقاً على أكثر من خادم يلزم Redis.
- `GET /health` يرجع حالة الخادم وعدد الرومات، للمراقبة.

## بوابة الدفع

- اللعبة يجب أن تكون على **https** ورابطها العام مكتوب في تبويب «بوابة الدفع»، لأن البوابة ترجع اللاعب إليه وترسل إشعاراتها عليه.
- الخادم يحتاج اتصالاً خارجياً بالبوابة: `api.moyasar.com` أو `api.tap.company` أو `api.stripe.com`.
- رابط الإشعارات يظهر في اللوحة بالشكل `https://نطاقك/api/pay/webhook/<البوابة>`. في Stripe أضفه كـ endpoint لحدث `checkout.session.completed`. في Tap يُرسل تلقائياً مع كل عملية. وفي ميسّر يُرسل تلقائياً مع كل فاتورة.
- جرّب دائماً بمفتاح `sk_test_` ودفعة تجريبية كاملة قبل وضع المفتاح الحقيقي.
