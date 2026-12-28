// ══════════════════════════════════════════════════════════════
// §HEADER
// Worker: in-return-orders-worker — EcomModa
// Tool:   طابور «في طريق الرجوع» (In-Return Orders)
//
// skills: worker-builder v4.6.1 · constants v6.5.0 · order-lifecycle v1.9.0
//         · shopify-graphql-helper v3.4.0 · html-builder v8.6.0 — 28-12-2026
//
// 🔴 الأداة دي **مالهاش واجهة مستقلة** — الواجهة الوحيدة هي `In-Return-Orders.html`
//    جوّه `Delivery-COD-Operations-Center`. الريبو ده Worker وبس، بنفس سابقة
//    `Ready-Orders` و`Shipped-Orders` بالحرف (قرار ٨: أداة = Worker + ريبو).
//
// 🔴 **قراءة بحتة — صفر كتابة.** مفيش `metafieldsSet` ومفيش `orderCancel`
//    ومفيش صف D1، **ومفيش `[[d1_databases]]` في `wrangler.toml` أصلاً**.
//    ⛔ أول ما يتضاف أي فعل: الـ binding يترجع (اسمه `DB` **بالحرف**)، و`tool`
//       يتسجّل في `ecommoda-constants` §7.1، و`type` في `log-values.json` بتاع
//       الريبو **في نفس الـ commit** (Rule 7) — مش بعده.
//    ⚠️ ولأنها مابتكتبش، مفيش `get_logs*` ومفيش `get_employees` ومفيش `appId`:
//       نقطة endpoint بلا مستهلك = سطح بلا لازمة (نفس قرار الطابورين التانيين).
//
// 🔴 **بتجيب الحالة خام — والاشتقاق كله في الواجهة، في مكان واحد.**
//    الاستعلام بيسأل عن `In-Return` في الماكينتين وبس؛ الماكينة والتنبيهات
//    والتقسيمة والمبلغ المستحق بيتحسبوا في `shared/dco-rules.js` §QUEUE-RULES.
//    ⛔ ممنوع أي قاعدة اشتقاق تتكتب هنا **وفي الواجهة** مع بعض (درس R1).
//
// 🔴 **ليه الطابور ده موجود:** `ecommoda-order-lifecycle` قاعدة ١٢ بتقول
//    `In-Return` تتعامل زي `Shipped` في العدّ والفلوس، لكن طابور «المشحون»
//    اتبنى على `Shipped` بالحرف (قرار أحمد 15-09-2026) فالمرتجعات اللي في
//    الطريق **كانت برّه أي طابور في الهب**. الطابور ده بيقفل الفجوة من غير ما
//    يلمس تعريف «المشحون» ولا أرقامه.
// ⚠️ و`In-Return` بتتكتب من **مصدرين**: Worker `Bosta-Webhook-Status-Receiver`
//    (حدث RTO · أو EXCHANGE/CUSTOMER_RETURN_PICKUP بعد الحدث 23) وكتابة يدوية
//    من `Order-Status-Updater`. الطابور مايفرّقش — بيقرا القيمة.
// ══════════════════════════════════════════════════════════════
const WORKER_VERSION = '1.5.0';   // 1.5.0: worker-builder v4.6.1 — سطرين diag: Custom App و API version المطلوب·الفعلي (⑨) · صفر تغيير في الطابور
// 1.1.0: returnRequestedAt (عمود «تاريخ الطلب») · 1.2.0: returnKind بتمريرة تانية · 1.3.0: returnKind من دفتر agreements (order-lifecycle v1.11.1 · §2-D) · 1.4.0: Shopify Admin API 2026-01 → 2026-10
const TOOL_LABEL     = 'in_return_orders';   // للتعريف في `diag` بس — **مش** قيمة `tool` في D1

// ══════════════════════════════════════════════════════════════
// §CONSTANTS
// ══════════════════════════════════════════════════════════════

// ─── §CONSTANTS::status — تُنسخ حرفيًا (worker-builder Step 5B) ───
// فرق حرف واحد = فلتر بيرجّع صفر صف **من غير أي خطأ**.
// `Confirmed + Edit` بمسافات حوالين الـ`+` · `WhatsApp-CANCELLED` كابيتال ·
// `In-Return` بشرطة وI وR كابيتال.
const S1_STATUS = {
  NEW_ORDER: 'New Order', CONFIRMED: 'Confirmed',
  WA_CONFIRMED: 'WhatsApp-Confirmed', WA_CANCELLED: 'WhatsApp-CANCELLED',
  CONFIRMED_EDIT: 'Confirmed + Edit', PENDING_EDIT: 'Pending Edit',
  READY: 'Ready', SHIPPED: 'Shipped', IN_RETURN: 'In-Return',
  DELIVERED: 'Delivered', RETURNED: 'Returned', CANCELLED: 'Cancelled',
};
const S2_STATUS = {
  CONFIRMED_RETURN: 'Confirmed + RETURN', CONFIRMED_EXCHANGE: 'Confirmed + EXCHANGE',
  READY: 'Ready', SHIPPED: 'Shipped', IN_RETURN: 'In-Return', RETURNED: 'Returned',
};

// ─── §CONSTANTS::caps — سلسلة السقوف التلاتة (worker-builder ⑪) ───
// ① الواجهة    CHUNK           = —    ← مفيش دفعة: الأداة **عرض بحت**
// ② الـ Worker  MAX_BATCH       = —    ← مفيش endpoint بياخد مصفوفة عناصر
// ③ شوبيفاي     QUEUE_PAGE_SIZE = 40   ← **تكلفة، مش عدد**
//
// 🔴 **ليه ٤٠:** نفس شكل الاستعلام بالحرف بتاع `shipped-orders-worker` (١١
//    ميتافيلد + حقلين سكالر)، والقياس الحيّ الوحيد لشكل قريب منه هو
//    `package-transfer-to-office` (٥٠ نود × ١٠ ميتافيلد، 15-09-2026، بلا
//    `MAX_COST_EXCEEDED`). الاستعلام اللي تكلفته أعلى من السقف **بيترفض
//    بالكامل** مش بيتقص — فالنزول عن ٥٠ آمن بالتعريف والطلوع محتاج قياس.
// ⛔ متطلّعهاش من غير ما تقرا `actualQueryCost` فعليًا — ورد الـ endpoint
//    و`?action=diag` بيعرضوه (`queryCost`) عشان القياس مايبقاش تخمين.
const QUEUE_PAGE_SIZE = 40;

