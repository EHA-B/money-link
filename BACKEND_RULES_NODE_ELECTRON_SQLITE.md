# قواعد تطوير Backend لنظام الحوالات المالية
## Node.js + Electron + SQLite

> **الغرض من هذا الملف:** هذا المستند هو المرجع الإلزامي لأي مطور أو ذكاء اصطناعي يعمل على Backend النظام.  
> لا يجوز إنشاء CRUD أو Transaction أو تعديل قاعدة البيانات بطريقة تخالف هذه القواعد إلا بعد قرار موثق ومراجعة بشرية.

---

# 1. الهدف الأساسي

النظام هو تطبيق Desktop محلي مبني باستخدام:

- Electron
- Node.js
- SQLite
- Renderer/UI منفصل عن Backend
- IPC كطبقة اتصال بين الواجهة وBackend

النظام يتعامل مع بيانات مالية حساسة، لذلك الأولوية بالترتيب:

1. صحة البيانات المالية.
2. سلامة العلاقات بين البيانات.
3. الأمان.
4. الخصوصية.
5. إمكانية التتبع والمراجعة.
6. سهولة الصيانة.
7. الأداء.

**لا يتم التضحية بصحة البيانات أو الأمان من أجل اختصار الكود.**

---

# 2. قاعدة معمارية أساسية في Electron

## ممنوع

لا يسمح للـ Renderer بالوصول مباشرة إلى:

- SQLite
- filesystem الحساس
- `child_process`
- `process`
- مفاتيح التشفير
- أسرار التطبيق
- SQL
- APIs إدارية حساسة

ولا يسمح بوضع:

```js
nodeIntegration: true
```

في Renderer.

## المطلوب

التدفق يكون:

```text
React / Renderer
       │
       ▼
Preload
       │
       ▼
Validated IPC
       │
       ▼
Application Service
       │
       ▼
Repository / Database
       │
       ▼
SQLite
```

يجب تفعيل `contextIsolation` وsandbox قدر الإمكان، وعدم كشف API عامة مثل `ipcRenderer.send` مباشرة للواجهة. Electron توصي أيضًا بالتحقق من مصدر رسائل IPC وعدم إعطاء Renderer صلاحيات Node مباشرة. citeturn0search0turn0search1turn0search2

---

# 3. قاعدة IPC

كل IPC endpoint يجب أن يكون محددًا ومحدودًا.

## ممنوع

```js
window.api.send("execute-sql", sql);
```

أو:

```js
window.api.db(query);
```

أو:

```js
contextBridge.exposeInMainWorld("api", {
  send: ipcRenderer.send
});
```

هذا يعطي الواجهة صلاحية عامة وخطيرة.

## المطلوب

```js
window.api.transfers.create(data)
window.api.transfers.getById(id)
window.api.transfers.search(filters)
window.api.transfers.deliver(data)
```

كل عملية لها:

- اسم واضح
- Input schema
- Authorization
- Service
- Repository
- Error handling

ويجب التحقق من `sender` لكل IPC حساس. هذا من توصيات Electron الأمنية الرسمية. citeturn0search0

---

# 4. ممنوع SQL من الواجهة

الـ Renderer لا يعرف:

```sql
SELECT ...
INSERT ...
UPDATE ...
DELETE ...
```

الـ Renderer يتعامل مع DTOs فقط.

مثال:

```js
await window.api.transfers.create({
  senderId,
  receiverId,
  amount,
  currencyId
});
```

والـ Backend هو الذي يحدد SQL.

---

# 5. Structure المقترح للـ Backend

```text
src/
├── main/
│   ├── main.js
│   ├── ipc/
│   │   ├── transfer.ipc.js
│   │   ├── customer.ipc.js
│   │   ├── partner.ipc.js
│   │   └── shipment.ipc.js
│   │
│   ├── services/
│   │   ├── transfer.service.js
│   │   ├── delivery.service.js
│   │   ├── partner.service.js
│   │   ├── cashbox.service.js
│   │   └── shipment.service.js
│   │
│   ├── repositories/
│   │   ├── transfer.repository.js
│   │   ├── customer.repository.js
│   │   ├── partner.repository.js
│   │   └── cashbox.repository.js
│   │
│   ├── validators/
│   ├── auth/
│   ├── db/
│   ├── audit/
│   └── utils/
│
├── preload/
│   └── preload.js
│
└── renderer/
```

