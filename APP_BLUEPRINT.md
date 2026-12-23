# Desktop Accounting App Blueprint (derived from StockLite)

> **Audience:** any AI agent or developer building a *similar* offline-first desktop business app (inventory, clinic, rentals, school fees, workshop…). The inventory domain is incidental. The reusable core is: **Electron + SQLite + migrations + IPC API + an accounting core (cashboxes, parties, payments, income/expense, multi-currency) + GitHub auto-release.**
>
> Every section has: **Pattern** (what StockLite does, with file references), **Rules** (do this), and **Improve** (known weaknesses of StockLite – do *not* copy these blindly).

---

## 0. TL;DR – the 12 commandments

1. **Single source of truth for money = append-only ledger rows**, balances are cached columns updated *in the same DB transaction*.
2. **Never delete or silently edit financial records.** Reverse (create an opposite record, mark original `reversed`) or edit with an audit trail.
3. **Every financial mutation = one atomic DB transaction**: business record + cashbox movement + party balance + activity log.
4. **No generic CRUD for financial entities** exposed to the UI. Expose *intent-named* operations (`recordSalePayment`, `reversePayment`, `transfer`), not `createPayment/updatePayment/deletePayment`.
5. **Store every amount with `currency`, `exchange_rate`, and `amount_base`** (value in the base currency) – always.
6. **Renderer never touches the DB or Node.** Only `contextBridge` → IPC → controller.
7. **Every IPC response is `{success, data}` or `{success:false, error:{code,message,details}}`** with stable machine-readable error codes; UI maps codes → localized messages.
8. **Schema changes only via timestamped migrations.** Never `ALTER TABLE` at runtime in controllers.
9. **Auth gate is global** (wrap `ipcMain.handle`), not per-handler.
10. **Auto-update + release is one command** (`npm run release`).
11. **Back up automatically; test restore.**
12. **Audit everything** (`activity_logs` with old/new JSON + user id).

---

## 1. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Shell | Electron 30 (`electron`, `electron-builder`, `electron-updater`) | `contextIsolation: true`, `nodeIntegration: false` |
| Build | Vite 5 + `vite-plugin-electron/simple` | one config builds main, preload, renderer |
| UI | React 18 + TypeScript + React Router 7 (HashRouter-compatible `base: "./"`) + Tailwind 4 + Radix primitives + `react-hook-form` + `sonner` toasts + `lucide-react` | RTL/Arabic (Tajawal font) |
| DB | SQLite via `sqlite3` + `knex` | Local file in `app.getPath('userData')` |
| Auth | `bcrypt` password hash, in-memory session in main process | |
| Printing | HTML → print / `pdf-to-printer` (Sumatra bundled, `asarUnpack`) | |
| Licensing | Device-ID bound `license.dat` (`electron/services/LicenseManager.ts`) | optional |
| Protection | `vite-plugin-obfuscator` for production main/preload | optional |

Native modules (`sqlite3`, `bcrypt`, `pdf-to-printer`) **must be `external` in Rollup** (`vite.config.ts → rollupOptions.external`) and be present in `node_modules` of the packaged app.

---

## 2. Project structure

```
project/
├─ electron/                     # MAIN PROCESS shell (thin)
│  ├─ main.ts                    # app lifecycle: license → DB init → backup timer → window → updater
│  ├─ preload.ts                 # contextBridge: window.api.* (invokeApi wrapper) + updater bridge
│  ├─ apis/Apis.ts               # ALL ipcMain.handle(...) registrations + auth guard + audit hook
│  └─ services/
│     ├─ updater.ts              # electron-updater (manual download, IPC status events)
│     ├─ sessionService.ts       # in-memory current user
│     └─ LicenseManager.ts
├─ src/
│  ├─ controllers/               # BUSINESS LOGIC (plain CJS classes, one per aggregate)
│  │  ├─ utils/                  # currencyUtils, invoiceUtils (validators, dbRun/dbGet/dbAll, logActivity), statementLedger
│  │  ├─ paymentController.js, paymentReversalService.js, cashboxController.js, transactionController.js, ...
│  ├─ main/database/
│  │  ├─ knex.ts                 # knex instance, MigrationSource + SeedSource (statically imported!)
│  │  ├─ dbmanager.ts            # initDatabase(): migrate.latest() → seeds
│  │  ├─ migrations/*.ts         # timestamped, forward-only
│  │  └─ seeds/*.ts
│  ├─ database/databaseManager.js# raw sqlite3 handle used by legacy-style controllers
│  └─ renderer/                  # REACT APP
│     ├─ main.tsx, App.tsx, routes/{AppRouter,ProtectedRoute,path}.tsx
│     ├─ auth/AuthContext.tsx, settings/AppearanceContext.tsx, layouts/MainLayout.tsx
│     ├─ pages/<feature>/{XPage,XFormPage,XDetailsPage}.tsx + <feature>Service.ts   # service = thin wrapper over window.api
│     ├─ components/{ui,common,<feature>}/       # ui = primitives, common = DataTable, Sidebar, …
│     ├─ lib/                    # errorNormalizer, errorMessages.<lang>.ts, pagination, statusTranslations
│     └─ utils/                  # numberFormat, etc.
├─ scripts/release.cjs           # one-click release
├─ electron-builder.json5
├─ knexfile.ts                   # CLI only
├─ vite.config.ts  (+ vite.web.config.ts for browser-only UI dev)
└─ docs/                         # this file + per-feature implementation notes
```