// حارس حلقة **مش سقف بيانات** — لو اتضرب، الرد بيقول `truncated: true`
// والواجهة بتطلّع بانر أصفر منفصل عن بانر الفشل.
// 🔴 **مصدر الحالة (⑪ ⑤):** `In-Return` حالة **عابرة بتتراكم لحد ما حد يسجّل
//    `Returned`** — نفس طبيعة `Shipped` مش `Ready`. فالرقم اتشتق من طابور
//    «المشحون» (٢٠ صفحة) مش من «الجاهز» (١٢). ⚠️ **ومش مقيس على الحالة دي
//    نفسها** — حجمها الحقيقي لسه مجهول؛ أول فتح بعد النشر هو القياس، وبند
//    الاقتطاع (`truncated`) هو اللي هيقول لو الرقم صغير.
//    ٤٠ × ٢٠ = ٨٠٠ أوردر لكل ماكينة.
// ⚠️ والاقتطاع لو حصل **بيتقال ببانر منفصل** — طابور مقطوع في صمت معناه
//    مرتجعات في الطريق محدش شايفها.
const QUEUE_MAX_PAGES = 20;

// ─── §CONSTANTS::floor — 🔴 أرضية تاريخ الطابور (قرار أحمد 17-09-2026) ───
//
// 🔴 **الطابور بيبدأ من أوردرات `01/04/2026` وطالع** — واللي أقدم من كده
//    **مابيتجابش من شوبيفاي أصلاً**. **نفس القيمة ونفس الدالة بالحرف في
//    `ready-orders-worker` و`shipped-orders-worker`** — أرضيات مختلفة في
//    طوابير على نفس الشاشة بتخلّي الأرقام بتتقري بقواعد مختلفة.
// ⚠️ **ودي فلترة زيادة في الاستعلام** — والقاعدة «الاستعلام بيسأل عن الحالة
//    وبس» اتكتبت ضد فلتر **تشغيلي** (زون · مندوب · تغليف) يخلّي أوردر شغّال
//    **يختفي في صمت**. الأرضية نوع تاني: قرار أحمد إن اللي قبل التاريخ ده
//    **مش شغل المحطة** أصلاً.
// 🔴 **والاستبعاد مُعلَن مش صامت** — الأرضية بترجع في **رد الـ endpoint نفسه**
//    (`minCreatedAt` · `minCreatedDay`)، والواجهة بتكتبها فوق الطابور،
//    و`?action=diag` بيعرضها.
// ⛔ **وأي تعديل هنا ينزل على الطابورين التانيين في نفس التمريرة** (درس R1).
const QUEUE_MIN_CREATED_DAY = '2026-04-01';

const SHOPIFY_API_VERSION = '2026-10';   // `ecommoda-constants` §1 — صريح دايمًا

