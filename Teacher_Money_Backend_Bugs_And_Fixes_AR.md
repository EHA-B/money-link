# تيتشر موني (Teacher Money) — أخطاء الباك إند وقاعدة البيانات وحلولها

- **المستودع المفحوص:** `EHA-B/money-link` (`HEAD d4159af`)
- **النطاق:** `src/main/` · `src/preload/` · `src/shared/` · `tests/` (لم يُعدَّل أي ملف في الباك إند)
- **الحالة الحالية:** التطبيق قيد البناء أولاً بأول على النسخة المحلية (`SQLite`) ولم يُربط بسيرفر خارجي بعد؛ لذلك رُتّب هذا الدليل حسب أولوية الشغل الفعلي:
  1. أخطاء الحسابات وقاعدة البيانات المحلية (**أولوية 1 — الآن**)
  2. أخطاء منطق الخدمات المالية (**أولوية 1 — الآن**)
  3. أخطاء الأمان، الصلاحيات، النسخ الاحتياطي، وإقلاع Electron (**أولوية 1 — الآن**)
  4. مشاكل عقود الـ IPC والمدققات والاختبارات (**أولوية 2 — قريباً**)
  5. أخطاء محرك المزامنة `ONLINE_SYNC` (**مؤجّلة لمرحلة الربط بالسيرفر**)
  6. الجداول والميزات الناقصة حسب مراحل التوسّع
  7. قائمة تحقق قابلة للتشطيب (`Checklist`)

---

## ملخص سريع

| الفئة | الأولوية | أبرز ما تحتاجه |
| :--- | :---: | :--- |
| الحسابات وقاعدة البيانات (`SQLite` + `ledger.ts`) | **P0 — الآن** | دقة الأرقام العشرية، Backfill لعمود `direction`، توحيد التواريخ، منع العكس المزدوج، قفل `BEGIN IMMEDIATE` |
| الخدمات المالية (`transfer` / `delivery` / `cashbox` / `partner`) | **P0 — الآن** | الخصم المزدوج بالتسليم، عكس الطرفين معاً، `feeAmount`، حالة `RETURNED`، الأسعار المستقبلية |
| الأمان، الصلاحيات، النسخ الاحتياطي، Electron | **P0 — الآن** | حوار حفظ النسخ الاحتياطي، فصل `AUDIT_VIEW` عن `REPORT_VIEW`، إغلاق القراءة المفتوحة، توجيه الإنتاج لـ `dist-renderer/index.html` |
| عقود الواجهة والاختبارات (`validators` / `tests`) | **P1 — قريباً** | إرجاع الأسماء بـ `JOIN`، تفعيل `query` والترقيم، تحديث 7 اختبارات تعطي ثقة زائفة |
| المزامنة السحابية (`ONLINE_SYNC`) | **مرحلة السيرفر** | 29 مسار outbox ناقص، `pullUpdates` يتجاهل البيانات، تحويل IDs إلى `UUID`، عزل `tenant_id` |

---

## القسم 1: أخطاء قاعدة البيانات والنواة المحاسبية (`P0` — الآن)

### 1.1 فقدان الدقة العشرية في SQLite (`REAL / float` بدل قيم دقيقة)
- **المكان:**
  - `src/main/db/migrations/20261223000100_initial_schema.ts` (25 عموداً مالياً وسعر صرف، مثل السطور `95, 110, 131, 157-160, 197-201, 230, 242, 271, 299, 332-334`)
  - `src/main/utils/money.ts`
  - `src/main/validators/common.validator.ts`
- **المشكلة:** في Knex على SQLite، تُترجم `t.decimal(19, 4)` إلى عمود ذي تقارب عددي `REAL / float` (IEEE-754). هذا يسبّب أخطاء تقريب صامتة، تسرّب صيغة علمية مثل `"1e-7"` أو `"1e+308"`، قبول قيم متناهية الصغر تقرّب لاحقاً إلى `0.00` (قيود صفرية)، وإمكانية تمرير `Infinity` أو قيم نصية تتجاوز `CHECK`.
- **الحل:**
  1. في SQLite، خزّن المبالغ كـ `INTEGER` بوحدات صغرى (minor units مثل السنت/الهللة) أو كـ `TEXT` عشري صارم مع `CHECK`، واستخدم `NUMERIC(19,4)` / `NUMERIC(19,8)` على PostgreSQL.
  2. في `money.ts` و`validators/`: ارفض `NaN` و`Infinity` و`-0` والصيغة العلمية، وتحقّق أن المبلغ **بعد التقريب** لعملة المعاملة لا يزال `> 0` (أو `>= 0` للرسوم) قبل الحفظ.
  3. لا تعدّل إعدادات `Decimal.set(...)` عالمياً؛ أنشئ نسخة معزولة `Decimal.clone(...)`.

### 1.2 مضاعفة أرصدة الحركات الصادرة (2× Corruption) في الترحيل الثاني
- **المكان:**
  - `src/main/db/migrations/20261223000200_sync_and_ledger_hardening.ts:61, 69`
  - `src/main/utils/ledger.ts:100`
- **المشكلة:** يضيف الترحيل عمود `direction` بقيمة افتراضية `DEFAULT 'IN'` **بدون أي Backfill** للصفوف القديمة. أي قاعدة بيانات سابقة تحتوي حركات صادرة (`TRANSFER_OUT`, `EXPENSE`, `PARTNER_OUT`, `SENT_TO_PARTNER`) تنقلب قيمتها إلى `IN` فتضاعف الخطأ بمقدار الضعف (`+X` بدل `-X`). كما أن `computeLedgerBalance` تعامل أي قيمة غير `'IN'` كـ `'OUT'` دون التحقق من توافق `(transaction_type, direction)`.
- **الحل:**
  1. أضف جمل `UPDATE` داخل الترحيل لتعيين `direction = 'OUT'` لكل الحركات الصادرة القديمة (`TRANSFER_OUT`, `EXPENSE`, `PARTNER_OUT`, `SENT_TO_PARTNER`).
  2. أضف قيد `CHECK` في القاعدة وفحصاً في `ledger.ts` يمنع أي تناقض بين `transaction_type` و`direction` (مع استثناء `ADJUSTMENT` و`REVERSAL` و`OPENING_BALANCE`).

