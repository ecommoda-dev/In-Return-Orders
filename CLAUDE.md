<div dir="rtl" style="text-align: right;">

# طابور «في طريق الرجوع» — In-Return Orders (`In-Return-Orders`)

![version](https://img.shields.io/badge/worker-v1.5.0-blue)

**بتعمل إيه:** بترجّع الأوردرات اللي حالتها **`In-Return`** — مرتجعة وفي طريقها
للمخزن و**محدش سجّل لها `Returned`** لسه — في الشحنة الأصلية
(`custom.manual_status`) أو دورة الاستبدال/الاسترجاع (`custom.status_2_r_e`).
**مين بيستخدمها:** الشحن والتحصيل
**الإصدار:** `1.5.0` (`WORKER_VERSION` في `index.js`)

> 🔴 **الريبو ده Worker وبس — مفيش واجهة هنا ومفيش نسخة مستقلة.** الواجهة
> الوحيدة هي **`In-Return-Orders.html`** جوّه `Delivery-COD-Operations-Center`
> (قسم «الحالات الانتقالية»، تحت «تحت التوصيل (Shipped)»).
> ⛔ ممنوع يتضاف `index.html` هنا: نسخة مستقلة معناها مفتاح `localStorage` تاني
> وسر تاني وشاشة دخول تانية.

> 🔴 **قراءة بحتة — صفر كتابة.** مفيش `metafieldsSet` ومفيش `orderCancel` ومفيش
> صف D1، **ومفيش `[[d1_databases]]` في `wrangler.toml` أصلاً**.
> ⛔ أول ما يتضاف أي فعل: الـ binding يترجع (اسمه `DB` **بالحرف**)، و`tool`
> يتسجّل في `ecommoda-constants` §7.1 و`type` في `log-values.json` بتاع الريبو
> **في نفس الـ commit** (Rule 7).

## الروابط

```
الـ Worker : https://in-return-orders-worker.ecommoda-dev.workers.dev
الواجهة    : https://ecommoda-dev.github.io/Delivery-COD-Operations-Center/In-Return-Orders.html
D1         : ❌ الأداة مابتلمسش السجل
مجموعة السر : delivery_cod_ops   ← 🔴 مش سر فريد للأداة دي · ومستقلة عن المخزن
```

## ليه الطابور ده موجود

`ecommoda-order-lifecycle` قاعدة ١٢: **`In-Return` تتعامل زي `Shipped` في العدّ
والفلوس.** لكن طابور «المشحون» اتبنى على `Shipped` **بالحرف** (قرار أحمد
15-09-2026)، والبند «`In-Return` مش في طابور مشحون» فضل مفتوح في `CLAUDE.md`
بتاع الهب. النتيجة: المرتجعات اللي في الطريق كانت **برّه أي طابور** في الهب.
**الحل اللي أحمد اختاره (01-11-2026): طابور مستقل مش توسيع «المشحون»** — فتعريف
«المشحون» وأرقامه ما اتلمسوش.

- ⚠️ الأوردر بيتنقل من «المشحون» لـ«في طريق الرجوع» لما حالته تتغيّر (حدث RTO
  بيكتب `In-Return`) ومابيتعدّش في الاتنين — الطابورين قيمتين منفصلتين.
- ⚠️ `In-Return` بتتكتب من **مصدرين**: `Bosta-Webhook-Status-Receiver` (حدث `RTO`،
  أو `EXCHANGE`/`CUSTOMER_RETURN_PICKUP` بعد الحدث 23) والكتابة اليدوية من
  `Order-Status-Updater`. الطابور مايفرّقش — بيقرا القيمة.

## Endpoints

| `action` | Method | بيعمل إيه |
|---|---|---|
| `get_config` | GET | `WORKER_VERSION` — الواجهة بتقارنه بـ`min` |
| `diag` | GET | فحص ذاتي بلا كتابة — **مصفوفة `[{ ok, label, detail, hint }]`** · من `1.5.0` فيها سطرين `تطبيق شوبيفاي (Custom App)` و`شوبيفاي API version` (المطلوب · الفعلي من هيدر `X-Shopify-API-Version`) |
| **`get_in_return_queue`** | GET | أوردرات `In-Return` (الماكينتين) بحقولها الخام — **من `01/04/2026` وطالع** |

> 🔴 **انحراف مقصود ومكتوب:** مفيش `check_employee`/`register_pin`/
> `verify_employee`/`log_logout`/`get_employees`/`get_logs*`/`appId`. الأداة
> مابتكتبش في D1 فمفيش سجل يتفلتر، والدخول بيحصل **مرة واحدة** في `index.html`
> بتاع الهب. نقطة endpoint بلا مستهلك = سطح بلا لازمة.

## 🔴 الاستعلام بيسأل عن الحالة + أرضية التاريخ

```
created_at:>='<بداية 01/04/2026 بتوقيت القاهرة>'     ← الأرضية
  AND metafields.custom.manual_status:'In-Return'    ← الشحنة الأصلية
  AND … أو … status_2_r_e:'In-Return'                ← دورة الاستبدال/الاسترجاع
```

- 🔴 **الأرضية `QUEUE_MIN_CREATED_DAY = '2026-04-01'` نفس قيمة ونفس دالة**
  (`cairoDayStartUtcISO`) `ready-orders-worker` و`shipped-orders-worker` —
  وأي تعديل فيها ينزل على التلاتة في **نفس التمريرة** (درس R1). بتترجع في
  الرد (`minCreatedDay`/`minCreatedAt`) وفي `diag` والواجهة بتكتبها جنب الرقم.
- ⛔ **وممنوع نبعت `created_at:>=2026-04-01` مجرّد** — تفسير التاريخ المجرّد
  مش مضمون، والتاريخ الكامل بـ`Z` بيشيل الغموض.
- 🔴 **مفيش فلتر تشغيلي زيادة** (زون · مندوب · تغليف) — أوردر **بيختفي في
  صمت**. القاعدة: يبان وعليه علامة (قاعدة ١٣ و١٤).
- ⛔ **وممنوع فلتر على ميتافيلد مش قابل للفلترة** — الحقلين المستخدمين
  (`manual_status` · `status_2_r_e`) **مؤكَّدين قابلين للفلترة**.
- ⚠️ **قيمة `In-Return` بشرطة** — بتتكتب بين علامتي تنصيص زي الباقي.
  **ما اتجرّبتش على شوبيفاي حقيقية** (الاستعلام نفسه مطابق في الشكل للطابورين
  التانيين بس بقيمة مختلفة) — أول فتح بعد النشر هو الاختبار الفعلي.

## الحقول الراجعة — عقد مع الواجهة

نفس شكل `shipped-orders-worker` 1.2.0 **بالحرف**: `orderId` (رقمي) · `orderGid` ·
`orderName` · `createdAt` · `cancelledAt` · `fulfillment` · `financial` ·
`customer` · `address1`/`address2` · `city` · `province` · `itemsQty` · `total` ·
`currency` · `zone` · `courier` · `s1` · `s2` · `packedAtS1`/`S2` ·
`packedByS1`/`S2` · `trackingS1`/`S2` · `trackingLegacy`.

- 🟢 **`1.1.0` — «تاريخ الطلب»:** `returnRequestedAt` (= `Return.createdAt` لأحدث دورة غير
  ملغية، مرتّبة بـ`createdAt` — Rule 15) · `returnName` · `returnStatus` · `returnCycles`.
  `null` على أوردر RTO بلا Return. 🔴 **بتتطلب `read_returns`** وغيابها بيوقّع الطابور كله
  (بند في `diag`). الاستعلام `returns(first: 10, reverse: true)` بـ`createdAt status` بس.
  ⚠️ **التكلفة مش مقيسة** بعد الإضافة — راجع `queryCost` أول فتح.
- 🟢 **`1.3.0` — نوع الدورة من دفتر المبيعات** (`order-lifecycle` v1.11.1 · قاعدة 8 · `classification-rules.md` §2-D):
  `returnKind` = `exchange` | `return` | `null` — **النوع النهائي** لأحدث دورة غير ملغية (مرتّبة بـ`(createdAt, id)`).
  🔴 **مش من `exchangeLineItems` ومش من S2** — تعديل الأوردر بعد الإنشاء بيغيّر النوع من غير ما يلمس الـ Return
  (استبدال اتحذف بديله = **مرتجع** · مرتجع اتضافت له قطعة = **استبدال**). `return` دلوقتي **مؤكَّدة** من الدفتر
  (كانت `return_unconfirmed` في 1.2.0 — القيمة دي لسه بتتفهم في الواجهة لو Worker أقدم).
  بتتجاب بتمريرة تانية `nodes(ids:)` على **الأوردر** (شرايح `CYCLE_TYPES_CHUNK = 8` — ١٠ بتتخطّى سقف ١٠٠٠) لأوردرات عليها Return بس:
  `returns` + `agreements(first: 50)` **مع** `hasNextPage` (بيكمّل صفحات `MoreAgreements` لحد `AGREEMENTS_MAX_PAGES`) —
  ⛔ دفتر ناقص **مايتصنّفش** (`null`)، و`ProductSale { lineItem { id } }` **إلزامي** (استثناء السالب على سطر قديم · #66895).
  `readCycleTypes()` نسخة من المهارة بالحرف.
  🟢 **`returnFlags`** (جديد): `TYPE_CONFLICT` · `EDITED_AFTER_RETURN` · `EDIT_AFTER_CLOSE` · `EDIT_BETWEEN_CYCLES` · `NO_AGREEMENT` —
  **بتتعلّم ومابتتحرّكش** (قاعدة 13)؛ الواجهة بتحوّلها لعلامات مراجعة على صفوف S2.
  🔴 فشلها **ما بيوقّعش الطابور** — `returnKindError` في الرد (والأوردر اللي فشل تصنيفه `returnKind: null`).
  ⚠️ **تكلفتها مش مقيسة** — راجع `queryCost` (`op: 'cycleTypes'` + `cycleTypesMore`) قبل تكبير الشريحة.
- ⚠️ **S2 مش مصدر نوع** (`S2_STALE` — G-18): الـ Flow بيكتبه وقت الإنشاء وما بيرجعش يكتبه بعد التعديل، فمفيش مقارنة بيه هنا.
- ⚠️ **الشكل عقد**: `ecoShapeRow` و`ecoFlags` و`ecoCod` في `shared/dco-rules.js`
  بيقروا المفاتيح بالاسم. تغيير اسم مفتاح = عمود بيرجع `—` بلا أي خطأ.
- 🔴 `currentTotalPriceSet` مش `totalPriceSet` (قاعدة ٣) · 🔴 `orderId` رقمي ·
  🔴 رقم التتبع **بماكينة الصف** في الواجهة (صف S2 بياخد `…_s2`).
- ⚠️ **`queryCost`** في الرد مصفوفة تفصيل لكل استعلام (`{ op, pages, truncated,
  requested, actualMax }`) — **للقياس بس، صفر اعتماد من الواجهة عليه**.

## 🔴 سلسلة السقوف

```
① الواجهة    CHUNK           = —    ← مفيش دفعة: الأداة عرض بحت
② الـ Worker  MAX_BATCH       = —    ← مفيش endpoint بياخد مصفوفة
③ شوبيفاي     QUEUE_PAGE_SIZE = 40   ← تكلفة، مش عدد
              QUEUE_MAX_PAGES = 20   ← حارس حلقة (٨٠٠ أوردر لكل ماكينة)
```

- **مصدر الحالة (⑪ ⑤): `In-Return` عابرة وبتتراكم لحد `Returned`** — فالسقف
  مشتق من «المشحون» (٢٠) مش «الجاهز» (١٢). ⚠️ **مش مقيس على الحالة دي** —
  حجمها الحقيقي مجهول. لو `truncated: true` ظهرت، ده أول قياس.
- ⛔ **متطلّعش `QUEUE_PAGE_SIZE` من غير قراءة `actualQueryCost`** (في `queryCost`
  أو في `diag`).

## CORS

**Option B — قايمة صارمة** (`https://ecommoda-dev.github.io`). انحراف موثّق عن
Step 3 (أداة قراءة → wildcard): الرد فيه اسم العميل وعنوانه ومبلغ التحصيل،
ومستهلكه واحد معروف. الحماية الفعلية `WORKER_SECRET`.

## التوقيت

`Africa/Cairo` بـ`Intl` (`constants` §13) — مصر رجعت UTC+2 يوم 29-10-2026، وأي
إزاحة ثابتة غلط **بلا شكوى**.

## النشر

> 🔴 **قاعدة النشر:** دمج في `main` = `npx wrangler deploy` = **مفعّل ١٠٠٪،
> ومفيش Promote**. push على فرع = نسخة بس. **إضافة/تدوير سر من الداشبورد**
> = نسخة جديدة مش منشورة → **Promote إلزامي**.
> ⛔ **ممنوع تتكتب هنا أي جملة عن «النسخة النشطة دلوقتي»** — مصدرها Version
> History على كلاودفلير، وأي نسخة منها في ملف بتبوظ مع أول دمج.

### خطوات الإنشاء — ⛔ **لسه ما اتعملتش** (الأداة جديدة)

| # | الخطوة | من غيرها |
|---|---|---|
| ① | إنشاء Worker باسم **`in-return-orders-worker`** بالظبط (قاعدة §5.1: اسم الريبو بلا `-worker`) | الرابط في `ECO_WORKERS.inReturn.url` مايردّش |
| ② | ربط Workers Builds على الريبو ده (`main`) | أي push مابينشرش |
| ③ | **`Build watch paths`: chip لـ`index.js` وchip منفصل لـ`wrangler.toml`** (مش الاتنين في سطر واحد) | **مفيش build أبدًا** بلا أي رسالة |
| ④ | **`WORKER_SECRET` = قيمة مجموعة `delivery_cod_ops`** → **Promote** | كل نداء `401` |
| ⑤ | `CLIENT_ID` + `CLIENT_SECRET` → **Promote** | OAuth بيفشل والطابور بيقع |
| ⑥ | تسجيل الأداة عضو في **`delivery_cod_ops`** في `ecommoda-constants` → `references/secret-groups.md` | إجراء التدوير بيتكسر **بصمت** |

> ⚠️ **الخطوة ⑥ خارج الريبو ده** (مهارة `ecommoda-constants`) — مش اتعملت.
> ⚠️ **ومفيش `tool`/`type` يتسجّل** — الأداة مابتكتبش أي صف.
> ⚠️ **`[vars]` في `wrangler.toml` بس** — ممنوع تضيف أو تعدّل `SHOP_DOMAIN`
> بإيدك في الداشبورد (أول push بيدهسها).
> قبل ①–⑤: الصف في الرئيسية بيقول «تعذّر» والحارس بيسمّي «في طريق الرجوع».

## مسائل مفتوحة

- 🔴 **خطوات النشر ①–⑥ فوق** — الأداة جديدة ومحتاجة إنشاء Worker وأسراره.
- 🟡 **`QUEUE_MAX_PAGES = 20` مش مقيس** على `In-Return` — راجع قسم السقوف.
- 🟡 **`read_all_orders` مش من صلاحيات التطبيق** — شوبيفاي بتخفي أي أوردر أقدم
  من ٦٠ يوم بلا خطأ، والمرتجع القاعد من شهرين هو أول اللي بيختفي. بند في
  `?action=diag`. القرار لأحمد.
- 🟡 **مفيش «منذ إمتى وهو `In-Return`»** — مفيش ميتافيلد لوقت تحوّل الحالة،
  والقاعدة ٩ بتقول المدد من D1 (صف `bosta_webhook_events` في أداة المستقبل
  هو المصدر المحتمل — قراءة عابرة للأدوات محتاجة عقد مكتوب في الطرفين). العمود
  المعروض «الوقت منذ التغليف» واسمه بيقول اللي بيقيسه.
- 🟢 الأداة مابتكتبش في D1 — مفيش قيم `tool`/`type` مطلوب تسجيلها.

## بصمة المهارات

| المهارة | الإصدار وقت آخر تعديل |
|---|---|
| ecommoda-worker-builder | **v4.6.1** |
| ecommoda-constants | **v6.5.0** (§1 API Version فقط — باقي البنود ماتراجعتش) |
| ecommoda-order-lifecycle | **v1.11.1** |
| shopify-graphql-helper | **v3.4.0** (بنود ترقية 2026-10 فقط §1B — باقي البنود ماتراجعتش) |
| ecommoda-html-builder | **v10.7.0** ماعدا محرّك الجدول `EcoTable` (الواجهة في ريبو الهب — متولّدة من `docs/build-pages.py`؛ جدول الطابور بيتنقل للمحرّك مع «الجاهز» و«المشحون» مع بعض · 28-12-2026) |

آخر مطابقة: 28-12-2026 · الـ Worker `1.5.0` (سطر worker-builder بس — v4.6.1: سطري diag؛ باقي الصفوف زي ما هي) · قبلها 27-12-2026 · `1.4.0` (ترقية Shopify Admin API 2026-01 → 2026-10)

---

آخر تحديث: 01-11-2026 — `1.0.0` (**أول إصدار** — طلب أحمد: طابور «في طريق
الرجوع» بنفس بنية «المشحون» وقيمة `In-Return`. على بصمة v3.10.0: `shopifyGQL`
بـ`costLog` + `queryCost` · `getAccessToken` بـ retry (⑯) · `diag` بمصفوفة
وبندين منفصلين للتكلفة. ما اتجرّبش على شوبيفاي حقيقية.)

آخر تحديث: 01-11-2026 — 12:00

آخر تحديث: 22-11-2026 — `1.3.0` (طلب أحمد: تصنيف استبدال/استرجاع من دفتر `order.agreements` على `order-lifecycle` v1.11.1 بدل `exchangeLineItems` + `returnFlags`. الواجهة في ريبو الهب v2.9.0. اتجرّب منطق `readCycleTypes` على حالات الدفتر (#66895 · حذف البديل · قطعة بعد مرتجع · NO_AGREEMENT) — **ما اتجرّبش على شوبيفاي حقيقية**، وتكلفة الاستعلام مش مقيسة.)

آخر تحديث: 27-12-2026 — `1.4.0` (ترقية Shopify Admin API 2026-01 → 2026-10 — `SHOPIFY_API_VERSION` بس. المستندات الأربعة (`InReturnQueue` · `CycleTypes` · `MoreAgreements` · `Diag`) اتأكدت على schema 2026-10 بلا تعديل، وفلتري الماكينتين اتجرّبوا قراءة حية. 🟡 `fulfillment` بيرجع `displayFulfillmentStatus` خام — على 2026-10 ممكن يبقى `FULFILLMENT_NOT_REQUIRED`؛ التسمية العربي مكانها الواجهة في ريبو الهب.)

آخر تحديث: 28-12-2026 — `1.5.0` (worker-builder v4.6.1: سطرين جداد في `diag` — اسم الـ Custom App والـ API version المطلوب مقابل الفعلي من هيدر `X-Shopify-API-Version` — من نفس ثابت `SHOPIFY_API_VERSION`. `getAccessToken` (retry) و`queryCost` وحارس `WORKER_SECRET` كانوا موجودين. صفر تغيير في رد `get_in_return_queue`، والـ `min` في الهب ما اترفعش.)

</div>