// ══════════════════════════════════════════════════════════════
// §CORS — Option B (قايمة صارمة)
// ══════════════════════════════════════════════════════════════
//
// ⚠️ **انحراف موثّق عن `ecommoda-worker-builder` Step 3.** القاعدة بتقول
//    أداة قراءة-فقط → Option A (wildcard). الأداة دي قراءة بحتة فعلاً،
//    **ومع ذلك على Option B** — والسبب مش الكتابة: الرد بيحمل **اسم العميل
//    وعنوانه ومحافظته ومبلغ التحصيل** لكل أوردر، ومستهلكه **واحد معروف**
//    (الهب)، فالقايمة الصارمة تكلفتها صفر ومكسبها حقيقي.
// ⚠️ الحماية الفعلية لسه `WORKER_SECRET` — الـ CORS بيحمي متصفح، مش سيرفر.
const ALLOWED_ORIGINS = ['https://ecommoda-dev.github.io'];
function getCORS(request) {
  const origin  = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin':  allowed,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}

// ══════════════════════════════════════════════════════════════
// §HELPERS
// ══════════════════════════════════════════════════════════════
function json(data, status = 200, request = null) {
  const headers = { 'Content-Type': 'application/json' };
  Object.assign(headers, request ? getCORS(request) : { 'Access-Control-Allow-Origin': ALLOWED_ORIGINS[0] });
  return new Response(JSON.stringify(data), { status, headers });
}

// ─── §HELPERS::time — توقيت القاهرة **يتحسب** مايتكتبش ثابت ───
// (`ecommoda-constants` §13 — نفس الدوال بالحرف في الـ Worker وفي الواجهة)
// ⚠️ مصر رجعت UTC+2 يوم 29-10-2026 — أي إزاحة مكتوبة ثابت بتبقى غلط
//    **من غير ما الأداة تشتكي**، وده بالظبط سبب القاعدة دي.
const CAIRO_TZ = 'Africa/Cairo';
const _cairoFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: CAIRO_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function cairoParts(d) {
  const o = {};
  for (const p of _cairoFmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = p.value;
  if (o.hour === '24') o.hour = '00';   // حارس: بعض المحركات بترجّع 24
  return o;
}
function cairoDate() { const p = cairoParts(new Date()); return `${p.year}-${p.month}-${p.day}`; }

// ─── §HELPERS::time::cairoDayStartUtcISO ───
// 🔴 **بتحوّل «يوم بتوقيت القاهرة» للحظة UTC اللي بيبدأ عندها** —
//    `2026-04-01` بتوقيت القاهرة = `2026-03-31T22:00:00Z` (والإزاحة
//    **محسوبة** من `Intl`، مش مكتوبة ثابت).
// ⛔ **وممنوع نبعت `created_at:>=2026-04-01` كده على طول**: تفسير التاريخ
//    المجرّد عند شوبيفاي **مش مضمون** إنه بتوقيت المتجر، ولو اتفسّر UTC،
//    أوردرات أول ساعات يوم `01/04` بتوقيت القاهرة **بتقع بره الأرضية** وبتختفي
//    — يوم ناقص بضع ساعات، **بلا أي رسالة**.
// ⚠️ والدورتين مقصودتين: الأولى بتجيب الإزاحة عند لحظة تقريبية، والتانية
//    بتصحّحها لو اللحظة دي وقعت على الجهة التانية من تحويل التوقيت الصيفي.
// ⚠️ **ونفس الدالة بالحرف في `ready-orders-worker` و`shipped-orders-worker`.**
function cairoDayStartUtcISO(day) {
  const [y, m, d] = String(day).split('-').map(Number);
  const wanted = Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0);
  let ts = wanted;
  for (let i = 0; i < 2; i++) {
    const p = cairoParts(new Date(ts));
    const asIfUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
    ts = wanted - (asIfUtc - ts);
  }
  return new Date(ts).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// ─── §HELPERS::assertEnv ───
// ⚠️ **مفيش `DB` في القايمة** — الأداة مابتلمسش D1 خالص. لو اتضاف فعل يومًا،
//    الـ binding بيترجع هنا وفي `wrangler.toml` **مع بعض**.
const ENV_REQUIRED = { shopify: ['SHOP_DOMAIN', 'CLIENT_ID', 'CLIENT_SECRET'] };
function assertEnv(env, ...groups) {
  const missing = [];
  for (const g of groups) {
    for (const key of (ENV_REQUIRED[g] || [])) {
      if (env[key] === undefined || env[key] === null || String(env[key]).trim() === '') missing.push(key);
    }
  }
  if (missing.length) {
    throw new Error(
      `متغيرات ناقصة في الـ Worker: ${missing.join('، ')} — ضِفها من ` +
      `Dashboard → Settings → Variables ثم **Promote** النسخة. (شغّل ?action=diag)`
    );
  }
}

// ─── §HELPERS::secretFingerprint — بصمة قصيرة لسر المجموعة ───
// (`ecommoda-constants` → `references/secret-groups.md`)
// الطول لوحده **مش كافي** لإثبات إن أعضاء المجموعة شايلين نفس القيمة — سرّين
// مختلفين بنفس الطول شكلهم واحد. البصمة بتكشف الحالتين اللي بيوقّعوا الناس:
// ① عضو لسه على السر القديم ② السر اتضاف والـ Promote ما اتعملش.
// ⛔ ٨ خانات hex من SHA-256 — **مش** قابلة لاسترجاع القيمة.
async function secretFingerprint(secret) {
  if (!secret) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(buf)].slice(0, 4)
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

// ══════════════════════════════════════════════════════════════
// §SHOPIFY
// ══════════════════════════════════════════════════════════════

// ─── §SHOPIFY::getAccessToken — ⑯ ② بانضباط `shopifyGQL` ───
// التوكن مشترك بين كل Workers الستاك (نفس الـ Custom App) — والهب بيفتح
// الطوابير بالتوازي، فالفشل العابر لازم يتعافى بدل ما يتحوّل لفشل جماعي.
// ⚠️ `OAUTH_MAX_ATTEMPTS` اسم مقصود — وصفة الجرد `W-oauth-no-retry` بتدوّر
//    عليه بالاسم (و`MAX_ATTEMPTS` بتاعة `shopifyGQL` تحت كانت هتخلّي الفحص
//    يعدّي غلط).
const OAUTH_MAX_ATTEMPTS = 3;

async function getAccessToken(env) {
  let lastErr = null;
  for (let attempt = 1; attempt <= OAUTH_MAX_ATTEMPTS; attempt++) {
    try {
      const resp = await fetch(
        `https://${env.SHOP_DOMAIN}/admin/oauth/access_token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id:     env.CLIENT_ID,
            client_secret: env.CLIENT_SECRET,
            grant_type:    'client_credentials',
          }),
        }
      );
      if (!resp.ok) {
        const retriable = resp.status === 429 || resp.status >= 500;
        lastErr = new Error(`OAuth failed: ${resp.status}`);
        if (retriable && attempt < OAUTH_MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 700 * attempt)); continue; }
        throw lastErr;
      }
      const data = await resp.json();
      if (!data.access_token) throw new Error('OAuth: No access_token in response');
      return data.access_token;
    } catch (e) {
      lastErr = e;
      if (attempt < OAUTH_MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 400 * attempt)); continue; }
      throw lastErr;
    }
  }
  throw lastErr || new Error('OAuth: unknown failure');
}

// ─── §SHOPIFY::shopifyGQL — العقد الإلزامي، النسخة القانونية (shopify-graphql-helper v2.4.0) ───
// أي فشل بيترمي: ① شبكة ② HTTP status ③ رد مش JSON ④ data.errors ⑤ data فاضية.
// ⚠️ ④ هو الخطير: استعلام بيترفض على مستوى الحقل بيرجّع
//    {"errors":[…],"data":null} — وكود بيقرا `data.orders` بس بيقرا ده
//    **طابور فاضي** بدل خطأ.
// ⑥ التكلفة رقمين: `throttleStatus` (الرصيد المتبقي) و`actualQueryCost`
//    (النداء ده كلّف قد إيه) — والاتنين بيتعرضوا في `diag` (⑮).
let _lastThrottle = null, _lastQueryCost = null;
async function shopifyGQL(env, token, query, variables = {}, opName = 'shopify', costLog = null) {
  const MAX_ATTEMPTS = 3;
  let lastErr = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let resp, text;
    try {
      resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body:    JSON.stringify({ query, variables }),
      });
      text = await resp.text();
    } catch (e) {
      lastErr = new Error(`${opName}: فشل الاتصال بشوبيفاي — ${e.message}`);
      if (attempt < MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 400 * attempt)); continue; }
      throw lastErr;
    }

    if (!resp.ok) {
      const retriable = resp.status === 429 || resp.status >= 500;
      lastErr = new Error(`${opName}: شوبيفاي ردّت HTTP ${resp.status} — ${text.slice(0, 180)}`);
      if (retriable && attempt < MAX_ATTEMPTS) { await new Promise(r => setTimeout(r, 700 * attempt)); continue; }
      throw lastErr;
    }

    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error(`${opName}: رد شوبيفاي مش JSON صالح — ${text.slice(0, 180)}`); }

    if (Array.isArray(data.errors) && data.errors.length) {
      const codes = data.errors.map(e => e?.extensions?.code).filter(Boolean);
      lastErr = new Error(
        `${opName}: ${data.errors.map(e => e.message).join(' | ')}` +
        (codes.length ? ` [${codes.join(',')}]` : '')
      );
      if (codes.includes('THROTTLED') && attempt < MAX_ATTEMPTS) {
        await new Promise(r => setTimeout(r, 1200 * attempt)); continue;
      }
      throw lastErr;
    }

    if (!data.data) throw new Error(`${opName}: رد شوبيفاي بدون data — ${text.slice(0, 180)}`);

    if (data.extensions?.cost) {
      const c = data.extensions.cost;
      if (c.throttleStatus) _lastThrottle = c.throttleStatus;
      _lastQueryCost = { op: opName, requested: c.requestedQueryCost ?? null, actual: c.actualQueryCost ?? null };
      if (costLog) costLog.push({ op: opName, requested: c.requestedQueryCost ?? null, actual: c.actualQueryCost ?? null });
    }
    return data;
  }
  throw lastErr || new Error(`${opName}: فشل غير معروف`);
}

// ─── §DIAG::shopifyApp — سطرين إلزاميين في `?action=diag` (worker-builder Step 5A ⑨) ───
// ① أنهي Custom App الـ Worker واخد منه صلاحياته ② الإصدار المطلوب ↔ اللي شوبيفاي نفّذت بيه فعلًا.
// مستقلة بنداءها: مابتحتاجش تعديل في `shopifyGQL`، ومابترميش — الفشل سطر أحمر لوحده.
// منسوخة كما هي من `templates/worker-skeleton.js` — والإصدار من نفس ثابت `SHOPIFY_API_VERSION`.
async function diagShopifyApp(env, token, apiVersion) {
  const A = 'تطبيق شوبيفاي (Custom App)', V = 'شوبيفاي API version';
  try {
    const resp = await fetch(`https://${env.SHOP_DOMAIN}/admin/api/${apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
      body: JSON.stringify({ query: '{ currentAppInstallation { app { title apiKey } } }' }),
    });
    const served = resp.headers.get('X-Shopify-API-Version');
    const version = {
      ok: served === apiVersion, label: V,
      detail: served
        ? `المطلوب ${apiVersion} · الفعلي ${served}` + (served === apiVersion ? '' : ' — الأداة شغّالة على إصدار غير المكتوب في الكود')
        : `المطلوب ${apiVersion} · شوبيفاي ما رجّعتش الهيدر X-Shopify-API-Version`,
    };
    const data = await resp.json().catch(() => null);
    const app = data?.data?.currentAppInstallation?.app;
    const why = data?.errors?.map?.(e => e.message).join(' | ') || `HTTP ${resp.status}`;
    return [
      { ok: !!app?.title, label: A, detail: app?.title ? `${app.title} · Client ID ${app.apiKey}` : `تعذّر — ${why}` },
      version,
    ];
  } catch (e) {
    return [{ ok: false, label: A, detail: e.message }, { ok: false, label: V, detail: `المطلوب ${apiVersion} · ${e.message}` }];
  }
}

// ══════════════════════════════════════════════════════════════
// §QUEUE — طابور «في طريق الرجوع»
// ══════════════════════════════════════════════════════════════
//
// 🔴 **الاستعلام بيسأل عن الحالة + أرضية التاريخ وبس.** مفيش أي شرط
//    تشغيلي تاني في الـ `query` — لا زون ولا مندوب ولا تغليف. السبب مش
//    تبسيط:
//    ① الأداة **عرض بحت** ومالهاش بوابة كتابة تحمي حد من حاجة.
//    ② الفلترة الزيادة في الاستعلام معناها أوردر **بيختفي في صمت** —
//       والموظف بيسأل «الأوردر ده فين؟» ومفيش إجابة. القاعدة هنا:
//       **يبان وعليه علامة**، مش يختفي (قاعدة ١٣ و١٤ في `order-lifecycle`).
// ⚠️ **والأرضية (`created_at`) استثناء مُعلَن بقرار أحمد 17-09-2026** (الشرح
//    عند `QUEUE_MIN_CREATED_DAY` فوق).
//
// ⚠️ **وممنوع فلتر على ميتافيلد مش قابل للفلترة.** `package_whereabouts_s1`
//    مثلاً بيتجاهَل **في صمت** ويرجّع المتجر كله (١٠٬٠٠٠ صف — مقيس
//    15-09-2026). الحقول المستخدمة في الفلتر هنا اتنين بس وهما **مؤكَّدين
//    قابلين للفلترة**: `custom.manual_status` و`custom.status_2_r_e`
//    (`ecommoda-constants` §1 — ٥/٥ مستهلكة).
//    ⚠️ **وقيمة `In-Return` (بشرطة) محتاجة تنصيص** — الاستعلام بيتبني
//    بعلامات تنصيص حوالين القيمة زي الطابورين التانيين. ⛔ **ما اتجرّبش على
//    شوبيفاي حقيقية** — أول فتح بعد النشر هو الاختبار الفعلي، و`diag` بيقول
//    لو الرد رجع بصفوف غلط.
const ORDER_FIELDS = `
  id
  legacyResourceId
  name
  createdAt
  cancelledAt
  displayFulfillmentStatus
  displayFinancialStatus
  currentSubtotalLineItemsQuantity
  currentTotalPriceSet { shopMoney { amount currencyCode } }
  shippingAddress { name address1 address2 city province }
  zone:    metafield(namespace: "custom", key: "zone") { value }
  courier: metafield(namespace: "custom", key: "courier") { value }
  s1:      metafield(namespace: "custom", key: "manual_status") { value }
  s2:      metafield(namespace: "custom", key: "status_2_r_e") { value }
  p1:      metafield(namespace: "custom", key: "s1_packing_date_time") { value }
  p2:      metafield(namespace: "custom", key: "s2_packing_date_time") { value }
  pb1:     metafield(namespace: "custom", key: "s1_packed_by") { value }
  pb2:     metafield(namespace: "custom", key: "s2_packed_by") { value }
  tr1:     metafield(namespace: "custom", key: "bosta_tracking_number_s1") { value }
  tr2:     metafield(namespace: "custom", key: "bosta_tracking_number_s2") { value }
  tr0:     metafield(namespace: "custom", key: "bosta_tracking_number") { value }
  # 🔴 دورات الاسترجاع/الاستبدال — لعمود «تاريخ الطلب» (v1.1.0). تتطلب read_returns.
  #    reverse: true + first: 10 = **أحدث** ١٠ دورات (مش الأقدم) — الأوردر ممكن يفتح
  #    أكتر من دورة، والمطلوب تاريخ **آخر** واحدة (order-lifecycle Rule 15).
  #    ⚠️ بنجيب createdAt وstatus بس — **مفيش** exchangeLineItems/returnLineItems
  #    (~١٠٨ نقطة للأوردر — shopify-graphql-helper Step 10) عشان سقف الصفحة (٤٠) يفضل آمن.
  returns(first: 10, reverse: true) { nodes { id name createdAt status } }
`;

const QUEUE_QUERY = `
query InReturnQueue($q: String!, $after: String, $n: Int!) {
  orders(first: $n, query: $q, sortKey: CREATED_AT, reverse: true, after: $after) {
    nodes { ${ORDER_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;

// ─── §QUEUE::latestReturn — آخر Return request على الأوردر ───
// 🔴 Rule 15: الدورات **بتترتّب بـ`createdAt`** (مش بموضع المصفوفة)، والمقروء
//    **أحدث دورة غير ملغية** — `CANCELED`/`DECLINED` عمرها ما بقت دورة حقيقية.
//    ⚠️ «تاريخ الطلب» = لحظة إنشاء الـ Return على شوبيفاي (`Return.createdAt`)،
//    مش `requestApprovedAt` ولا `closedAt`.
//    ⚠️ أوردر S1 = In-Return (RTO) عادةً مالوش Return أصلاً → `null` (الواجهة بتعرض «—»،
//    وده **مش** خطأ ولا علامة مراجعة).
function latestReturn(o) {
  const all = (o.returns?.nodes || []).filter(r => r && r.createdAt);
  const live = all.filter(r => !['CANCELED', 'DECLINED'].includes(r.status));
  live.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return { latest: live[live.length - 1] || null, count: live.length };
}

// ─── §QUEUE::cycleTypes — استبدال ولا استرجاع؟ (v1.3.0 · order-lifecycle v1.11.1 · §2-D) ───
// 🔴 قاعدة 8 (اتكتبت من جديد 22-11-2026): النوع من **دفتر المبيعات `order.agreements`** —
//    مش من `exchangeLineItems` ومش من S2. الـ Order Edit بيغيّر نوع الدورة من غير ما يلمس
//    الـ Return (استبدال اتحذف بديله = مرتجع · مرتجع اتضافت له قطعة = استبدال).
//    `exchangeLineItems` بقت بتقول «اتعمل كإيه» بس، والفاضية فيها **مش دليل استرجاع**.
// 🔴 **النوع النهائي (`finalType`) هو اللي بيتعرض** — والـ `createdType` بيتحفظ للمراجعة:
//    `createdType ≠ finalType` = `TYPE_CONFLICT` (علامة، **مش** نقل — قاعدة 13).
// 🔴 **الدفتر بيتقرا كله:** `agreements(first: 50)` **و** `hasNextPage` — `first: 10` كان بيضيّع
//    **آخر** سجل (يعني أحدث Return) على أوردر فيه أكتر من ١٠ سجلات (#66880). دفتر ناقص =
//    مفيش تصنيف (`null`)، **مش** تصنيف من نص الدفتر.
// 🔴 **`ProductSale { lineItem { id } }` إلزامي** — من غيره استثناء «السالب على سطر قديم»
//    (v1.11.1 · #66895) مابيشتغلش وبترجع النتيجة الغلط من غير أي error.
// ⚠️ **الشرايح ≤ ٨ أوردرات** (١٠ بتتخطّى سقف الاستعلام ١٠٠٠). **التكلفة الفعلية مش مقيسة** —
//    بتتسجّل في `queryCost` (op = `cycleTypes`) فاقرأها قبل ما تكبّر الشريحة.
// ⚠️ **فشل التمريرة دي ما بيوقّعش الطابور** — النوع بس بيبقى غير معروف (`returnKind: null`)
//    والواجهة بترجع للتسمية العامة، و`returnKindError` بيقول السبب في الرد.
const CYCLE_TYPES_CHUNK = 8;
const AGREEMENTS_MAX_PAGES = 10;   // حارس حلقة — ٥٠٠ سجل لأوردر واحد أكتر من أي واقع
const AGREEMENT_NODE_FIELDS = `
    id reason happenedAt
    ... on ReturnAgreement { return { id } }
    sales(first: 50) { nodes { actionType lineType quantity ... on ProductSale { lineItem { id } } } }`;
const CYCLE_TYPES_QUERY = `
query CycleTypes($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Order {
      id name
      returns(first: 10, reverse: true) { nodes { id status createdAt closedAt } }
      agreements(first: 50) {
        pageInfo { hasNextPage endCursor }
        nodes {${AGREEMENT_NODE_FIELDS}
        }
      }
    }
  }
}`;
const MORE_AGREEMENTS_QUERY = `
query MoreAgreements($id: ID!, $after: String!) {
  node(id: $id) {
    ... on Order {
      agreements(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {${AGREEMENT_NODE_FIELDS}
        }
      }
    }
  }
}`;

// §SHARED::readCycleTypes — v1.11.1 (نسخة من `classification-rules.md` §2-D بالحرف)
const gidNum = gid => Number(String(gid).split('/').pop());
const byTimeThenId = (ta, tb, a, b) => String(ta).localeCompare(String(tb)) || (gidNum(a.id) - gidNum(b.id));
function readCycleTypes(order) {
  if (order.agreements?.pageInfo?.hasNextPage) {
    throw new Error(`AGREEMENTS_TRUNCATED on ${order.name} — paginate before classifying`);
  }
  // PRODUCT only — FEE / SHIPPING sales carry quantity = null (#66869)
  const productSales = ag => (ag.sales?.nodes || []).filter(s => s.lineType === 'PRODUCT');
  const outgoingQty  = ag => productSales(ag)
    .filter(s => s.actionType === 'ORDER' && s.quantity > 0)
    .reduce((n, s) => n + s.quantity, 0);

  const ags = [...(order.agreements?.nodes || [])]
    .sort((a, b) => byTimeThenId(a.happenedAt, b.happenedAt, a, b));
  const cycles = (order.returns?.nodes || [])
    .filter(r => !['CANCELED', 'DECLINED'].includes(r.status))
    .sort((a, b) => byTimeThenId(a.createdAt, b.createdAt, a, b));

  return cycles.map(r => {
    const i = ags.findIndex(a => a.reason === 'RETURN' && a.return?.id === r.id);
    if (i === -1) return { returnId: r.id, createdType: null, finalType: null, flags: ['NO_AGREEMENT'] };

    // سطور كانت موجودة **قبل** سجل الـ RETURN ده — السالب عليها = الأوردر الأصلي بيصغر
    // مش جانب الخارج من الدورة (#66895 · v1.11.1).
    const before  = new Set(ags.slice(0, i)
      .flatMap(a => productSales(a).map(s => s.lineItem?.id)).filter(Boolean));
    const editQty = ag => productSales(ag)
      .filter(s => s.actionType === 'ORDER' || s.actionType === 'RETURN')
      .filter(s => !(s.quantity < 0 && before.has(s.lineItem?.id)))
      .reduce((n, s) => n + (s.quantity || 0), 0);

    const nextRet = ags.findIndex((a, j) => j > i && a.reason === 'RETURN');
    const edits   = ags.slice(i + 1, nextRet === -1 ? ags.length : nextRet)
                       .filter(a => a.reason === 'ORDER_EDIT');      // REFUND وغيره بيتتجاهل
    const created = outgoingQty(ags[i]);
    const net     = created + edits.reduce((n, a) => n + editQty(a), 0);
    const createdType = created > 0 ? 'EXCHANGE' : 'RETURN';
    const finalType   = net     > 0 ? 'EXCHANGE' : 'RETURN';

    const flags = [];
    if (edits.length)              flags.push('EDITED_AFTER_RETURN');
    if (createdType !== finalType) flags.push('TYPE_CONFLICT');
    const afterClose = r.closedAt ? edits.filter(a => a.happenedAt > r.closedAt) : [];
    if (afterClose.length)                   flags.push('EDIT_AFTER_CLOSE');
    if (afterClose.length && nextRet !== -1) flags.push('EDIT_BETWEEN_CYCLES');

    return { returnId: r.id, createdType, finalType, outgoingQty: net, flags };
  });
}

// بيكمّل صفحات الدفتر لأوردر واحد لحد `hasNextPage = false` (أو الحارس) — الدفتر الناقص مايتصنّفش منه.
async function completeAgreements(env, token, order, costLog) {
  let pages = 0;
  while (order.agreements?.pageInfo?.hasNextPage && pages < AGREEMENTS_MAX_PAGES) {
    const data = await shopifyGQL(env, token, MORE_AGREEMENTS_QUERY,
      { id: order.id, after: order.agreements.pageInfo.endCursor }, 'cycleTypesMore', costLog);
    const more = data.data?.node?.agreements;
    if (!more) throw new Error(`cycleTypesMore: رد شوبيفاي بلا agreements على ${order.name}`);
    order.agreements = {
      pageInfo: more.pageInfo,
      nodes: [...(order.agreements.nodes || []), ...(more.nodes || [])],
    };
    pages++;
  }
}

// gid **الأوردر** → { type: 'RETURN'|'EXCHANGE'|null, flags: [...] } لأحدث دورة غير ملغية.
// ⚠️ أي أوردر فشل تصنيفه (دفتر ناقص مثلاً) **بيتساب بره الـ Map** = نوعه مجهول، مش بيوقّع الباقي.
async function fetchCycleTypes(env, token, gids, costLog, errors) {
  const out = new Map();
  for (let i = 0; i < gids.length; i += CYCLE_TYPES_CHUNK) {
    const chunk = gids.slice(i, i + CYCLE_TYPES_CHUNK);
    const data = await shopifyGQL(env, token, CYCLE_TYPES_QUERY, { ids: chunk }, 'cycleTypes', costLog);
    const nodes = data.data?.nodes;
    if (!Array.isArray(nodes)) throw new Error('cycleTypes: رد شوبيفاي بلا nodes');
    for (const n of nodes) {
      if (!n?.id) continue;
      try {
        await completeAgreements(env, token, n, costLog);
        const cycles = readCycleTypes(n);
        const last = cycles[cycles.length - 1];
        if (last) out.set(n.id, { type: last.finalType, flags: last.flags });
      } catch (e) { errors.push(e.message); }
    }
  }
  return out;
}

// ─── §QUEUE::shapeOrder ───
// ⚠️ الشكل ده **عقد مع الواجهة**: `ecoShapeRow` و`ecoFlags` و`ecoCod` في
//    `shared/dco-rules.js` بيقروا المفاتيح دي **بالاسم**. تغيير اسم مفتاح هنا
//    = عمود بيرجع `—` على كل صف **بلا أي خطأ في الكونسول**.
//    (نفس الشكل بالحرف بتاع `shipped-orders-worker` 1.2.0.)
// 🔴 **`orderId` رقمي إلزامي** (worker-builder Step 5 § Numeric Order ID) —
//    الواجهة بتبني بيه رابط الأدمن، والـ `gid` مايبنيش رابط.
function shapeOrder(o, kinds = null) {
  const { latest: lastReturn, count: returnCycles } = latestReturn(o);
  return {
    orderId:   o.legacyResourceId || (o.id ? String(o.id).split('/').pop() : null),
    orderGid:  o.id,
    orderName: o.name,
    createdAt: o.createdAt,
    cancelledAt: o.cancelledAt || null,
    fulfillment: o.displayFulfillmentStatus || null,
    financial:   o.displayFinancialStatus   || null,
    customer:  o.shippingAddress?.name || null,
    address1:  o.shippingAddress?.address1 || null,
    address2:  o.shippingAddress?.address2 || null,
    city:      o.shippingAddress?.city || null,
    province:  o.shippingAddress?.province || null,
    itemsQty:  o.currentSubtotalLineItemsQuantity ?? null,
    // 🔴 `currentTotalPriceSet` مش `totalPriceSet` — التاني بيمسك القيمة
    //    **الأصلية** وبيفضل زي ما هو بعد أي تعديل أو مرتجع
    //    (`order-lifecycle` قاعدة ٣). وأهم هنا من أي طابور تاني: الأوردر
    //    راجع، والقيمة الحالية هي اللي تفرق.
    total:     o.currentTotalPriceSet?.shopMoney?.amount ?? null,
    currency:  o.currentTotalPriceSet?.shopMoney?.currencyCode ?? null,
    zone:      o.zone?.value    || null,
    courier:   o.courier?.value || null,
    s1:        o.s1?.value      || null,
    s2:        o.s2?.value      || null,
    packedAtS1: o.p1?.value     || null,
    packedAtS2: o.p2?.value     || null,
    packedByS1: o.pb1?.value    || null,
    packedByS2: o.pb2?.value    || null,
    // 🔴 **رقم التتبع: الجديد أولاً، والقديم fallback مُعلَن.**
    //    `custom.bosta_tracking_number` **بيتوقف** ومحلّه `…_s1`/`…_s2`.
    // ⚠️ والاختيار **بماكينة الصف** (في الواجهة): صف S2 بياخد `…_s2`. أخد
    //    رقم S1 لصف S2 معناه رقم تتبع **شحنة تانية** على نفس الأوردر.
    trackingS1: o.tr1?.value || null,
    trackingS2: o.tr2?.value || null,
    trackingLegacy: o.tr0?.value || null,
    // 🟢 v1.1.0 — إضافة بحتة (مفيش مفتاح اتغيّر)، فمفيش داعي لرفع `min` في الواجهة.
    returnRequestedAt: lastReturn?.createdAt || null,   // تاريخ آخر Return request
    returnName:        lastReturn?.name      || null,   // مثلاً #62855-R2
    returnStatus:      lastReturn?.status    || null,
    returnCycles,                                       // عدد الدورات غير الملغية (>1 = أكتر من دورة)
    // 🟢 v1.3.0 — نوع **أحدث** دورة غير ملغية من دفتر المبيعات (order-lifecycle v1.11.1 · §2-D):
    //    `exchange` | `return` | `null` (مفيش دورة · NO_AGREEMENT · دفتر ناقص · التمريرة فشلت).
    //    ⚠️ `return` دلوقتي **مؤكَّدة** من الدفتر (كانت `return_unconfirmed` في 1.2.0 من `exchangeLineItems`).
    returnKind: !lastReturn || !kinds || !kinds.has(o.id)
      ? null
      : (kinds.get(o.id).type === 'EXCHANGE' ? 'exchange'
        : kinds.get(o.id).type === 'RETURN' ? 'return' : null),
    // أعلام الدورة (`TYPE_CONFLICT` · `EDITED_AFTER_RETURN` · `EDIT_AFTER_CLOSE` · `EDIT_BETWEEN_CYCLES` ·
    // `NO_AGREEMENT`) — **بتتعلّم ومابتتحرّكش** (قاعدة 13). `[]` لو الدورة نضيفة أو مجهولة.
    returnFlags: (lastReturn && kinds && kinds.get(o.id)?.flags) || [],
  };
}

// ─── §QUEUE::queueQ — شرط الحالة + أرضية التاريخ ─────────────
// 🔴 **مكان واحد بيركّب الاستعلام للماكينتين** — سطران منفصلين كانوا
//    هيخلّوا أرضية تتحط على S1 وتتنسى على S2، والنتيجة طابور **نصه
//    مفلتر ونصه لأ** بلا أي خطأ.
// ⚠️ **والتاريخ بين علامتي تنصيص** — القيمة فيها `:` و`-` وليهم معنى في
//    صيغة البحث.
function queueQ(since, statusClause) {
  return `created_at:>='${since}' AND ${statusClause}`;
}

// ⑮ كل صفحة بتسجّل تكلفتها في `costLog`، والتجميع **لكل استعلام لوحده**
//    (مش رقم مجمّع) — عشان لو `truncated` ظهرت نعرف أنهي استعلام السبب.
async function fetchStatusPage(env, token, q, opName) {
  const out = [];
  const costLog = [];
  let after = null, pages = 0, truncated = false;
  while (pages < QUEUE_MAX_PAGES) {
    const data = await shopifyGQL(env, token, QUEUE_QUERY,
      { q, after, n: QUEUE_PAGE_SIZE }, opName, costLog);
    const conn = data.data?.orders;
    // ⚠️ الرد الناجح بلا `orders` = عقد اتكسر، **مش** طابور فاضي.
    if (!conn) throw new Error(`${opName}: رد شوبيفاي بلا \`orders\``);
    out.push(...(conn.nodes || []));
    pages++;
    if (!conn.pageInfo?.hasNextPage) break;
    after = conn.pageInfo.endCursor;
    if (pages >= QUEUE_MAX_PAGES) truncated = true;
  }
  const actuals = costLog.map(c => c.actual).filter(n => typeof n === 'number');
  const cost = {
    op: opName, pages, truncated,
    requested: costLog[0]?.requested ?? null,                       // تكلفة الصفحة الأولى المطلوبة
    actualMax: actuals.length ? Math.max(...actuals) : null,        // أغلى صفحة فعليًا
  };
  return { nodes: out, truncated, cost };
}