**Layering rule (strict):**

```
React page → <feature>Service.ts → window.api.* (preload) → ipcMain.handle (Apis.ts) → controller → DB
```
- A page never calls `window.api` directly; it uses its `*Service.ts` (types + one place to change).
- `Apis.ts` contains **zero business logic**: parse args → call controller → wrap in `success()/failure()`.
- Controllers contain **all** validation, transactions and invariants.

**Adding a feature (checklist):**
1. Migration → 2. controller methods → 3. `ipcMain.handle('api:<domain>:<action>')` → 4. preload exposure + TS types → 5. `<feature>Service.ts` → 6. page/components → 7. route in `AppRouter` + `path.ts` + sidebar → 8. error codes → `errorMessages.<lang>.ts` → 9. audit mapping (`auditInfoForChannel`).

---

## 3. Backend

### 3.1 Process boot sequence (`electron/main.ts`)
1. Set `APP_ROOT`, `RENDERER_DIST`, `VITE_DEV_SERVER_URL`.
2. Import `./apis/Apis` (registers all handlers).
3. License check loop (blocking dialog) – *optional module*.
4. `initDatabase()` → open knex → `migrate.latest()` → seed if empty. **If it fails, quit** (never run on a half-migrated DB).
5. Start hourly `runAutoBackupCycle()` + one at startup.
6. `createWindow()` → `initUpdater(win)`.

### 3.2 Database access (two styles co-exist – pick ONE for a new app)
- **Knex path** (`src/main/database/knex.ts`): `knex.transaction(async trx => …)`; clean, auto-rollback. Used by `transactionController`.
- **Raw sqlite3 path** (`databaseManager.js` + `dbRun/dbGet/dbAll` promisified helpers): manual `BEGIN / COMMIT / ROLLBACK`. Used by payments, sales, cashboxes.
- Both share the same file: `userData/<app>.db`, `PRAGMA foreign_keys = ON` set in `pool.afterCreate`.

> **Improve:** for a new app use **Knex only**, with one shared `trx`-passing convention. Raw-sqlite with a *single shared connection* and manual `BEGIN` is unsafe if two IPC calls interleave (a second `BEGIN` on the same connection fails or, worse, joins the first transaction). If you must keep one connection, serialize writes through a mutex/queue. Also enable `PRAGMA journal_mode = WAL` and `busy_timeout`.

### 3.3 Migrations (Knex)
**Pattern**
- Files in `src/main/database/migrations/YYYYMMDDHHmmss_description.ts`, each exporting `up(knex)` / `down(knex)`.
- Because Vite bundles the main process, migrations **cannot be discovered from disk**. `knex.ts` defines a custom `MigrationSource` with `getMigrations()` (list of names), `getMigrationName()`, and `getMigration(name)` returning the statically imported module. **Every new migration must be imported and registered in 3 places** (import line, name list, `if (migration === …)` branch).
- Initial schema is one big migration; later ones are *hardening* migrations.
- SQLite can't alter constraints → **table-rebuild recipe** (see `20260804140000_financial_transactions_hardening.ts`):
  1. count rows → 2. create `x_new` → 3. `INSERT … SELECT` → 4. verify counts equal (throw if not) → 5. drop old → 6. rename → 7. recreate indexes.