---

# 6. مسؤولية كل طبقة

## IPC

مسؤوليته:

- استقبال الطلب.
- التحقق من هوية المستخدم/الجلسة.
- التحقق من صلاحية العملية.
- التحقق من input.
- استدعاء Service.
- إعادة DTO آمن.

لا يحتوي على Business Logic مالي.

---

## Service

هنا توجد قواعد النظام.

مثلاً:

```text
createTransfer()
deliverTransfer()
cancelTransfer()
addExpense()
settlePartner()
```

الـ Service هو المسؤول عن:

- Business Rules
- Authorization
- Transactions
- إنشاء الحركات المالية
- Audit
- التحقق من الحالة الحالية

---

## Repository

مسؤوليته:

- SQL فقط.
- القراءة والكتابة من SQLite.
- لا يحتوي على قرارات Business.

مثلاً:

```text
transferRepository.findById()
transferRepository.insert()
transferRepository.updateStatus()
```

---

# 7. قاعدة CRUD

ليس كل جدول يسمح له بـ CRUD كامل.

## جداول البيانات المرجعية

مثل:

- currencies
- financial_categories
- transfer_statuses
- shipment_statuses
- roles
- permissions

يمكن أن يكون لها:

```text
Create
Read
Update
```

لكن Delete يجب أن يكون غالبًا:

```text
Deactivate / Soft Delete
```

وليس حذفًا فعليًا.

---

# 8. الجداول المالية ليست CRUD عادي

الجداول التالية لا تعامل كـ CRUD حر:

- transfers
- transfer_deliveries
- partner_account_transactions
- cashbox_transactions
- transfer_charges
- invoices
- audit_logs

مثلاً لا يسمح:

```text
UPDATE cashbox_transactions
SET amount = 500
```

لمجرد تعديل البيانات.

بدلًا من ذلك:

```text
Original transaction
       │
       ▼
Correction / Reversal
       │
       ▼
New transaction
```

أي أن السجل المالي الأصلي يبقى محفوظًا.

---

# 9. لا تحذف عملية مالية

## ممنوع

```js
DELETE FROM transfers WHERE id = ?
```

إذا كانت الحوالة دخلت في دورة مالية.

## المطلوب

استخدام:

```text
CANCELLED
RETURNED
REVERSED
```

مع تسجيل السبب والمستخدم والتاريخ.

إذا حدث خطأ مالي، تتم معالجته بحركة عكسية أو تصحيحية، وليس بمسح التاريخ.

---

# 10. قاعدة Transactions

أي عملية تؤثر على أكثر من سجل مالي يجب أن تكون داخل **SQLite transaction واحدة**.

مثال تسليم حوالة:

```text
BEGIN
    verify transfer
    verify receiver
    verify delivery partner
    calculate delivery fee
    create delivery
    create partner ledger movement
    create cashbox movement if applicable
    update transfer status
    create audit log
COMMIT
```

إذا فشل أي جزء:

```text
ROLLBACK
```

ولا يجوز أن يصبح النظام في حالة نصف مكتملة.

SQLite يدعم معاملات `BEGIN/COMMIT/ROLLBACK`، والمعاملة هي الوحدة التي يجب أن تحافظ على التغييرات كعملية واحدة. citeturn0search7

---

# 11. مثال مهم: إنشاء حوالة

إنشاء حوالة قد يتطلب:

1. إنشاء transfer.
2. تسجيل الحالة الأولى.
3. تسجيل حركة الطرف الخارجي إن كانت الحوالة من مكتب/مندوب.
4. تسجيل حركة الصندوق إن كانت الأموال دخلت الصندوق.
5. تسجيل المصاريف/المقبوضات المرتبطة.
6. إنشاء audit log.

كل ذلك يجب أن يكون Transaction واحدة إذا كان ناتج العملية الواحدة يعتمد عليه.

---

# 12. مثال مهم: تسليم حوالة

عند التسليم:

```text
BEGIN TRANSACTION

1. Load transfer FOR UPDATE equivalent / serialized write path
2. Verify transfer is deliverable
3. Verify receiver
4. Verify national ID / phone according to business rules
5. Verify delivery partner if applicable
6. Calculate/confirm delivery commission
7. Create transfer_deliveries
8. Create delivery commission/partner ledger movement
9. Create cashbox movement if applicable
10. Change transfer status to DELIVERED
11. Add transfer status history
12. Add audit log

COMMIT
```

لا يتم اعتبار الحوالة `DELIVERED` قبل نجاح جميع العمليات الضرورية.

---

# 13. عمولة مكتب/مندوب التسليم

يجب التفريق بين:

```text
عمولة الإرسال
```

و:

```text
عمولة التسليم
```

عمولة التسليم مرتبطة بـ:

```text
transfer_deliveries
```

وليس بمجرد إنشاء الحوالة.

يجب تسجيل:

```text
delivery_partner_id
delivery_fee
delivery_fee_currency_id
fee_paid_by
amount_delivered
```

مثال:

```text
Transfer amount       = 1000 USD
Delivery commission   = 10 USD
Fee paid by           = RECEIVER
Amount delivered      = 1000 USD
```

أو:

```text
Transfer amount       = 1000 USD
Delivery commission   = 10 USD
Fee paid by           = RECEIVER
Amount delivered      = 990 USD
```

حسب Business Rule المعتمد.

**لا يفترض الذكاء الاصطناعي طريقة احتساب العمولة من تلقاء نفسه.**

---

# 14. حسابات المندوبين والمكاتب

رصيد المندوب/المكتب ليس قيمة يتم تعديلها يدويًا.

المصدر الحقيقي هو:

```text
Partner Account Transactions
```

الرصيد:

```text
Opening Balance
+
Incoming movements
-
Outgoing movements
+
Adjustments
-
Reversals
```

ويحسب لكل:

```text
Partner + Currency
```

بشكل مستقل.

مثال:

```text
XYZ Office
USD = +2,500
EUR = -300
YER = +500,000
```

لا يجوز استخدام رصيد USD لتعويض EUR.

---

# 15. ممنوع تعديل الرصيد مباشرة

## ممنوع

```js
UPDATE partner_accounts
SET balance = balance + 1000
```

بدون إنشاء حركة.

## المطلوب

إنشاء:

```text
partner_account_transactions
```

ثم حساب الرصيد من Ledger.

إذا تم استخدام cached balance لتحسين الأداء مستقبلًا، يجب اعتباره قيمة مشتقة ويجب أن توجد آلية reconciliation للتحقق منه.

---

# 16. الصندوق

نفس القاعدة تنطبق على `cashboxes`.

لا يتم:

```text
UPDATE cashbox SET balance = ...
```

كحل عادي.

بل تسجل:

```text
cashbox_transactions
```

مثال:

```text
+1000 USD
PARTNER_IN
"Received from XYZ Office"
```

---

# 17. قاعدة العملات والمبالغ

## ممنوع استخدام JavaScript Number للحسابات المالية الحساسة

لا تعتمد على:

```js
0.1 + 0.2
```

في الحسابات المالية.

لأن floating point قد ينتج أخطاء.

يفضل استخدام:

- Integer minor units عندما تكون مناسبة للعملة.
- أو Decimal library موثوقة.
- وعدم استخدام `Number` كمرجع مالي نهائي.

مثال:

```text
1000.50 USD
```

يمكن تمثيلها حسب سياسة النظام بوحدات أصغر:

```text
100050 cents
```

ويجب أن تكون سياسة الدقة موحدة لكل عملة.

---

# 18. سعر الصرف

عند إنشاء حوالة:

```text
exchange_rate
```

المستخدم فعليًا يجب أن يحفظ داخل الحوالة.

لا تعتمد الحوالة القديمة على:

```text
current exchange rate
```

لأن السعر قد يتغير.

مثال:

```text
Transfer:
USD → YER
Rate at transaction time = 1500
```

حتى لو أصبح السعر لاحقًا:

```text
1600
```

تبقى الحوالة القديمة على:

```text
1500
```

---

# 19. Validation

كل Input قادم من:

- Renderer
- IPC
- import
- ملف
- external integration

يجب التحقق منه.

يفضل استخدام schema validation مثل:

```text
Zod
```

أو بديل موثوق.

مثال:

```js
CreateTransferSchema
```

يتحقق من:

- sender
- receiver
- currency
- amount
- exchange rate
- transfer type
- partner
- required fields
- numeric limits

لا تعتمد على Validation في React فقط.

**Validation في الواجهة لتحسين UX، وValidation في Backend للحماية والصحة.**

---

# 20. Authorization

كل عملية حساسة يجب أن تتحقق من:

```text
Who is the user?
What role does the user have?
Does the user have this permission?
Is this operation allowed in the current state?
```

مثلاً:

```text
TRANSFER_CREATE
TRANSFER_EDIT
TRANSFER_CANCEL
TRANSFER_DELIVER
PARTNER_BALANCE_VIEW
CASHBOX_TRANSACTION_CREATE
REPORT_VIEW
USER_MANAGE
```

لا تعتمد على إخفاء زر من الواجهة كوسيلة Authorization.

---

# 21. Authentication

كلمات المرور لا تخزن أبدًا كنص صريح.

## ممنوع

```text
password = "123456"
```

## المطلوب

Password hashing باستخدام خوارزمية مناسبة.

Node.js يوفر `crypto.scrypt` كـ password-based key derivation function، مع salt عشوائي وفريد؛ توصي وثائق Node بأن يكون الـ salt عشوائيًا وبحجم لا يقل عن 16 bytes. citeturn0search8

لا يتم تسجيل password أو password hash في logs.

---

# 22. Session

بعد تسجيل الدخول، لا ترسل password مع كل IPC.

يجب إنشاء session داخل Main/Backend.

كل عملية حساسة تعتمد على:

```text
current authenticated user
```

ولا تسمح للـ Renderer بإرسال:

```text
created_by = 5
```

والاعتماد عليه مباشرة.

الـ Backend هو الذي يحدد المستخدم الحالي.

---

# 23. لا تثق في IDs القادمة من الواجهة

مثال:

```js
deliverTransfer({
  transferId: 10,
  deliveredBy: 1
})
```

لا تثق في:

```text
deliveredBy = 1
```

Backend يستخرج المستخدم الحالي من session.

الـ user ID المرسل من Renderer لا يعتبر مصدر ثقة.

---

# 24. منع IDOR / Broken Authorization

حتى لو كان:

```text
transferId = 100
```

موجودًا، يجب التأكد أن المستخدم لديه صلاحية رؤية/تعديل العملية.

لا يكفي:

```sql
SELECT * FROM transfers WHERE id = ?
```

ثم إرجاع البيانات.

يجب تطبيق Authorization قبل العملية أو ضمن Service.

---

# 25. SQL Injection

لا تستخدم:

```js
db.prepare(`SELECT * FROM customers WHERE name = '${name}'`);
```

استخدم parameters:

```js
db.prepare(`
    SELECT *
    FROM customers
    WHERE name = ?
`).get(name);
```

ولا تسمح أبدًا بأن تأتي أسماء الجداول أو الأعمدة الحساسة من المستخدم مباشرة.

إذا احتجت dynamic sorting/filtering، استخدم allowlist:

```js
const allowedSortFields = [
  "created_at",
  "full_name"
];
```

---

# 26. SQLite Foreign Keys

يجب تفعيل:

```sql
PRAGMA foreign_keys = ON;
```

عند إنشاء كل اتصال SQLite.

SQLite لا يعتمد على افتراض أن Foreign Keys مفعلة تلقائيًا؛ يجب تفعيلها صراحة. citeturn0search4

---

# 27. SQLite WAL

للتطبيق المحلي، يمكن استخدام:

```sql
PRAGMA journal_mode = WAL;
```

WAL يمكن أن يحسن التزامن بين القراءات والكتابات ويكون مناسبًا للسيناريو المحلي، لكنه ليس مناسبًا لقاعدة بيانات موجودة على network filesystem. citeturn0search3

لا تضع ملف SQLite/WAL على network share إلا بعد دراسة المتطلبات والقيود.

---

# 28. SQLite PRAGMA المقترحة