// ─── §QUEUE::handleQueue ───
// بيجيب **الماكينتين** بالتوازي: `manual_status = In-Return` (الشحنة الأصلية —
// بيتكتب من حدث RTO) و`status_2_r_e = In-Return` (دورة الاستبدال/الاسترجاع).
//
// 🔴 **الطابور ده مابيلمسش «المشحون»** — `Shipped` و`In-Return` قيمتين
//    منفصلتين، وطابور «المشحون» لسه على `Shipped` بالحرف. الأوردر بينتقل من
//    طابور لطابور لما حالته تتغيّر (RTO → `In-Return`)، ومابيتعدّش في الاتنين.
// ⚠️ **أوردر ممكن يرجع في الماكينتين** (S1 و S2 الاتنين `In-Return`) —
//    بيتدمج بالـ id (مش بيتكرر)، والواجهة هي اللي بتقرر الماكينة وبتعلّم على
//    الحالة الشاذة دي بعلامة مراجعة.
async function handleQueue(env, request) {
  assertEnv(env, 'shopify');
  const token = await getAccessToken(env);

  const since = cairoDayStartUtcISO(QUEUE_MIN_CREATED_DAY);

  const [a, b] = await Promise.all([
    fetchStatusPage(env, token, queueQ(since, `metafields.custom.manual_status:'${S1_STATUS.IN_RETURN}'`), 'inReturnS1'),
    fetchStatusPage(env, token, queueQ(since, `metafields.custom.status_2_r_e:'${S2_STATUS.IN_RETURN}'`),  'inReturnS2'),
  ]);

  // v1.3.0 — نوع الدورة (استبدال/استرجاع) من دفتر `agreements` بتمريرة تانية — لأوردرات عليها Return بس
  const allNodes = [...a.nodes, ...b.nodes];
  const kindGids = [...new Set(allNodes.filter(n => latestReturn(n).latest).map(n => n.id))];   // أوردرات عليها Return بس
  const kindCost = [];
  const kindErrors = [];
  let kinds = null, returnKindError = null;
  if (kindGids.length) {
    try { kinds = await fetchCycleTypes(env, token, kindGids, kindCost, kindErrors); }
    catch (e) { returnKindError = e.message; }   // ⚠️ مش بنوقّع الطابور — النوع بس بيبقى مجهول
    if (!returnKindError && kindErrors.length) returnKindError = `${kindErrors.length} أوردر بلا تصنيف: ${kindErrors[0]}`;
  }
  const kc = kindCost.map(c => c.actual).filter(n => typeof n === 'number');

  const byId = new Map();
  for (const n of allNodes) {
    const s = shapeOrder(n, kinds);
    if (s.orderId) byId.set(s.orderId, s);
  }

  return json({
    ok: true,
    queue: 'in_return',
    orders: [...byId.values()],
    truncated: a.truncated || b.truncated,
    // 🔴 **الأرضية بترجع مع الطابور** — والواجهة بتكتبها فوق الرقم.
    //    استبعاد بيتقال في الرد نفسه أصعب بكتير إنه يُنسى من استبعاد
    //    مكتوب في `CLAUDE.md` بس.
    minCreatedDay: QUEUE_MIN_CREATED_DAY,
    minCreatedAt:  since,
    // ⑮ للقياس بس — **صفر اعتماد من الواجهة عليه**. مصفوفة تفصيل لكل استعلام
    //    (مش رقم مجمّع).
    returnKindError,       // null = تمام · نص = التمريرة التانية فشلت (النوع مجهول، الطابور سليم)
    queryCost: [a.cost, b.cost,
      { op: 'cycleTypes', pages: kindCost.length, truncated: false,
        requested: kindCost[0]?.requested ?? null, actualMax: kc.length ? Math.max(...kc) : null }],
    fetchedAt: new Date().toISOString(),
    cairoDate: cairoDate(),
  }, 200, request);
}