### 1.3 غياب قيد منع العكس المزدوج (`reversed_transaction_id`)
- **المكان:**
  - `src/main/db/migrations/20261223000200_sync_and_ledger_hardening.ts:62-64, 70-72`
- **المشكلة:** يوجد فهرس عادي فقط (`t.index`) على `reversed_transaction_id` وليس فهرساً فريداً (`UNIQUE`). تحت التنفيذ المتزامن يمكن عكس نفس الحركة المالية مرتين وتوليد أموال غير موجودة.
- **الحل:**
  ```sql
  CREATE UNIQUE INDEX uq_cashbox_tx_reversed
    ON cashbox_transactions (reversed_transaction_id)
    WHERE reversed_transaction_id IS NOT NULL;

  CREATE UNIQUE INDEX uq_partner_tx_reversed
    ON partner_account_transactions (reversed_transaction_id)
    WHERE reversed_transaction_id IS NOT NULL;
  ```
  مع التحقق أيضاً من منع عكس الحركة لنفسها (`reversed_transaction_id <> id`) ومطابقة المبلغ وعكس الاتجاه.

### 1.4 تضارب صيغة التوقيت يسقط الحركات من تقارير التاريخ (`fromDate / toDate`)
- **المكان:**
  - `src/main/db/migrations/20261223000100_initial_schema.ts` (`DEFAULT CURRENT_TIMESTAMP`)
  - `src/main/repositories/cashbox.repository.ts` · `src/main/repositories/partner.repository.ts` · `src/main/repositories/transfer.repository.ts`
- **المشكلة:** القاعدة تكتب التاريخ بصيغة `YYYY-MM-DD HH:MM:SS` (بمسافة)، بينما التطبيق والواجهة يرسلان صيغة ISO-8601 `YYYY-MM-DDTHH:MM:SS.sssZ` (بحرف `T`). في المقارنة النصية داخل SQLite، المسافة (ASCII 32) أصغر من `T` (ASCII 84)، فتسقط قيود اليوم من فلاتر التاريخ وترجع `0` نتائج.
- **الحل:**
  1. وحّد كل التواريخ في القاعدة والخدمات على **UTC ISO-8601** (في SQLite استخدم `(strftime('%Y-%m-%dT%H:%M:%fZ','now'))` أو خزّن القيمة من التطبيق دائماً بـ `new Date().toISOString()`).
  2. أضف تحقق ISO-8601 صارم في المدققات لـ `fromDate` و`toDate` و`effectiveAt`.

### 1.5 خلل الرصيد الافتتاحي المزدوج (`OPENING_BALANCE`) وفساد الكشف المفلتر
- **المكان:**
  - `src/main/utils/ledger.ts:100`
  - `src/main/services/cashbox.service.ts:449-458`
  - `src/main/services/partner.service.ts` (`getPartnerStatement`)
- **المشكلة:**
  1. الرصيد الافتتاحي مخزّن في مكانين: عمود `opening_balance` على الصندوق/الحساب **و** كصف حركة `OPENING_BALANCE` في جدول الحركات، مما يسبّب خطر الاحتساب المزدوج أو خلل الترتيب.
  2. عند طلب كشف حساب بفلتر `fromDate`، يبدأ `runningBalance` من الصفر بدل الرصيد التراكمي السابق لتاريخ `fromDate`.
- **الحل:**
  1. اعتمد مصدر حقيقة واحد فقط (مثلاً: صف حركة `OPENING_BALANCE` واحدة كقيد افتتاحي فقط، ويصبح عمود `opening_balance` للعرض المرجعي دون جمعه مرة ثانية).
  2. في `getStatement`، احسب أولاً `openingBalanceBeforeFromDate` (مجموع كل الحركات قبل `fromDate`) وابدأ منه `runningBalance`.

### 1.6 غياب مفاتيح أجنبية ومخاطر `ON DELETE CASCADE` / `SET NULL`
- **المكان:**
  - `src/main/db/migrations/20261223000100_initial_schema.ts`
  - `money_transfer_system_sqlite.sql`
- **المشكلة:**
  1. عمودا `partner_account_transactions.transfer_id` و`partner_account_transactions.charge_id` بلا مفاتيح أجنبية (FK) في كلا المخططين.
  2. 5 جداول مالية وتسليم (منها `transfer_deliveries` و`transfer_charges`) تستخدم `ON DELETE CASCADE` ما يتيح مسح سجل التسليم وإثباتات الهوية بصمت عند حذف الأب.
  3. 11 عمود إسناد مستخدم (بما فيها `audit_logs.user_id`) تستخدم `ON DELETE SET NULL` ما يمسح هوية الموظف الفاعل من سجل التدقيق.
- **الحل:**
  1. استبدل `ON DELETE CASCADE` و`ON DELETE SET NULL` بـ **`ON DELETE RESTRICT`** على كل الجداول المالية والتدقيقية (واكتفِ بالتعطيل المنطقي `is_active = 0`).
  2. أضف المفاتيح الأجنبية الناقصة على `partner_account_transactions.(transfer_id, charge_id)`.