**Rules**
- Forward-only in production; never edit a released migration. Fix with a new one.
- Data-preserving, with a row-count assertion on every rebuild.
- Wrap with `PRAGMA foreign_keys=OFF/ON` carefully around rebuilds of referenced tables.
- Backfill new columns inside the migration (e.g. `amount_base = amount * exchange_rate`).
- Keep naming consistent (`snake_case` columns; this codebase mixes `isActive` camelCase – avoid).

**Improve (StockLite debt):**
- Registration list is manual and error-prone → generate it with `import.meta.glob('./migrations/*.ts', { eager: true })` (Vite) and sort by key.
- There's a stale duplicate tree `src/database/migrations/` (+ `first_migration.sql`) and `.js` controllers that `ALTER TABLE` at runtime (`ensurePaymentEditAuditColumns`, `ensureStockWeightColumn`). **Delete duplicates; keep one migrations folder; no runtime DDL.**
- Test migrations: boot an empty DB and a snapshot of the previous release DB in CI.

### 3.4 Seeds
`seeds/01_cashboxes.ts` (default cashboxes per currency + commission box), `02_users.ts` (default admin). Seeds run **only when `users` is empty**. Make seeds idempotent.

### 3.5 Controllers (business logic)
**Pattern:** one class per aggregate, exported as singleton (`module.exports = new XController()`), methods named by *intent*.
```js
class PaymentController {
  async recordSalePayment(input) {
    // 1. validate input  (validatePositiveAmount, validateDate)  → throw {code,message}
    // 2. open transaction (BEGIN IMMEDIATE for writes that read-then-write)
    // 3. load + guard entities (invoice not draft/cancelled, cashbox active)
    // 4. currency conversion
    // 5. INSERT business row
    // 6. cashbox balance + cashbox_transactions row
    // 7. party balance update
    // 8. invoice paid/remaining/status
    // 9. activity log
    // 10. COMMIT; return enriched snapshot (payment, invoice, party, cashbox)
    // catch → ROLLBACK → rethrow {code,message,details}
  }
}
```
**Rules**
- Throw plain objects `{ code, message, details }` (or `Error` with `.code`). `code` is the contract.
- Validation helpers live in `utils/` (`validatePositiveAmount`, `normalizeAmount`, `validateDate`, `normalizeCurrency`…).
- Return the *fresh* state after commit so the UI doesn't need a second call.
- Use `BEGIN IMMEDIATE` for any flow that reads a balance then writes (prevents lost updates).
- Pure helpers don't own connections; controllers own the transaction lifecycle.
- Keep a `*Service.js` for logic shared by multiple controllers (e.g. `paymentReversalService.js` used by sale & purchase reversal).

### 3.6 IPC API layer (`electron/apis/Apis.ts`)
**Naming:** `api:<domain>:<action>` (e.g. `api:cashbox:transfer`, `api:payment:reverseSale`).

**Envelope**
```ts
success(data)            // { success:true, data }
failure(code,msg,details)// { success:false, error:{ code, message, details } }
```
`normalizeBackendError()` maps raw SQLite errors to stable codes:
`FOREIGN KEY → HAS_DEPENDENCIES`, `UNIQUE → DUPLICATE_ENTRY`, `NOT NULL/CHECK → VALIDATION_ERROR`, `BUSY → DATABASE_BUSY`, `READONLY → DATABASE_READONLY`.

**Global auth + audit guard** (the key trick): re-bind `ipcMain.handle` once, *after* registering public handlers (login/logout/license) and *before* all others:
```ts
const register = ipcMain.handle.bind(ipcMain);
ipcMain.handle = ((channel, listener) =>
  register(channel, async (...args) => {
    const user = getCurrentUser();
    if (!user) return failure('UNAUTHENTICATED', 'Authentication is required');
    const audit = auditInfoForChannel(channel, args.slice(1), null);          // pre: snapshot old row
    const old   = audit?.record_id ? await activityLog.getEntitySnapshot(audit.table_name, audit.record_id) : null;
    const res   = await listener(...args);
    if (res?.success) await activityLog.recordActivity({ user_id: user.id, ...auditInfoForChannel(channel,args.slice(1),res.data), old_data: old, new_data: res.data });
    return res;
  })) as typeof ipcMain.handle;
```
→ New endpoints are protected & audited **by default**. Anything public must be registered *before* this line.

### 3.7 Preload (`electron/preload.ts`)
- `invokeApi(channel, ...args)` unwraps the envelope; on failure throws an `Error` with `.code/.details/.field` so the renderer can `catch (e) { toast(translate(e.code)) }`.
- Expose a **typed, explicit** `window.api` (or `window.stocklite`) object – never expose raw `ipcRenderer`.
- Push events (updater status, notifications) via `ipcRenderer.on` wrappers that return an unsubscribe function.