// ══════════════════════════════════════════════════════════════
// §DIAG — فحص ذاتي بلا أي كتابة
// ══════════════════════════════════════════════════════════════
// الشكل المعتمد للجديد: **مصفوفة** `[{ ok, label, detail, hint }]` — `ok`
// صريحة. ⛔ ممنوع يرجّع قيمة أي سر — الأسماء والأطوال والبصمة بس.
const DIAG_QUERY = `
query Diag {
  currentAppInstallation { accessScopes { handle } }
  shop { name }
}`;

async function handleDiag(env, request) {
  const checks = [];
  const push = (ok, label, detail, hint) => checks.push({ ok, label, detail, hint });

  // ① المتغيرات — أسماء وأطوال بس
  const names = ['SHOP_DOMAIN', 'CLIENT_ID', 'CLIENT_SECRET', 'WORKER_SECRET'];
  const envDetail = names.map(k => {
    const v = env[k];
    return `${k}=${v === undefined || v === null || String(v).trim() === '' ? '❌ ناقص' : String(v).length + ' حرف'}`;
  }).join(' · ');
  const envOk = names.every(k => env[k] !== undefined && String(env[k] ?? '').trim() !== '');
  push(envOk, 'متغيرات وأسرار الـ Worker', envDetail,
       'Dashboard → Settings → Variables، وبعدها **Promote** للنسخة — من غير Promote القيمة بتفضل undefined');

  // ② بصمة سر المجموعة — الطول مش كافي لإثبات التوحيد
  const fp = await secretFingerprint(env.WORKER_SECRET);
  push(!!fp, 'بصمة WORKER_SECRET', fp
    ? `بصمة ${fp} · مجموعة delivery_cod_ops — لازم تطابق باقي أعضاء المجموعة`
    : 'مفيش سر — البصمة مستحيلة',
    'لو البصمة مختلفة عن باقي الأعضاء، المجموعة مكسورة والهب هيرجّع 401 من الأداة دي بس');

  // ③ D1 — **مقصود إنها مش متصلة**
  // ⚠️ السطر ده معلومة مش فحص: أداة قراءة بحتة مالها binding، وغيابه
  //    **مش عطل**. عرضه ✅ كان هيدّي طمأنينة كاذبة إن فيه تسجيل شغّال.
  push(true, 'D1 (تسجيل العمليات)',
    env.DB ? '⚠️ فيه binding اسمه DB — الأداة دي مش بتستخدمه (قراءة بحتة)'
           : 'مفيش binding — مقصود: الأداة قراءة بحتة وصفر كتابة في السجل');

  // ④ شوبيفاي + الصلاحيات
  try {
    assertEnv(env, 'shopify');
    const token = await getAccessToken(env);
    const data  = await shopifyGQL(env, token, DIAG_QUERY, {}, 'diag');
    push(true, 'OAuth شوبيفاي', `التوكن اتجاب بنجاح · المتجر: ${data.data?.shop?.name || '—'}`);

    // 🔴 سطرين إلزاميين (worker-builder v4.6.0 · Step 5A ⑨): اسم الـ Custom App،
    //    والإصدار المطلوب ↔ الفعلي من هيدر `X-Shopify-API-Version`. نفس ثابت
    //    `SHOPIFY_API_VERSION` اللي `shopifyGQL` بتستخدمه. الدالة مابترميش.
    checks.push(...await diagShopifyApp(env, token, SHOPIFY_API_VERSION));

    const scopes = (data.data?.currentAppInstallation?.accessScopes || []).map(s => s.handle);
    const canRead = scopes.includes('read_orders') || scopes.includes('write_orders');
    push(canRead, 'صلاحية قراءة الأوردرات',
         canRead ? `موجودة (${scopes.filter(s => /orders/.test(s)).join(', ')})` : 'ناقصة — الطابور هيرجع فاضي',
         'Custom App → Configuration → Admin API access scopes');

    // 🔴 **`read_returns` (v1.1.0)** — عمود «تاريخ الطلب» بيقرا `order.returns`. غيابها
    //    = **top-level error** على الاستعلام كله (مش حقل فاضي) → الطابور كله بيقع.
    const readReturns = scopes.includes('read_returns') || scopes.includes('write_returns');
    push(readReturns, 'صلاحية read_returns',
         readReturns ? 'موجودة — عمود «تاريخ الطلب» شغّال'
                     : '🔴 ناقصة — الطابور كله هيفشل بخطأ صلاحية (بسبب order.returns)',
         'Custom App → Configuration → Admin API access scopes → read_returns ثم Promote');

    // 🔴 **`read_all_orders` — وأثره هنا زي «المشحون»:** شوبيفاي بتخفي أي أوردر
    //    أقدم من **٦٠ يوم** عن تطبيق مالوش الصلاحية، **بلا أي خطأ**. ومرتجع
    //    قاعد في الطريق من شهرين هو بالظبط اللي الطابور موجود عشانه.
    const readAll = scopes.includes('read_all_orders');
    push(readAll, 'صلاحية read_all_orders',
         readAll ? 'موجودة — الأوردرات الأقدم من ٦٠ يوم بتظهر'
                 : '🔴 ناقصة — أي مرتجع أقدم من ٦٠ يوم **مش بيظهر في الطابور** وبلا أي خطأ، '
                 + 'وهو بالظبط المرتجع اللي الطابور موجود عشانه',
         'Custom App → Configuration → read_all_orders. البند موروث في الستاك كله والقرار لأحمد');
  } catch (e) {
    push(false, 'شوبيفاي', `FAILED: ${e.message}`);
  }

  // ⑤ تكلفة الاستعلام — ⑮ رقمين **منفصلين**: الرصيد المتبقي وتكلفة آخر نداء
  push(true, 'رصيد استعلامات شوبيفاي (throttleStatus)', _lastThrottle
    ? `currentlyAvailable=${_lastThrottle.currentlyAvailable} / ${_lastThrottle.maximumAvailable} · restoreRate=${_lastThrottle.restoreRate}/s`
    : 'لسه مفيش استعلام في الاستدعاء ده');
  push(true, 'تكلفة آخر استعلام (actualQueryCost)', _lastQueryCost
    ? `${_lastQueryCost.op}: requested=${_lastQueryCost.requested} · actual=${_lastQueryCost.actual} · حجم الصفحة=${QUEUE_PAGE_SIZE}`
    : `لسه مفيش استعلام طابور في الاستدعاء ده · حجم الصفحة=${QUEUE_PAGE_SIZE} (القياس الحقيقي في رد get_in_return_queue → queryCost)`);

  // ⑥ أرضية تاريخ الطابور — 🔴 **بند معلومة، وسببه إنها استبعاد**
  push(true, 'أرضية تاريخ الطابور',
    `من ${QUEUE_MIN_CREATED_DAY} بتوقيت القاهرة = ${cairoDayStartUtcISO(QUEUE_MIN_CREATED_DAY)} · ` +
    'الأقدم من كده **مابيتجابش** من شوبيفاي',
    'القيمة قرار أحمد (17-09-2026) ولازم تكون **نفسها** في ready-orders-worker و shipped-orders-worker');

  // ⑦ الأصل
  const origin = request.headers.get('Origin') || '(بلا Origin)';
  push(ALLOWED_ORIGINS.includes(origin), 'الـ Origin', `${origin} · المسموح: ${ALLOWED_ORIGINS.join(', ')}`,
       'الواجهة لازم تتفتح من https://ecommoda-dev.github.io — الفتح من ملف محلي بيترفض');

  return json({ ok: checks.every(c => c.ok), version: WORKER_VERSION,
                tool: TOOL_LABEL, checks }, 200, request);
}