عند فتح اتصال:

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
```

ويجب اختيار `synchronous` وفق سياسة durability المطلوبة.

لا تستخدم:

```sql
PRAGMA synchronous = OFF;
```

في نظام مالي.

توثيق SQLite يوضح أن إعدادات synchronous تؤثر في durability، وأن WAL مع `synchronous=NORMAL` يمثل مفاضلة بين الأداء والمتانة، لذلك يجب اتخاذ القرار بشكل واعٍ وليس عشوائيًا. citeturn0search9

---

# 29. Concurrency

SQLite يسمح بكاتب واحد في الوقت نفسه.

لذلك يجب:

- تقليل مدة Transaction.
- عدم تنفيذ عمليات network طويلة داخل transaction.
- عدم انتظار UI داخل transaction.
- استخدام busy timeout.
- إعادة المحاولة بشكل محدود عند `SQLITE_BUSY`.
- عدم إنشاء transaction ضخمة بلا حاجة.

---

# 30. لا تعمل Network/API داخل Transaction

## ممنوع

```text
BEGIN

INSERT transfer

call external API
wait 10 seconds

INSERT ledger

COMMIT
```

إذا كانت هناك خدمة خارجية، صمم العملية بشكل منفصل أو باستخدام state machine/outbox حسب الحاجة.

---

# 31. Idempotency

أي عملية مالية يمكن أن يضغط عليها المستخدم مرتين أو تصل مرتين بسبب retry.

مثال:

```text
Create Transfer
```

لا يجب أن يؤدي إلى:

```text
TR-1001
TR-1002
```

بسبب double click أو retry غير مقصود.

يجب وجود:

- unique business identifiers
- request/idempotency key عند الحاجة
- checks داخل transaction

---

# 32. الحالات State Machine

لا تسمح بتغيير الحالة عشوائيًا.

مثلاً:

```text
PENDING
   ↓
PROCESSING
   ↓
READY
   ↓
DELIVERED
```

لا تسمح:

```text
DELIVERED → PROCESSING
```

إلا من خلال عملية تصحيح/إرجاع معتمدة.

Service هو المسؤول عن انتقال الحالة.

---

# 33. Audit Log

كل عملية حساسة يجب أن تسجل:

```text
user_id
action
table
record_id
old_values
new_values
created_at
```

خصوصًا:

- إنشاء حوالة.
- تعديل حوالة.
- إلغاء حوالة.
- تسليم حوالة.
- إضافة مصروف.
- إضافة مقبوض.
- تعديل سعر صرف.
- تعديل حساب طرف.
- تعديل صندوق.
- إدارة المستخدمين والصلاحيات.

لا تسجل كلمات المرور أو الأسرار داخل audit.

---

# 34. Privacy

بيانات مثل:

- الاسم
- الهاتف
- الرقم الوطني
- أرصدة المندوبين
- أرصدة الصناديق
- الحوالات

تعتبر بيانات حساسة داخل سياق التطبيق.

لذلك:

- لا تظهر إلا لمن لديه صلاحية.
- لا ترسل إلى Renderer إلا عند الحاجة.
- لا تسجل في console.
- لا ترسل إلى analytics خارجية.
- لا ترسل إلى AI أو API خارجي إلا بقرار صريح ومبرر.

---

# 35. Logging

## ممنوع

```js
console.log(req);
console.log(user);
console.log(password);
console.log(transfer);
```

خصوصًا في Production.

Logs يجب أن تحتوي على معلومات تشخيصية دون كشف:

- passwords
- national IDs كاملة عند عدم الحاجة
- financial secrets
- session tokens
- encryption keys

يمكن استخدام masking:

```text
National ID:
********1234
```

عند الحاجة.

---

# 36. Error Handling

لا تعرض للمستخدم:

```text
SQLITE_CONSTRAINT: UNIQUE constraint failed ...
```

أو stack trace كامل.

Backend يحول الأخطاء إلى أخطاء معروفة:

```text
TRANSFER_NOT_FOUND
TRANSFER_ALREADY_DELIVERED
INVALID_TRANSFER_STATE
INSUFFICIENT_CASHBOX_BALANCE
PARTNER_ACCOUNT_NOT_FOUND
UNAUTHORIZED
VALIDATION_ERROR
```

أما التفاصيل التقنية فتذهب إلى secure log.

---

# 37. لا تخفي الأخطاء

ممنوع:

```js
try {
   ...
} catch {
   return null;
}
```

هذا قد يؤدي إلى فساد مالي غير ملحوظ.

يجب:

```text
Catch
→ log safely
→ rollback
→ return controlled error
```

---

# 38. Balance Validation

قبل أي عملية صرف:

```text
Cashbox balance >= amount
```

وقبل أي تسوية مع طرف:

```text
Partner account state is valid
```

لكن لا تعتمد على:

```text
SELECT balance
ثم لاحقًا UPDATE
```

خارج Transaction.

يجب تنفيذ القراءة والتحقق والتسجيل ضمن نفس العملية الذرية قدر الإمكان.

---

# 39. Reconciliation

يجب توفير وظائف تحقق دورية:

## Cashbox

```text
Opening Balance
+ In
- Out
= Calculated Balance
```

## Partner

```text
Opening Balance
+ Incoming
- Outgoing
= Partner Balance
```

## Transfer

يجب التأكد من تطابق:

```text
transfer
delivery
fees
partner movements
cashbox movements
```

إذا ظهر فرق، لا يتم إصلاحه بتعديل الرصيد مباشرة.

يتم إنشاء Adjustment موثق.

---

# 40. Deletion Policy

## بيانات مرجعية

يمكن:

```text
is_active = 0
```

بدل الحذف.

## بيانات العملاء

يفضل عدم حذف العميل إذا كان له تاريخ عمليات.

## الحوالات

لا تحذف بعد إنشاء عمليات مالية مرتبطة.

## Ledger

لا يحذف.

## Audit

لا يحذف من الواجهة العادية.

---

# 41. Database Migrations

لا يتم تعديل schema يدويًا في Production.

يجب استخدام:

```text
migrations/
  001_initial.sql
  002_add_delivery_commission.sql
  003_add_partner_fee_rules.sql