### 3.8 Authentication & authorization
- `users(id, username, password_hash, full_name, role, isActive, last_login)`; `bcrypt.compare`.
- Session is a module-level variable in main (`sessionService.ts`) – cleared on logout/app quit. Renderer holds only the public user (`AuthContext`), `ProtectedRoute` guards pages, `LockScreen` for idle lock.
- **Sensitive-action re-auth:** `verifyPassword(userId, pwd)` before editing posted invoices/payments (`InvoiceEditPasswordDialog`).
- Single-user mode migration exists (`single_user_auth`); roles field is there for future RBAC.

**Improve:** add a `permissions` map per role and check inside `registerProtectedHandler` (`channel → required permission`). Rate-limit login attempts. Never log passwords or hashes in audit snapshots.

### 3.9 Settings, notifications, backup
- `settings(key,value,description)` key/value table; helper `getSetting/setSetting`. Use it for company info, print options, backup config, feature flags.
- `notifications` table with lifecycle (created → read → dismissed) + `NotificationBell` + sound.
- **Backup:** manual export/restore + hourly auto-backup (config in `settings`: enabled, interval, directory, last run). Restore must close the DB, copy file, reopen & run migrations. Use SQLite `VACUUM INTO` or the online backup API for consistent copies.

---

## 4. ★ The accounting core (reuse this in every app)

### 4.1 Concept map

```
                    ┌───────────────┐
 Party (customer/   │  parties      │  balance (cached) + initial_balance
 supplier/worker/…) └──────┬────────┘
                           │ party_id
 Business document         ▼
 (invoice, order,    ┌───────────┐  invoice_id?   ┌──────────────┐
  service, …)  ─────►│ payments  │───────────────►│ cashbox_trans│  (append-only ledger)
                     └─────┬─────┘ cashbox_trans_id└──────▲───────┘
                           │ cashbox_id                    │
 Income/Expense      ┌─────▼─────┐                         │
 (non-party)  ──────►│ cashboxes │◄────────────────────────┘
 transactions        └───────────┘  balance (cached), currency, parent_id
   └ transaction_categories (type: income|expense)
```

| Entity | Purpose | Key columns |
|---|---|---|
| `cashboxes` | A money container (cash drawer, bank, wallet, commission box). **One currency per cashbox.** Tree via `parent_id` (cycle-checked). | `name, currency, balance, initial_balance, parent_id, isActive` |
| `cashbox_transactions` | **Ledger of every balance change.** Immutable. | `cashbox_id, reference_type, reference_id, amount (>0), direction in/out, balance_before, balance_after, transfer_group_id, reversed_transaction_id, reversal_reason, transaction_date` |
| `payments` | Money settled with a party (optionally against a document). | `party_type, party_id, payment_type, invoice_id?, cashbox_id?, amount, currency, exchange_rate, amount_base, payment_date, payment_method, status(active/reversed), cashbox_transaction_id, balance_before/after, is_edited, edit_count, last_edited_by` |
| `transactions` | Income/expense **not tied to a party** (rent, electricity, salary…). | `category_id, cashbox_id?, amount, direction, status, cashbox_transaction_id, cancelled_at, cancellation_reason, reversed_transaction_id` |
| `transaction_categories` | Chart-of-accounts-lite | `name, type(income/expense), isActive` |
| Party tables (`customers`, `suppliers`, `workers`) | Counter-parties | `balance, initial_balance, isActive` |
| Documents (`sale_invoices`, `purchase_invoices`) | Create receivable/payable | `total, paid_amount, remaining_amount, status, currency, exchange_rate` |
| `activity_logs` | Audit | `user_id, action, table_name, record_id, old_data, new_data` |

### 4.2 Generalizing "Party"
StockLite has separate `customers`/`suppliers` tables and `party_type` enum (`customer|supplier`), with `_updatePartyBalance` switching on the table name. For a new app choose either:
- **(Recommended) one `parties` table** with `kind` (`customer|supplier|employee|tenant|patient|…`) or a `party_roles` join table (a person can be both customer and supplier), **or**
- keep one table per kind but route through a single `PARTY_TABLES` map – never string-concatenate table names from user input (the existing `${table}` interpolation is only safe because `partyType` is whitelisted; keep that whitelist).