### 1.7 مشاكل التزامن وإدارة القاعدة (`BEGIN DEFERRED` · الترحيل · البذور)
- **المكان:**
  - `src/main/db/dialect.ts:19-101` · `src/main/db/knex.ts:6-39` · `src/main/db/dbManager.ts:23-66` · `src/main/db/seeds/01_initial_seed.ts` · `src/main/db/cli.ts:7-37`
- **المشكلة:**
  1. معاملات الكتابة في SQLite تبدأ بـ `BEGIN;` (`DEFERRED`) بدل `BEGIN IMMEDIATE`، فتفشل فوراً بـ `SQLITE_BUSY` خلال 1ms متجاوزة `busy_timeout = 5000`.
  2. `PRAGMA journal_mode = WAL` يُنفَّذ قبل `PRAGMA busy_timeout = 5000`.
  3. `dbManager.ts` يستدعي `knex.migrate.list()` (الذي يعدّل القاعدة) قبل أخذ نسخة احتياطية، ولا يمنع فتح قاعدة أحدث بإصدار أقدم (Downgrade)، ولا يفحص `PRAGMA foreign_key_check` عند الإقلاع.
  4. `runInitialSeed` غير ملفوف داخل Transaction؛ أي فشل جزئي يترك حساب المدير بلا أدوار (قفل دائم للنظام).
  5. `createSqliteKnex` لا يدعم وضع `readonly`، و`cli.ts status` ينشئ ملف قاعدة ويكتب DDL أثناء الفحص.
  6. `down()` في الترحيل `000200` يمسح جداول فرعية، وإعادة بناء جدول مع `PRAGMA foreign_keys = OFF` داخل Transaction تُتجاهل بصمت في SQLite.
- **الحل:**
  1. نفّذ `PRAGMA busy_timeout = 5000` أولاً ثم `WAL` و`foreign_keys = ON` مع التحقق من قيمها الفعلية.
  2. استخدم `BEGIN IMMEDIATE` لعمليات الكتابة على SQLite (و`SELECT ... FOR UPDATE` + إعادة محاولة مع Jitter على PostgreSQL لاحقاً).
  3. لفّ `runInitialSeed` داخل Transaction واحدة، وأضف فحص Downgrade و`PRAGMA foreign_key_check` عند الإقلاع، ودعم وضع `readonly` لـ SQLite.

### 1.8 عيوب `runIdempotent` وتصادم أرقام المستندات
- **المكان:**
  - `src/main/utils/idempotency.ts:29` · `src/main/utils/ids.ts`
- **المشكلة:**
  1. نمط Check-Then-Act (TOCTOU) في `runIdempotent` يفشل تحت التزامن (خصوصاً في PostgreSQL).
  2. قيد `UNIQUE(key)` عالمي غير مقيّد بـ `user_id` / `tenant_id`، ما قد يسرب رد عملية مستخدم لمستخدم آخر، وجدول `idempotency_keys.response_json` يحتفظ ببيانات هويات وطنية نصياً للأبد بلا TTL.
  3. `hashPayload` لا يرتّب مفاتيح JSON (canonicalize) وقد يرفض إعادة محاولة سليمة.
  4. أرقام الحوالات والشحنات والفواتير عشوائية بـ 30 بت يومياً دون حلقة إعادة محاولة أو بادئة فرع، ما يسبّب تصادمات.
- **الحل:**
  1. احجز مفتاح الـ idempotency ذرياً (`INSERT ... ON CONFLICT DO NOTHING`) على قيد مركّب `(tenant_id, user_id, key)` مع `expires_at` (مثلاً 24–72 ساعة) وتعمية/حذف `nationalId` من الرد المخزّن.
  2. استبدل الأرقام العشوائية بجدول `document_sequences` تسلسلي مثل `TR-2026-00001`.

---

## القسم 2: أخطاء منطق الخدمات المالية (`P0` — الآن)

### 2.1 خدمة الحوالات (`transfer.service.ts`)
- **المكان:** `src/main/services/transfer.service.ts:35-42, 131-243, 274-328, 366-441, 483-585, 612-621` · `src/main/validators/operations.validator.ts:48-52`
- **المشاكل:**
  1. **عمود شبح (`feeAmount`):** تُحفظ `transfers.fee_amount` على الحوالة لكنها لا تُرحّل لأي صندوق ولا لحساب شريك ولا إلى `transfer_charges`.
  2. **حالة `RETURNED` مسدودة:** المدقق `transitionTransferStatusSchema` يسمح فقط بـ `['PROCESSING', 'READY']` فيمنع الوصول إلى `RETURNED` نهائياً.
  3. **إضافة رسوم على حوالة ملغاة:** `addCharge()` لا تفحص حالة الحوالة وتسمح بتسجيل قيود مالية على حوالة `CANCELLED`.
  4. **قيد مزدوج عند الجمع بين صندوق وشريك:** تمرير `cashboxId` و`partnerId` معاً ينتج قيداً مزدوجاً أو إشارة متعارضة، كما يُسمح بإنشاء حوالة عميل بلا تمويل.
  5. **غياب RBAC على القراءة:** `getTransferById` و`searchTransfers` بلا فحص صلاحية وتعيدان `nationalId` غير مقنّع.
- **الحل:**
  1. حدّد سياسة `feeAmount` بوضوح: إما ترحيلها ذرياً كقيد إيراد مع الحوالة (بصندوق/شريك واضح) أو توثيق ترحيلها عبر `transfer_charges` حصراً.
  2. أضف `RETURNED` لمدقق تغيير الحالة مع منطق القيود العكسية المناسب.
  3. امنع `addCharge()` إذا كانت الحوالة `CANCELLED` أو `RETURNED`.
  4. افصل مصدر التمويل بوضوح (صندوق **أو** شريك، أو جدول `payment_splits` للدفع المختلط) وأضف فحص RBAC على دوال القراءة.