```

كل migration:

- لها رقم.
- تنفذ مرة واحدة.
- تسجل في migration table.
- يمكن التحقق من version الحالية.

---

# 42. Backup

يجب توفير Backup للـ SQLite database.

لكن:

```text
copy database.db
```

أثناء وجود عمليات كتابة قد لا يكون أفضل طريقة.

يجب استخدام آلية backup مناسبة لـ SQLite أو إيقاف الكتابة أثناء النسخ حسب تصميم التطبيق.

النسخ الاحتياطي يجب أن يشمل:

```text
database
+
required configuration
```

مع عدم نسخ الأسرار بشكل مكشوف.

---

# 43. Restore

يجب اختبار Restore فعليًا.

وجود:

```text
backup.db
```

لا يعني أن النسخة صالحة.

يجب أن نستطيع:

```text
Create backup
→ restore backup
→ open database
→ PRAGMA integrity_check
→ verify important records
```

---

# 44. Integrity Check

يجب توفير أمر إداري/اختبار:

```sql
PRAGMA integrity_check;
```

وكذلك التحقق من:

- foreign keys
- orphan records
- ledger consistency
- cashbox consistency

---

# 45. Secrets

لا تضع:

```text
password
encryption key
API key
```

داخل:

```text
source code
Git
SQLite
renderer bundle
```

إذا كان التطبيق يحتاج secret محليًا، استخدم secure OS storage حيثما كان ذلك مناسبًا.

---

# 46. Electron Security

يجب على المشروع الالتزام على الأقل بـ:

```text
contextIsolation: true
nodeIntegration: false
sandbox: true (where compatible)
```

مع:

- CSP مناسبة.
- عدم تحميل remote untrusted content.
- عدم استخدام `shell.openExternal` مع URL غير موثوق.
- تقييد navigation.
- عدم تعطيل `webSecurity`.
- تحديث Electron باستمرار.

هذه النقاط متوافقة مع قائمة Electron الأمنية الرسمية. citeturn0search0

---

# 47. Dependency Policy

قبل إضافة package:

1. هل نحتاجها فعلًا؟
2. هل لها صيانة؟
3. هل لها vulnerabilities معروفة؟
4. هل يمكن تنفيذ الوظيفة بدونها؟
5. هل حجمها وتأثيرها مناسب للتطبيق؟

يجب استخدام:

```text
npm audit
```

وأدوات dependency scanning المناسبة.

Electron نفسها توصي بتقييم dependencies والحفاظ على Electron حديثًا لأن التطبيق يضم Electron وChromium وNode.js معًا. citeturn0search0

---

# 48. لا تستخدم Package لمجرد الاختصار

القاعدة:

```text
Less dependencies
+
well maintained dependencies
+
clear purpose
```

أفضل من إضافة عشرات packages.

---

# 49. DTO Policy

لا ترجع database row كاملًا إلى Renderer بشكل تلقائي.

مثلاً:

```js
SELECT * FROM users
```

ثم إرسال كل شيء.

بدل ذلك:

```js
{
  id,
  username,
  fullName,
  isActive
}
```

ولا ترسل:

```text
password_hash
internal security fields
```

---

# 50. Input / Output Contract

كل endpoint يجب أن يكون له:

```text
Input Schema
Output Schema
Errors
Permissions
Transaction behavior
Audit behavior
```

مثال:

```text
transfer.deliver