### 4.3 Sign conventions (write them down, test them)
- **Party balance** (StockLite): customer balance **positive = customer owes us**; supplier balance **positive = we owe supplier**. Payment *reduces* it. Invoice *increases* it. General receipt from supplier / refund to customer flips sign (`getSignedPartyEffect`).
- **Cashbox**: receipt → `direction='in'`, `+amount`; payment → `'out'`, `-amount`. `balance_after = balance_before + delta`.
- **Discount** (write-off): `payment_type='discount'`, `cashbox_id = NULL`, reduces party balance only.
- Statement views flip the sign for presentation (`statementLedger.js`: customer ×-1).

### 4.4 Payment type matrix

| payment_type | Cashbox | Party balance | Needs document |
|---|---|---|---|
| `sale` (customer pays invoice) | +in | −amount_base | yes |
| `purchase` (we pay supplier invoice) | −out (check sufficient balance) | −amount_base | yes |
| `general_receipt` | +in | customer −, supplier + | no |
| `general_payment` | −out | supplier −, customer + | no |
| `discount` | none | −amount_base | no |
| `*_reversal` | opposite of original | opposite | links original |

### 4.5 Multi-currency model
- `BASE_CURRENCY` (SYP) + `SUPPORTED_CURRENCIES` in `currencyUtils.js`. **Exchange rate convention: `1 FOREIGN = X BASE`** (base rate = 1).
- Every money row stores `(amount, currency, exchange_rate, amount_base)`.
- **Party balances are kept in base currency** (`amount_base`); invoices keep their own currency; cashboxes keep their own.
- Paying an invoice in a different currency than the cashbox requires an explicit `exchange_rate` (`MISSING_EXCHANGE_RATE`). Conversion chain: `invoice amount → base → cashbox amount`.
- `assertCashboxCurrency` blocks silent mismatches where mixing isn't allowed.
- Adding a currency = add to `SUPPORTED_CURRENCIES`, seed a cashbox, extend UI currency selector/formatters (`numberFormat.ts`, `CurrencyInput.tsx`). Move the list to a `currencies` table for scalability (code, symbol, decimals, is_base).

### 4.6 Cashbox operations (`cashboxController.js`)
`createCashbox · updateCashbox · deleteCashbox (only if no movements) · createCashboxMovement (manual in/out) · transferBetweenCashboxes (two ledger rows sharing transfer_group_id; currency-checked) · reverseCashboxMovement · reverseCashboxTransfer · getCashboxMovements (filters) · getCashboxesSummary`.
- Parent/child cashboxes: `_wouldCreateCycle` prevents loops; summaries can roll up children.
- Expenses cannot drive a cashbox negative (`INSUFFICIENT_BALANCE`) – make that configurable per cashbox for new apps.