// ══════════════════════════════════════════════════════════════
// §HANDLER
// ══════════════════════════════════════════════════════════════
export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: getCORS(request) });

    // 🔴 حارس السر الغايب **قبل** فحص الـ auth — من غيره القالب بينتج السلسلة
    //    الحرفية "Bearer undefined"، يعني أي طلب معاه الهيدر ده **بيعدّي**،
    //    والحالة اللي المفروض تبقى «كل حاجة 401» بتتحوّل لـ«الحماية اتشالت».
    if (typeof env.WORKER_SECRET !== 'string' || !env.WORKER_SECRET.trim())
      return json({ ok: false, error: 'WORKER_SECRET غير مضبوط على الـ Worker', step: 'env' }, 500, request);

    const auth = request.headers.get('Authorization');
    if (!auth || auth !== `Bearer ${env.WORKER_SECRET}`)
      return json({ error: 'Unauthorized' }, 401, request);

    const url    = new URL(request.url);
    const action = url.searchParams.get('action') || '';

    try {
      if (action === 'get_config')
        return json({ ok: true, version: WORKER_VERSION, WORKER_VERSION, tool: TOOL_LABEL }, 200, request);

      if (action === 'diag') return await handleDiag(env, request);

      if (action === 'get_in_return_queue') return await handleQueue(env, request);

      // 🔴 **انحراف مقصود ومكتوب:** مفيش `check_employee`/`register_pin`/
      //    `verify_employee`/`log_logout`/`get_employees`/`get_logs*` هنا.
      //    الدخول بيحصل **مرة واحدة** في `index.html` بتاع الهب عبر Worker
      //    الهب نفسه، والهوية بتوصل من `sessionStorage`. والأداة مابتكتبش في
      //    D1 أصلاً، فمفيش سجل يتفلتر. نقطة دخول تانية هنا = سطح هجوم بلا
      //    مستهلك (نفس قرار `ready-orders-worker` و`shipped-orders-worker`).
      return json({ error: `Unknown action: ${action}` }, 404, request);
    } catch (e) {
      return json({ ok: false, error: e.message }, 500, request);
    }
  },
};