### 2.2 خدمة التسليم (`delivery.service.ts`)
- **المكان:** `src/main/services/delivery.service.ts:76-264`
- **المشاكل:**
  1. **خصم عمولة على الشريك دائماً (`235-264`):** تُخصم `deliveryFee` من `deliveryPartnerId` بغض النظر عن `feePaidBy` (حتى لو كانت على `RECEIVER` أو `SENDER` أو `CENTER`).
  2. **خصم مزدوج وإشارة معكوسة (`186-234`):** تمرير `cashboxId` و`deliveryPartnerId` معاً يخصم `amountDelivered` مرتين، وإشارة قيد الشريك معكوسة مقارنةً بـ `PartnerService`.
  3. **تسليم لمستلم خاطئ (`76, 148`):** لا يُقارن `parsed.receiverCustomerId` مع `transfer.receiverCustomerId`؛ يمكن تسليم الحوالة لأي عميل آخر في القاعدة!
  4. **تسليم شبحي:** لا يشترط وجود لا `cashboxId` ولا `deliveryPartnerId` فتُغلق الحوالة `DELIVERED` دون أي حركة مالية.
  5. **سباق التسليم مع الإلغاء:** غياب قفل الصف يسمح بتسليم مزدوج أو تداخل التسليم مع الإلغاء.
- **الحل:**
  1. تحقق أن `parsed.receiverCustomerId === transfer.receiverCustomerId` (إلا بتفويض صريح مسجّل).
  2. اشترط تحديد مصدر صرف واحد (`cashboxId` XOR `deliveryPartnerId`) ووحد إشارة دفتر الشريك مع `PartnerService`.
  3. طبّق مصفوفة `feePaidBy` بدقة:
     - `RECEIVER`: تُخصم من صافي المسلّم وتُقيّد إيراداً للمركز/الشريك حسب الاتفاق.
     - `PARTNER`: تُقيّد على حساب الشريك فقط.
     - `CENTER` / `SENDER`: لا تُخصم من الشريك المسلّم دون قيد مقابل صحيح.
  4. تحقّق أن `deliveryFee <= destinationAmount` وأن التحقق من الهوية ليس فارغاً.

### 2.3 خدمة الصناديق (`cashbox.service.ts`)
- **المكان:** `src/main/services/cashbox.service.ts:243-460`
- **المشاكل:**
  1. **عكس طرف واحد للتحويل الداخلي (`243, 360`):** عكس حركة خروج من صندوق (أ) لا يعكس حركة الدخول في صندوق (ب) → خلق أو إعدام أموال من العدم.
  2. **عكس منفرد لقيد مرتبط بحوالة أو شريك (`360`):** `reverseMovement` تسمح بعكس صف صندوق مرتبط بـ `transferId` أو `partnerId` منفرداً، ما يكسر القيد المزدوج ويتجاوز صلاحية `TRANSFER_CANCEL`.
  3. **كشف حساب مضلل (`449-458`):** `fromDate` يعطي `runningBalance` خاطئاً، و`page/pageSize/sortBy/sortDir` تُتجاهل بالكامل.
- **الحل:**
  1. أضف `transfer_group_id` (أو `linked_transaction_id`) لربط طرفي التحويل الداخلي، وعند العكس اعكس الطرفين معاً داخل Transaction واحدة.
  2. امنع عكس الصفوف التي تحمل `transfer_id` أو `charge_id` أو `partner_id` من `cashbox.reverseMovement` ووجّه المستخدم لعكس/إلغاء المستند الأصلي.

### 2.4 خدمة الشركاء (`partner.service.ts`)
- **المكان:** `src/main/services/partner.service.ts:228-365` · `tests/partner.test.ts:33-70`
- **المشاكل:**
  1. **نقد وهمي عند العكس ($1,000):** عند عكس تسوية شريك كانت مرتبطة بصندوق نقدي، ينعكس دفتر الشريك فقط وتبقى حركة الصندوق كما هي (يوجد مثال حي في `tests/partner.test.ts:33-70` يترك `$1,000` نقداً وهمياً في الصندوق!).
  2. **عكس إشارة القيد المزدوج مع الصندوق:** اتجاه حركة التسوية مع الصندوق معكوس مما يمنع تصفير رصيد الشريك طبيعياً.
  3. **تصعيد صلاحيات عبر `OR` (`233, 355`):** `requireAnyPermission(user, ['PARTNER_MANAGE', 'CASHBOX_TRANSACTION_CREATE'])` يسمح لأي كاشير بتعديل أو عكس أي حساب شريك!
  4. **عكس منفرد لقيد مرتبط بحوالة (`transferId` / `chargeId`).**
- **الحل:**
  1. أضف عمود `linked_cashbox_transaction_id` واعكس حركة الشريك وحركة الصندوق معاً داخل Transaction واحدة.
  2. صحّح إشارات القيد المزدوج بين الشريك والصندوق، وامنع العكس المنفرد للقيود المرتبطة بـ `transferId`/`chargeId`.
  3. حوّل شرط الصلاحية إلى `AND` عند المساس بالصندوق والشريك معاً (`PARTNER_MANAGE` + `CASHBOX_TRANSACTION_CREATE`).

