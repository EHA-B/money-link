# Renderer — Temporary Unstyled IPC Test Pages (`src/renderer/`)

This directory currently holds **minimal, unstyled HTML + vanilla JS test pages** to verify live Electron IPC connectivity, inputs, and raw JSON outputs across every backend domain. They are intentionally plain and have zero frontend build dependencies so you can replace them cleanly when building the real **React + Vite + TypeScript + Tailwind** UI.

## How to Run the Test Pages
```powershell
npm.cmd run build:main
npm.cmd start
```

1. Open `Connection & Auth/Users` (`index.html`) — confirms `Preload Bridge (window.api): CONNECTED`.
2. Log in with the seeded dev account (`admin` / `Admin@12345!`, or whatever you set in `MONEY_LINK_INITIAL_ADMIN_PASSWORD`).
3. Click **Run Connection Smoke Test** to verify session, currencies, statuses, sync status, and reconciliation in one shot.
4. Navigate across the top links:
   - `index.html` — Connection smoke test, auth, users & roles
   - `reference.html` — Currencies, exchange rates, financial categories, statuses, customers
   - `finance.html` — Cashboxes & external partners (multi-currency accounts, movements, reversals, statements, fee rules)
   - `transfers.html` — Create/search/inspect transfers, status transitions, charges, deliveries, cancellations
   - `operations.html` — Shipments & invoices
   - `system.html` — Reconciliation, backups, audit logs, notifications, sync engine

## Contract for the Future Designed Frontend
- **Never** import `knex`, `better-sqlite3`, `pg`, `fs`, or any Node/Electron module here.
- **Always** communicate through the typed preload bridge: `window.api.*` (defined in `src/preload/preload.ts`).
- Every call returns the standard envelope from `src/shared/types/envelope.ts`:
  ```ts
  { success: true, data: T }
  | { success: false, error: { code: ErrorCode, message: string, details?: Record<string, unknown> } }
  ```
- Reuse DTOs and error codes from `src/shared/` (`auth.types.ts`, `domain.types.ts`, `sync.types.ts`, `errors.ts`).
- Map `error.code` -> localized Arabic/English UI messages inside the renderer.
- Set `VITE_DEV_SERVER_URL=http://localhost:5173` when launching Electron to load a Vite dev server instead of these HTML files.