INPUT:
{
    transferId,
    receiverId,
    deliveryPartnerId,
    deliveryFee,
    feePaidBy
}

PERMISSION:
TRANSFER_DELIVER

TRANSACTION:
YES

AUDIT:
YES

OUTPUT:
{
    transfer,
    delivery
}
```

---

# 51. قاعدة AI

إذا قام الذكاء الاصطناعي بإنشاء CRUD أو Service:

**لا يجوز له اختراع Business Rules.**

إذا كان المطلوب غير واضح:

```text
DO NOT GUESS
```

بل:

1. استخدم القواعد الموجودة في هذا المستند.
2. استخدم schema الحالية.
3. ابحث عن Service مشابه.
4. حافظ على نفس النمط.
5. إذا كانت قاعدة العمل غير محددة، ضع TODO واضحًا أو اطلب قرارًا بشريًا.

---

# 52. AI ممنوع من هذه التصرفات

لا يجوز للذكاء الاصطناعي:

- حذف جدول.
- تغيير نوع حقل مالي.
- إزالة Foreign Key.
- إزالة Audit.
- تجاوز Authorization.
- إضافة SQL مباشر في Renderer.
- تخزين password plaintext.
- تغيير طريقة حساب الرصيد بدون توثيق.
- حذف Ledger records.
- إضافة migration destructive بدون موافقة.
- تعطيل security settings لتجاوز مشكلة.
- استخدام `any` أو bypass validation كحل سريع.
- تجاهل transaction لأن العملية "بسيطة".

---

# 53. AI عند إنشاء CRUD

قبل إنشاء CRUD يجب أن يحدد:

```text
1. Entity
2. Allowed operations
3. Required permissions
4. Validation schema
5. Relations
6. Soft delete policy
7. Audit requirement
8. Transaction requirement
9. Sensitive fields
10. Tests
```

ثم ينفذ.

---

# 54. AI عند إنشاء Transaction مالية

يجب أن يكتب أولًا خطة العملية:

```text
BEGIN
  Validate
  Authorize
  Read current state
  Check business rules
  Insert/update required records
  Insert ledger movements
  Insert audit