### 2.5 أسعار الصرف، العملات، الشحنات والفواتير
- **المكان:** `src/main/services/reference.service.ts:58, 97, 190` · `src/main/services/shipment.service.ts` · `src/main/services/invoice.service.ts`
- **المشاكل:**
  1. **أسعار صرف مستقبلية (`190`):** `getLatestExchangeRate` لا تشترط `effective_at <= NOW()`، فأي سعر بتاريخ مستقبلي يسمّم الحوالات الحية فوراً.
  2. **تعديل `decimalPlaces` لعملة مستخدمة (`97`):** يغيّر تفسير الأرصدة القديمة، كما أن قبول `5-6` منازل يفيض على `DECIMAL(19, 4)`.
  3. **شحنات وفواتير خارج الدفتر:** `ShipmentService` و`InvoiceService` بلا قيود صندوق/شريك ولا `idempotency`، والشحنة تقبل `shippingFee` بلا `currencyId`.
  4. **تقريب غير متماثل في الفواتير:** يمكن حفظ فاتورة مجموعها غير مطابق لأسطرها (مثلاً `10 × $1.00 = $10.04`).
- **الحل:**
  1. أضف شرط `WHERE effective_at <= ?` (الوقت الحالي UTC) في `getLatestExchangeRate`.
  2. امنع تعديل `decimal_places` بعد وجود حركات على العملة، وحدّد المدى بـ `0..4` (أو وسّع العمود لـ `DECIMAL(19,6)`).
  3. ألزِم `currencyId` عند وجود `shippingFee > 0`، واحسب `subtotal/total` بعد تقريب كل سطر بالتساوي.

### 2.6 خدمة المطابقة (`reconciliation.service.ts`)
- **المكان:** `src/main/services/reconciliation.service.ts:34-152+`
- **المشكلة:** ترجع `healthy: true` فوق أخطاء مالية حقيقية (لا تفحص العكوس المزدوجة، تناقض `direction`، تسويات الشركاء غير المتطابقة مع الصناديق، الخصم المزدوج، `feeAmount`، الفواتير، أو الشحنات)، وتتخطى فحص السلامة على PostgreSQL، وتسمح لـ `CASHIER` بقراءة كل أرصدة الشركاء عبر `REPORT_VIEW`.
- **الحل:**
  1. قيّد `SYSTEM_RECONCILE` بصلاحية `AUDIT_VIEW` / `ADMIN` فقط.
  2. أضف فحوصات القيد المزدوج المتقاطع، تطابق تسويات الشركاء مع الصناديق، عدم وجود عكوس مكررة، وصحة أرقام `transfer_deliveries`.

---

## القسم 3: أخطاء الأمان، الصلاحيات، النسخ الاحتياطي وElectron (`P0` — الآن)

### 3.1 ثغرة النسخ الاحتياطي (`BackupService`)
- **المكان:** `src/main/services/backup.service.ts:36-55, 93-96` · `src/main/ipc/system.ipc.ts`
- **المشكلة:**
  1. تقبل أي مسار خام من الواجهة بدون حوار حفظ نظامي ولا تقييد مجلد ولا رفض للروابط الرمزية (symlinks) أو مسارات الشبكة `\\host\share` (خطر تسريب NTLM على Windows).
  2. تنفّذ `fs.unlinkSync(resolvedTarget)` (السطر `51`) **قبل** `VACUUM INTO` (السطر `54`) — فإذا فشل النسخ تُحذف النسخة السليمة السابقة، ولو وُجّه المسار للقاعدة الحية يدمّرها!
  3. `inspectBackupFile` (السطر `96`) تفتح ملف النسخة بوضع قراءة/كتابة WAL فتعدّل ترويسته وتتلف الملفات الفارغة.
  4. `createBackup` تتجاهل فشل التحقق وتبلغ بالنجاح، ولا توجد وظيفة استعادة (`Restore`)، والنسخ غير مشفرة وبدون بصمة `SHA-256`.
- **الحل:**
  1. استبدل تمرير المسار الحر من الواجهة بـ `dialog.showSaveDialog` / `dialog.showOpenDialog` داخل العملية الرئيسية (`main`).
  2. امنع استهداف ملف القاعدة النشط أو ملفات `-wal`/`-shm` أو مسارات UNC (`\\...`) أو symlinks.
  3. انسخ إلى ملف مؤقت `.tmp` أولاً ← افحصه بوضع **`readonly: true`** + احسب `SHA-256` ← إذا نجح التحقق فقط انقله ذرياً (`fs.renameSync`).
  4. أضف تدفق استعادة آمن (`Restore`) مع أخذ نسخة أمان قبل الاستبدال وإغلاق القاعدة ثم إعادة فتحها.

### 3.2 ثغرات المصادقة، الصلاحيات (RBAC)، وكلمة المرور الافتراضية
- **المكان:**
  - `src/main/services/auth.service.ts:30-49, 83-233`
  - `src/main/auth/session.service.ts` · `src/main/auth/password.ts`
  - `src/main/services/systemQuery.service.ts:16-21`
  - `src/main/db/seeds/01_initial_seed.ts`
  - `src/main/ipc/*.ipc.ts`
- **المشاكل:**
  1. **تصعيد ذاتي إلى `ADMIN`:** أي مستخدم يملك `USER_MANAGE` يمكنه منح نفسه دور `ADMIN`.
  2. **قفل دائم للنظام + جلسات حيّة بعد التعطيل:** يمكن للمدير الوحيد تعطيل نفسه، والمستخدم المعطّل تبقى جلسته مفتوحة شغّالة!
  3. **كلمة مرور علنية ثابتة:** `01_initial_seed.ts` يزرع `Admin@12345!` تلقائياً بلا إجبار على تغييرها عند أول دخول.
  4. **قفل التخمين (Brute-force) في RAM فقط:** يُمسح عند إعادة التشغيل، ويتجاوزه إرسال طلبات متزامنة أو تغيير حالة الأحرف (`Admin` مقابل `admin`).
  5. **8 قنوات قراءة بلا RBAC:** قنوات `CUSTOMER_*` و`TRANSFER_*` و`SHIPMENT_*` و`INVOICE_*` مفتوحة لأي مستخدم مسجّل وتكشف `nationalId` نصاً واضحاً.
  6. **تجاوز `AUDIT_VIEW` و`PARTNER_BALANCE_VIEW`:** صلاحية `REPORT_VIEW` (الممنوحة لـ `CASHIER` و`VIEWER`) تفتح كامل `audit_logs` و`SYSTEM_RECONCILE` و`SYNC_GET_STATUS`.
  7. **التحقق قبل المصادقة:** 21 معالج IPC يتحقق من صحة البيانات قبل التحقق من وجود جلسة صالحة.
  8. **تسرّب أسرار في Audit + ضعف `scrypt`:** عدم تخزين معاملات `N/r/p` في الـ hash، وتسرب `bearerToken` والهواتف والهويات في `audit_logs`.