### 4.7 Reversal, edit, archive (the "never delete" doctrine)
- **Reverse** (`paymentReversalService.reversePaymentInTransaction`): requires a *reason*, loads payment (`status==='active'`), writes an opposite cashbox movement and party delta, marks original `status='reversed'`, creates a `*_reversal` payment row linked to it, **recomputes invoice paid/remaining/status from the sum of active payments** (idempotent – don't increment/decrement blindly), logs activity.
- **Edit** (`updatePayment`): allowed only for `active` payments; computes `cashboxDelta` and `partyDelta` between old and new signed effects, applies only the deltas, bumps `is_edited/edit_count/last_edited_*`, writes a labelled adjustment movement (`payment_adjustment`). Blocked when linked to completed settlements.
- **Cancel financial transaction** (`cancelFinancialTransaction`): creates reversing cashbox movement, sets `status='cancelled'` + reason.
- UI: dedicated dialogs (`PaymentReversalDialog`, `PaymentEditDialog`, `PaymentArchiveDialog`) – no delete button.

### 4.8 Documents → accounting hooks
Sale/purchase invoice lifecycle: `draft → unpaid/partial/paid → cancelled`. Posting an invoice increases party balance (and stock); payments settle it. `calculatePaymentState(total, paid)` → `{remainingAmount,status}`. Invoice edits after posting go through an audit table (`invoice_edit_audit`) + password re-auth.
**Generic rule:** any new business document (rent contract, work order…) must define: (a) when it posts to the party balance, (b) what cancelling it reverses, (c) how payments attach (`invoice_id` generic → consider `document_type + document_id`).

### 4.9 Reconciliation & reports
- Party statement = initial balance + chronological ledger of documents and payments with running balance (`statementLedger.js`); includes a **`difference` self-check** (`current − initial − Σmoves`) that should be 0 – surface it as a health indicator.
- Cashbox statement = `cashbox_transactions` ordered, with `balance_before/after` (verify continuity: each `balance_before` equals previous `balance_after`).
- Reports (`reportController`, `reportsCatalog.ts`): catalog-driven (id, filters, columns with `format: number|currency|date`) → generic table + PDF/Excel export + print. Add reports by adding a catalog entry + query.
- Provide an **integrity check command**: recompute every cashbox/party balance from the ledger and compare to cached columns.

### 4.10 Money precision
StockLite stores `decimal(15,2)` and does `Math.round(x*100)/100` in JS.
**Improve:** store **integer minor units** (cents) or use a decimal library (`decimal.js`/`big.js`) for all arithmetic; carry currency-specific decimals (USD 2, SYP 0/2, KWD 3). Compare with epsilon-free integer math instead of `+0.001` tolerances.

---

## 5. Frontend conventions (renderer)

- **Routing:** `routes/path.ts` (constants) + `AppRouter.tsx` (lazy pages optional) + `ProtectedRoute`. Use `HashRouter`/relative `base:"./"` so `file://` works in production.
- **Services:** `pages/<x>/<x>Service.ts` = typed facade over `window.api`. Keep types next to them (`consignmentTypes.ts`).
- **Shared UI kit:** `components/ui` (Button, Card, Dialog, ConfirmDialog, Badge, CurrencyInput…) and `components/common` (`DataTable*`, `Sidebar`, `TableFooter`, `UpdaterButton`).
- **Lists:** `Page` + `Toolbar` + `Table` + `Row` + `Actions` + `StatusBadge` + `SummaryCards` per feature; shared `pagination.ts`.
- **Errors:** `errorNormalizer.ts` → `errorMessages.ar.ts` (code → localized string) → `sonner` toast. *Every backend error code must have a message.*
- **Printing:** model → component pattern (`standardInvoicePrintModel.ts` builds a view-model; `PrintableInvoice.tsx` renders it; separate print routes). Unit-test the models, not the JSX.
- **Drafts & tabs:** `invoiceDrafts.ts`, `InvoiceTabsContext` let users keep several unsaved documents (persist in localStorage).
- **i18n/RTL:** `dir="rtl"`, Latin digits normalization (`normalizeLatinDigits`), amount-in-words helper. For multilingual apps introduce a real i18n lib and move strings out of controllers (controllers currently throw Arabic messages – prefer returning **codes only**, let UI translate).
- **Onboarding/help:** `FirstRunTour`, `ContextHelpDrawer`.
- **Browser dev mode:** `vite.web.config.ts` + `dev:web` runs UI without Electron (needs a mock `window.api`).

---

## 6. Build, packaging, GitHub releases

### 6.1 `electron-builder.json5`
```json5
{
  appId: "com.yourco.app", productName: "App", asar: true,
  asarUnpack: ["node_modules/pdf-to-printer/dist/SumatraPDF-*.exe"],   // binaries that must be real files
  directories: { output: "release/${version}" },
  publish: { provider: "github", owner: "<user>", repo: "<repo>", private: false },
  files: ["dist", "dist-electron", "src/controllers/**/*", "src/database/**/*"],  // CJS controllers are NOT bundled by Vite → must be listed
  win: { target: [{ target: "nsis", arch: ["x64"] }], artifactName: "${productName}-Windows-${version}-Setup.${ext}" },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
  mac:  { target: ["dmg"] }, linux: { target: ["AppImage"] }
}
```
- `deleteAppDataOnUninstall: false` → **user DB survives uninstall/upgrade**. Keep it.
- DB location `userData/<name>.db` is outside the install dir, so updates never overwrite data.
- `package.json`: `"main": "dist-electron/main/main.js"`, `"type": "module"`, native deps under `dependencies`.

### 6.2 One-command release (`scripts/release.cjs`)
```
npm run release            # patch
npm run release -- minor | major | 1.2.5
```
Steps: verify `GH_TOKEN` (repo scope) → `npm version X --no-git-tag-version` → `git commit "release: vX"` + `git tag vX` → `tsc` → `vite build` → `electron-builder --publish always` (creates GitHub Release + uploads installer + `latest.yml`) → `git push && git push --tags`.
**Add:** abort if working tree is dirty or not on `main`; run lint/tests first; push *before* publishing or roll back tag on failure.

### 6.3 Auto-update client (`electron/services/updater.ts`)
- `autoUpdater.autoDownload=false`, `autoInstallOnAppQuit=false` → user is always asked.
- Silent check at startup (suppress all dialogs/errors), verbose check on button click.
- Status pushed to renderer over `updater:status` (`idle|checking|available|not-available|downloading{percent}|ready|error`) → `useUpdater` hook → `UpdaterButton`.
- "No release yet / offline" errors are pattern-matched and swallowed (`NO_RELEASE_PATTERNS`).
- Requirements: public repo (or token-embedded private), asset names stable, `latest.yml` uploaded (automatic).
- Windows builds are **unsigned** (`sign: null`) → SmartScreen warning. For production buy a code-signing cert and set `CSC_LINK/CSC_KEY_PASSWORD`.

### 6.4 Recommended CI (missing in StockLite)
`.github/workflows/release.yml`: on tag `v*` → `windows-latest` → `npm ci` → `npm run lint` → `tsc` → tests → `npx electron-builder --publish always` with `GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`. Then releases don't depend on one dev's laptop.

### 6.5 Licensing & protection (optional)
Device-ID hash → vendor signs `license.dat` (scripts `generate-license.ts`) → app validates signature at boot (blocking dialog with *Import license*). Obfuscation only in `NODE_ENV=production`. **Never commit private keys or real `license.dat`/`generate-license.js` secrets** (StockLite has them tracked – move to a private repo).

---

## 7. Scalability

Be honest about the ceiling: this is a **single-machine SQLite app**. Scale in the dimensions that matter:

### 7.1 Data volume
- Index every FK and every filter/sort column (`transaction_date`, `status`, `party_id`, `(reference_type, reference_id)`).
- **Server-side pagination everywhere** (`{page, pageSize, filters, sort}` → `{rows, total}`); never `SELECT *` into the renderer for lists. Virtualize big tables.
- Keep cached balances (`cashboxes.balance`, `parties.balance`) so reads are O(1); keep the ledger as the audit truth and re-derive when needed.
- Archive instead of delete; add `VACUUM`/`ANALYZE` maintenance and WAL mode.
- Heavy reports: SQL aggregation, not JS loops; consider summary tables refreshed in the transaction.

### 7.2 Code growth
- One controller per aggregate; shared logic in services/utils; **a controller must not call another controller's IPC** – call services directly in the same transaction.
- Split `Apis.ts` (3,700 lines today) into `apis/<domain>.ts` files each exporting `register(ipcMain)`; drive audit mapping from a table (`channel → {table, idField, action}`), not a giant switch.
- Typed contracts: share request/response types between main & renderer (`shared/types.ts`) or generate the preload API from a single channel map.
- Convert controllers to TypeScript (they are `.js` + `@ts-nocheck` in places) and enable `strict`.
- Feature flags / module toggles in `settings` so the same codebase serves different customers (e.g. consignment on/off).

### 7.3 Schema evolution & compatibility
- Version the DB with migrations only; app refuses to start if DB is *newer* than the app (downgrade protection: compare `knex_migrations` latest with bundled list).
- **Auto-backup the DB file before running pending migrations** (copy `app.db` → `backups/pre-migrate-<version>.db`). StockLite does not; add it.
- Make migrations idempotent and defensive (`hasTable/hasColumn`).

### 7.4 Concurrency & integrity
- Single writer: serialize financial transactions (mutex or knex single pool connection) and use `BEGIN IMMEDIATE`.
- DB constraints as the last line of defence: `CHECK(amount > 0)`, `CHECK(direction IN ('in','out'))`, FK `RESTRICT`, unique invoice numbers, partial uniques for "one reversal per payment".
- Idempotency: disable submit button + request-id guard against double-click double-posting.

### 7.5 Going multi-device (future)
If you later need sync: add `uuid` PKs, `updated_at`, `deleted_at` (soft-delete), `device_id`, and an outbox table now; the ledger-style design makes conflict resolution tractable. Keep `amount_base`/`exchange_rate` immutable per row.

### 7.6 Quality gates
Unit tests for: currency conversion, sign matrix (§4.4), reversal idempotency, invoice state recalculation, migration up on empty + on prior-release DB, ledger continuity checker. StockLite has **no automated tests** – this is its biggest risk. Add Vitest for pure helpers and a node-based harness with in-memory SQLite for controllers.

---

## 8. Known pitfalls in StockLite (don't replicate)

| # | Issue | Fix in new app |
|---|---|---|
| 1 | Two DB layers (knex + raw sqlite3) and two migration folders | One layer, one folder |
| 2 | Runtime `ALTER TABLE` in controllers | Migrations only |
| 3 | Manual migration registry | `import.meta.glob` |
| 4 | Arabic/user-facing strings thrown from controllers | Throw codes; translate in UI |
| 5 | `global.__knex`, `global.__stockliteCurrentUserId` globals | Pass context/`trx` explicitly (AsyncLocalStorage) |
| 6 | Float money with epsilon compares | Integer minor units / decimal lib |
| 7 | `apis/Apis.ts` monolith + `@ts-nocheck` | Split by domain, typed |
| 8 | Single shared sqlite connection with manual BEGIN | Knex transactions / write queue |
| 9 | Secrets (`license.dat`, generators) in repo | Private tooling, `.gitignore` |
| 10 | No CI, no tests, no code signing | Add all three |
| 11 | Hard-coded DB name `farmer-market.db` from an older product | Name from `package.json`/constant |
| 12 | Mixed column naming (`isActive` vs `snake_case`) | One convention |
| 13 | Debug/stray files in repo root (`LicenseManager.js`, `generate-license.js`, `*.md` notes) | Keep root clean; notes under `docs/` |

---

## 9. New-app kickoff plan (ordered)

1. **Scaffold:** Vite + Electron + React + TS + Tailwind; copy `vite.config.ts`, `electron-builder.json5`, `scripts/release.cjs`, `.gitignore`; set `appId`, repo owner/name, DB filename.
2. **Core backend:** `knex.ts` + migration glob loader, `dbmanager.initDatabase`, `sessionService`, envelope helpers, `Apis.ts` guard, `preload.ts`, `activity_logs`, `settings`, `users`.
3. **Auth UI:** login, `AuthContext`, `ProtectedRoute`, change password, lock screen.
4. **Accounting core:** migrations for `cashboxes`, `cashbox_transactions`, `parties`, `payments`, `transaction_categories`, `transactions`; controllers: cashbox (+transfer, reverse), party, payment (receipt/payment/discount/reverse/edit), transaction (income/expense/cancel); `currencyUtils`; seeds (default cashbox per currency, default categories); statements + integrity checker; tests for §4.4.
5. **Domain module(s):** your documents (orders/invoices/contracts) hooking into party balance + payments (§4.8).
6. **Reports/printing/backup/notifications.**
7. **Updater + release script + CI workflow;** cut `v0.1.0` and verify an update from `v0.1.0 → v0.1.1` on a clean VM.
8. **Hardening:** permissions, DB constraints, pre-migration backup, code signing.

---

## 10. Quick reference – file → responsibility

| File | Role |
|---|---|
| `electron/main.ts` | Boot order, window, backup timer |
| `electron/apis/Apis.ts` | All IPC handlers, auth/audit wrapper, error normalization |
| `electron/preload.ts` | `window.api` bridge, envelope unwrapping |
| `electron/services/updater.ts` | GitHub auto-update flow |
| `src/main/database/knex.ts` | Knex config + static migration/seed registry |
| `src/main/database/dbmanager.ts` | `initDatabase` (migrate → seed) |
| `src/controllers/utils/currencyUtils.js` | Base currency, rate normalization, `toBaseAmount` |
| `src/controllers/utils/invoiceUtils.js` | Validators, `dbRun/dbGet/dbAll`, `logActivity`, `calculatePaymentState` |
| `src/controllers/paymentController.js` | Payments (sale/purchase/general/discount/edit/reverse) |
| `src/controllers/paymentReversalService.js` | Shared reversal + invoice recompute |
| `src/controllers/cashboxController.js` | Cashboxes, movements, transfers |
| `src/controllers/transactionController.js` | Income/expense (Knex `transaction`) |
| `src/controllers/utils/statementLedger.js` | Party statements with reconciliation |
| `src/controllers/backupController.js` | Manual + auto backup/restore |
| `scripts/release.cjs` | Version bump → build → publish → push |
| `electron-builder.json5` | Packaging + GitHub publish target |
| `src/renderer/lib/errorNormalizer.ts`, `errorMessages.ar.ts` | Error code → UI text |
| `src/renderer/pages/reports/reportsCatalog.ts` | Declarative reports |
| `docs/*.md` (root notes) | Feature-specific implementation notes (payment reversal, extra costs…) |