COMMIT
```

ثم الكود.

إذا فشل أي step:

```text
ROLLBACK
```

---

# 55. قاعدة عدم التكرار

قبل إنشاء جدول جديد أو Service جديد:

```text
هل توجد وظيفة تؤدي نفس الغرض؟
```

لا ننشئ:

```text
partner_balance
partner_ledger
partner_account_balance
```

ثلاثة أنظمة لنفس الفكرة.

المصدر المالي يجب أن يكون واضحًا:

```text
partner_account_transactions
```

---

# 56. قاعدة Single Source of Truth

لكل معلومة مالية يجب أن يكون هناك مصدر أساسي واحد.

مثال:

```text
Partner Balance
→ partner_account_transactions
```

```text
Cashbox Balance
→ cashbox_transactions
```

```text
Transfer Status
→ transfers.status_id
```

```text
Status History
→ transfer_status_history
```

لا تنشئ نسخًا متضاربة من نفس الحقيقة.

---

# 57. Testing

كل Service مالي يجب أن يحتوي على اختبارات:

### Positive

```text
Create valid transfer
Deliver valid transfer
Add valid expense
Receive money from partner
```

### Negative

```text
Duplicate transfer
Invalid customer
Invalid currency
Negative amount
Unauthorized user
Deliver already delivered transfer
Insufficient balance
Invalid status transition
```

### Atomicity

اختبر أن:

```text
If step 4 fails:
steps 1-3 are rolled back.
```

---

# 58. اختبارات خاصة بالمال

يجب اختبار:

```text
0
negative values
very large values
decimal values
currency precision
rounding
exchange rates
fees
delivery commissions
refunds
reversals
```

---

# 59. Acceptance Checklist لأي CRUD

قبل قبول أي CRUD:

- [ ] Validation موجود.
- [ ] Authorization موجود.
- [ ] SQL parameterized.
- [ ] Foreign keys محترمة.
- [ ] Soft delete عند الحاجة.
- [ ] Audit عند الحاجة.
- [ ] Error handling.
- [ ] No sensitive data leakage.
- [ ] Tests.
- [ ] IPC API محدود.
- [ ] DTO واضح.
- [ ] لا يوجد Business Logic في Renderer.

---

# 60. Acceptance Checklist لأي Financial Transaction

- [ ] هل العملية داخل SQLite transaction؟
- [ ] هل يوجد Authorization؟
- [ ] هل يوجد Validation؟
- [ ] هل الحالة الحالية تسمح؟
- [ ] هل الرصيد تم التحقق منه؟
- [ ] هل كل الحركات المالية مرتبطة بالعملية؟
- [ ] هل يوجد Audit Log؟
- [ ] هل العملية قابلة للـ Reversal؟
- [ ] هل يمكن تكرار الطلب دون تكرار مالي؟
- [ ] هل فشل أي جزء يؤدي إلى Rollback؟
- [ ] هل يمكن عمل Reconciliation لاحقًا؟
- [ ] هل الحسابات تستخدم Decimal/Integer وليس floating-point غير المنضبط؟

---

# 61. قاعدة ذهبية

> **لا نعدّل الرصيد، بل نسجل الحركة التي أدت إلى تغير الرصيد.**

و:

> **لا نحذف الخطأ المالي، بل نسجل تصحيحه.**

و:

> **لا نثق في Renderer، بل نتحقق في Backend.**

و:

> **لا نضع Business Rules في UI.**

و:

> **لا نستخدم Transaction جزئية لعملية مالية متعددة الخطوات.**

و:

> **لا نخمن Business Rule غير محددة.**

---

# 62. Definition of Done

أي Feature تعتبر مكتملة فقط عندما يكون لديها:

```text
UI
+
IPC
+
Validation
+
Authorization
+
Service
+
Repository
+
Database constraints
+
Transaction handling
+
Audit
+
Error handling
+
Tests
```

حسب طبيعة الـ Feature.

إذا كانت مالية، يجب أيضًا أن يكون لها:

```text
Ledger impact
+
Cashbox impact if applicable
+
Partner impact if applicable
+
Reversal strategy
+
Reconciliation consideration
```

---

# 63. المرجع النهائي

في حال وجود تعارض بين:

- UI
- كود قديم
- اقتراح AI
- CRUD موجود
- Business requirement
- Database schema

لا يتم اختيار الحل الأسهل تلقائيًا.

الأولوية:

```text
Business Rule المعتمدة
        ↓
Security
        ↓
Data Integrity
        ↓
Financial Correctness
        ↓
Architecture
        ↓
Performance
        ↓
Convenience
```

وأي تغيير جوهري يجب أن يكون موثقًا في migration أو architecture decision.

---

## مراجع تقنية

- Electron Security:
  https://www.electronjs.org/docs/latest/tutorial/security
- Electron Context Isolation:
  https://www.electronjs.org/docs/latest/tutorial/context-isolation
- Electron Process Sandboxing:
  https://www.electronjs.org/docs/latest/tutorial/sandbox
- Node.js Crypto / scrypt:
  https://nodejs.org/api/crypto.html
- SQLite Transactions:
  https://www.sqlite.org/lang_transaction.html
- SQLite Foreign Keys:
  https://www.sqlite.org/foreignkeys.html
- SQLite WAL:
  https://www.sqlite.org/wal.html

---

# Final Rule

**أي كود جديد يجب أن يجعل النظام أكثر صحة وأمانًا وقابلية للتدقيق، وليس فقط أن يجعل الـ Feature تعمل.**

إذا كان هناك شك بين:

```text
حل سريع
```

و:

```text
حل يحافظ على سلامة البيانات والـ Ledger والخصوصية
```

فالقاعدة هي اختيار الحل الثاني.