- **الحل:**
  1. أنشئ **Global IPC Auth Gate** يفحص الجلسة والصلاحية (ويتحقق من `users.is_active` في القاعدة أو يبطل الجلسة فوراً عند التعطيل) قبل أي Validation.
  2. افصل `AUDIT_VIEW` و`PARTNER_BALANCE_VIEW` تماماً عن `REPORT_VIEW`، وأضف صلاحيات قراءة للقنوات الثمانية.
  3. امنع المستخدم من منح دور أعلى من صلاحياته، وامنع تعطيل/تنزيل آخر مدير نشط.
  4. انقل عداد محاولات الدخول الفاشلة إلى جدول في القاعدة بـ username موحّد (`LOWER(TRIM(username))`)، وأضف حقل `must_change_password = 1` لحساب البذور الأولي (أو شاشة إنشاء مدير أول مرة).
  5. أضف قناع PII في `audit.service.ts` لإخفاء `password`, `bearerToken`, `nationalId`, `phone`.

### 3.3 ثغرات Electron Main وPreload وإعدادات الإنتاج
- **المكان:** `src/main/main.ts:12-83` · `src/preload/preload.ts`
- **المشاكل:**
  1. `VITE_DEV_SERVER_URL` يُحمّل حتى في النسخة المعبأة، وفحص النطاق بـ `startsWith(devUrl)` قابل للتزوير، والسماح لـ `file://` مفتوح.
  2. في الإنتاج يُحمّل ملف الاختبار المؤقت غير المنسّق `src/renderer/index.html` (ويحتوي كلمة سر المدير!) بدل `dist-renderer/index.html`.
  3. غياب ترويسة **CSP** في العملية الرئيسية، وسماح افتراضي بأذونات Chromium، وترك DevTools وقائمة التطبيق الافتراضية مفعّلة بالإنتاج.
  4. `isTrustedSender` يتجاهل `event.senderFrame` والـ `origin`.
  5. غياب `app.requestSingleInstanceLock()` (خطر فتح نسختين على نفس ملف SQLite)، وسباق إغلاق غير متزامن للقاعدة داخل `before-quit`.
- **الحل:**
  1. قيّد `VITE_DEV_SERVER_URL` بوضع `!app.isPackaged` فقط وتحقق بـ `new URL(...).origin`.
  2. وجّه الإنتاج حصراً إلى **`dist-renderer/index.html`**.
  3. أضف `app.requestSingleInstanceLock()`، وإغلاقاً آمناً لـ Knex/SQLite عبر `event.preventDefault()` ثم `await db.destroy()` ثم `app.exit()`.
  4. أضف `session.defaultSession.webRequest.onHeadersReceived` لترويسة CSP صارمة، وارفض الأذونات غير اللازمة (`setPermissionRequestHandler`), وتحقّق من `event.senderFrame` في `isTrustedSender`.

---

## القسم 4: مشاكل عقود الواجهة، المدققات، والاختبارات (`P1 / P2` — قريباً)

### 4.1 تحسينات عقود الـ IPC المطلوبة للواجهة
| المشكلة الحالية | الأثر على الواجهة | الحل المطلوب |
| :--- | :--- | :--- |
| `transfer:search` و`shipment:search` و`invoice:search` ترجع IDs فقط | الواجهة تجلب 100 صف كقاموس مؤقت وتنكسر بعد السجل رقم 101 | إرجاع أسماء المرسل والمستلم والشريك ورمز العملة بـ `JOIN` |
| غياب حقل البحث النصي `query` في `transfer:search` و`shipment:search` | البحث حالياً محدود بالصفحة المحمّلة فقط | إضافة فلتر `query` (مع تهريب `%` و`_`) على الرقم والاسم |
| تجاهل `page / pageSize / sortBy / sortDir` في كشوفات الصناديق والشركاء | تحميل التاريخ المالي كاملاً في الذاكرة | تفعيل `LIMIT / OFFSET` والفرز الحقيقي في المستودع |
| غياب ملخص الأرصدة في `partner:list` | تضطر الواجهة لنداء `getBalances` لكل شريك على حدة (N+1) | تضمين `accountsSummary` داخل `partner:list` وإضافة `report:dashboardSummary` |
| `audit_logs` لا ترجع اسم الموظف، و`positiveIntSchema` لا يقيّد حد PostgreSQL `INT32` | عرض IDs مجهولة + خطر overflow على PG | `LEFT JOIN users` في سجل التدقيق + تقييد المعرّفات بـ `max(2147483647)` + حدود حجم للمصفوفات |
| تمرير `Boolean(payload)` في قنوات القوائم (مثل `CASHBOX_LIST`) | تمرير `{}` يتحول تلقائياً إلى `true` | فحص صريح بـ Zod بدل `Boolean(payload)` |
| عدم تدوير ملفات السجلات على Windows (Electron بلا console) | ضياع سجلات الأخطاء عند العميل | إضافة كتابة سجلات لملف يومي مع Rotation داخل `app.getPath('logs')` |

### 4.2 الاختبارات السبعة ذات «الثقة الزائفة» (`tests/*.test.ts`)
الاختبارات الحالية تنجح (`20/20`) لكنها تغفل أخطاء حرجة — يجب توسيع كل ملف كالتالي:
1. **`tests/partner.test.ts`:** أضف فحصاً يؤكد أن رصيد الصندوق يعود لوضعه الأصلي بعد عكس تسوية الشريك (يكشف حالياً `$1,000` نقداً وهمياً).
2. **`tests/delivery.test.ts`:** اختبر اختيار صندوق + شريك معاً (رفض الخصم المزدوج)، وتطبيق `feePaidBy = 'RECEIVER'`, ورفض تسليم لمستلم غير مطابق للحوالة.
3. **`tests/cashbox.test.ts`:** اختبر عكس تحويل داخلي والتأكد من انعكاس **الصندوقين معاً**.
4. **`tests/money.test.ts`:** اختبر التخزين الفعلي في SQLite بقيم كبيرة ودقيقة (`1234567890123.4567`) وقيم صغيرة جداً (`0.00000001`) ومنع `Infinity`.
5. **`tests/transfer.test.ts`:** اختبر ترحيل `feeAmount`، والانتقال إلى `RETURNED`، ورفض `addCharge` على حوالة `CANCELLED`.
6. **`tests/auth.test.ts`:** اختبر منع قراءة PII بلا صلاحية، منع `VIEWER/CASHIER` من `audit_logs`، ومنع تصعيد النفس إلى `ADMIN`، وإبطال الجلسة فور تعطيل المستخدم.
7. **`tests/syncOutbox.test.ts`:** (عند مرحلة السيرفر) اختبر أن حركات الصناديق والشركاء والتسليم تكتب في `sync_outbox` وأن `pullUpdates` يطبق التعديلات فعلياً.

---

## القسم 5: أخطاء محرك المزامنة `ONLINE_SYNC` (مؤجّلة لمرحلة الربط بالسيرفر)

> **تنبيه:** لا تفعّل وضع `ONLINE_SYNC` في الإنتاج قبل إصلاح النقاط السبع التالية؛ أبقِ النظام على وضع `OFFLINE` حتى تبدأ مرحلة السيرفر.

| # | العطل | الملف والسطر | الحل عند بدء مرحلة السيرفر |
| :---: | :--- | :--- | :--- |
| 1 | **29 مسار كتابة لا يرسل إلى `sync_outbox`** (الصناديق، الشركاء، التسليم، تغيير الحالة، المستخدمون، العملات) | خدمات `cashbox`, `partner`, `delivery`, `transfer`, `auth`, `reference` | إجبار التسجيل في `sync_outbox` داخل طبقة المستودع/المعاملة لكل عملية كتابة |
| 2 | **`pullUpdates()` ثقب أسود:** يجلب الفروقات ثم يتجاهلها بينما يرفع `last_pulled_cursor` | `src/main/services/sync/syncEngine.service.ts:254` | بناء Delta Applier يطبق التعديلات بترتيب `server_commit_seq` داخل Transaction |
| 3 | **حمولة Outbox ترسل IDs محلية (SQLite) بدل UUIDs** | `syncOutbox.service.ts` والخدمات | استبدال كل المفاتيح الأجنبية داخل الـ payload بـ `*_uuid` ثابت عبر الأجهزة |
| 4 | **`resolveConflict()` صورية:** تغيّر حالة النص فقط ولا تعدّل الأرصدة | `src/main/services/sync/syncEngine.service.ts:291-302` · `sync.repository.ts:220` | تطبيق محرك تسوية مالية فعلي (عكس/اعتماد نسخة السيرفر مع قيد تدقيق) |
| 5 | **غياب عزل المستأجرين (`tenant_id` فارغ + `UNIQUE` عالمي)** | المخطط والخدمات | تعبئة `tenant_id` إجبارياً + تفعيل PostgreSQL RLS + قيود `UNIQUE(tenant_id, ...)` |
| 6 | **أعمدة `sync_version` و`synced_at` مجمّدة (لا تُحدّث)** | المستودعات | زيادة `sync_version` ذرياً في كل `UPDATE` للتحقق التفاؤلي (Optimistic Lock) |
| 7 | **عناصر `IN_FLIGHT` عالقة للأبد عند تعطل البرنامج + `bearerToken` من الواجهة** | `syncEngine.service.ts` · `system.ipc.ts:34` | إضافة `lease_expires_at` واسترجاع عند الإقلاع + Backoff/DLQ + حفظ التوكن في `Electron safeStorage` مع منع SSRF/HTTP غير المشفر |

---

## القسم 6: النواقص المطلوب إضافتها حسب مراحل التطوير

### المرحلة القريبة (أساسيات تشغيل المكتب)
- **`app_settings` + IPC:** حفظ اسم المكتب، العنوان، الهاتف، والشعار لتظهر تلقائياً على الإيصالات والفواتير.
- **`document_sequences`:** ترقيم رسمي مرتّب ببادئة الفرع (مثل `TR-2026-00001`) بدل العشوائي.
- **الطباعة الحرارية (`80mm ESC/POS`) وأرشفة PDF:** طباعة مباشرة من Electron + رمز تحقق QR موقّع بـ `HMAC` + جدول `print_jobs`.
- **استعادة النسخ الاحتياطي (`Restore`) + التشفير المحلي (`SQLCipher`):** حماية ملف SQLite على القرص بمفتاح محفوظ في `safeStorage` مع نسخ مجدول تلقائي.
- **إعداد التغليف (`electron-builder`):** بناء مثبّت Windows موقّع مع تحديث آمن (نسخة احتياطية قبل الترقية).

### المرحلة التالية (اكتمال مكتب الصرافة والحوالات)
- **العملة الأساسية:** `currencies.is_base` + أعمدة ثابتة `exchange_rate_to_base` و`amount_base` لحساب رأس المال والأرباح بعملة واحدة.
- **ورديات الكاشير والجرد اليومي:** جداول `teller_shifts`، `currency_denominations`، `shift_cash_counts`، وحساب عجز/فائض (`Over/Short`) وتسليم الخزينة على خطوتين.
- **مكتب الصرف (`FX Desk`):** فصل `buy_rate / sell_rate / mid_rate / expires_at` + جدول `fx_deals` + متوسط التكلفة (WAC) وصافي المركز (NOP).
- **حسابات العملاء وسداد الفواتير:** جداول `customer_accounts` و`payments` وعمود `paid_amount` بالفواتير وربط الشحنات بالصندوق.
- **توجيه الدفع والامتثال (KYC / FATF R.16):** `payment_splits` للدفع المختلط، `destination_partner_id`، رمز تسليم سري `payout_pin_hash`، مرفقات صور الهوية (`attachments` مشفّرة)، وسير موافقات المدير (`approval_requests`) للمبالغ الكبيرة أو الإلغاءات.
- **التقارير وإشعارات العملاء:** `api:report:dashboardSummary`، تقارير الأرباح والعمولات اليومية، وطابور رسائل WhatsApp/SMS بموافقة العميل.

---

## القسم 7: قائمة التحقق السريعة للمبرمج (`Checklist`)

### أولوية 1 — تثبيت الأساس المحلي (قبل أي تجربة مالية)
- [ ] تحويل التخزين المالي في SQLite من `REAL` إلى وحدات صحيحة أو `TEXT` عشري محكوم ومنع `Infinity` وتقريب الصفر.
- [ ] إضافة Backfill صريح لعمود `direction` في الترحيل `000200` + قيد `CHECK` + Partial `UNIQUE` على `reversed_transaction_id`.
- [ ] توحيد جميع التواريخ على UTC ISO-8601 وإصلاح فلترة `fromDate / toDate` وحساب `runningBalance`.
- [ ] توحيد مصدر الرصيد الافتتاحي (`OPENING_BALANCE`) وإلغاء الازدواجية.
- [ ] استخدام `BEGIN IMMEDIATE` على SQLite وترتيب `busy_timeout` قبل `WAL` ولفّ `runInitialSeed` داخل Transaction.
- [ ] استبدال `ON DELETE CASCADE` و`SET NULL` بـ `ON DELETE RESTRICT` وإضافة FKs الناقصة في `partner_account_transactions`.
- [ ] ترحيل `transfers.fee_amount` (أو حسم آليته)، فتح حالة `RETURNED`، ومنع `addCharge` على الحوالات الملغاة/المرتجعة.
- [ ] إصلاح `delivery.service.ts`: مصدر صرف واحد، احترام `feePaidBy`، مطابقة `receiverCustomerId`، وتوحيد إشارة الشريك.
- [ ] ربط عكس تسوية الشريك بحركة الصندوق، وعكس طرفي التحويل الداخلي معاً ذرياً، ومنع عكس قيود الحوالات منفردةً.
- [ ] إضافة شرط `effective_at <= NOW()` في `getLatestExchangeRate` ومنع تعديل `decimal_places` بعد الاستخدام.
- [ ] ربط النسخ الاحتياطي بـ Electron `dialog`، منع `unlinkSync` المسبق ومسارات UNC، التحقق بـ `readonly: true`، وإضافة `Restore`.
- [ ] تفعيل Global IPC Auth Gate، إغلاق القنوات الثمانية المفتوحة، فصل `AUDIT_VIEW` عن `REPORT_VIEW`، تحويل شرط `partner.service.ts` إلى `AND`، منع ترقية النفس إلى `ADMIN`، إبطال الجلسات عند التعطيل، وإزالة كلمة المرور الثابتة `Admin@12345!`.
- [ ] توجيه `src/main/main.ts` بالإنتاج إلى `dist-renderer/index.html` مع CSP و`singleInstanceLock` وإغلاق آمن للقاعدة.
- [ ] تحديث الاختبارات السبعة لتغطي الأخطاء الحقيقية أعلاه.

### أولوية 2 — تسهيل الواجهة والتشغيل اليومي
- [ ] إرجاع الأسماء والعملات بـ `JOIN` في نتائج البحث + تفعيل `query` والترقيم الحقيقي بالكشوفات + `accountsSummary` للشركاء.
- [ ] إضافة `app_settings` (هوية المكتب وشعاره) و`document_sequences` للترقيم الرسمي.
- [ ] ترقية `reconciliation.service.ts` لفحص القيود المتقاطعة والعكوس والتسليمات.
- [ ] إضافة الطباعة الحرارية `80mm` وأرشفة PDF وتدوير ملفات السجلات.

### أولوية 3 — التوسّع ثم الربط بالسيرفر
- [ ] العملة الأساسية، ورديات الكاشير والجرد، سعر شراء/بيع منفصل (`fx_deals`)، حسابات العملاء والدفعات.
- [ ] تشفير SQLite (`SQLCipher`)، مرفقات الهوية (`attachments`)، رمز التسليم السري، وموافقات المدير.
- [ ] إعادة بناء `ONLINE_SYNC` بالكامل (تغطية الـ 29 outbox، تطبيق `pullUpdates`، التحويل إلى `UUID`، عزل `tenant_id` وRLS، وحل التعارضات الحقيقي) قبل تفعيل وضع السحابة.
