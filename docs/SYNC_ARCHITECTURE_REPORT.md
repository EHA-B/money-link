# Money Link — Offline SQLite vs. Online PostgreSQL Sync Report

## 1. Dual-Edition Product Model (Pricing & Cost Drivers)

| Aspect | Offline Edition (Local SQLite) | Online / Sync Edition (SQLite + Server PostgreSQL) |
|---|---|---|
| **Database** | Local SQLite file on customer's PC (WAL + `FULL` sync + FK ON) | Local SQLite cache + central server-side PostgreSQL |
| **Access** | Single workstation, 100% offline capable | Multi-branch desktop sync + access anywhere (web/mobile API) |
| **Infrastructure Cost** | \$0/month server cost (one-time/annual desktop license) | Recurring cloud cost (PostgreSQL + API server + TLS + backups) |
| **Backups** | Local `VACUUM INTO` snapshot + integrity verification | Local backups **plus** automated off-site PostgreSQL PITR backups |
| **Pricing Strategy** | Lower one-time/local tier | Higher subscription tier reflecting cloud, sync, and multi-device access |

## 2. What Is Already Built Into This Initial Backend

To avoid a painful rewrite when launching the Online tier, this backend is **sync-ready from day one**:

1. **Dialect-Portable Knex Layer (`src/main/db/`)**:
   - Single database abstraction powered by Knex only (no mixed raw sqlite3 + Knex layers).
   - Migrations (`20261223000100_initial_schema.ts`, `20261223000200_sync_and_ledger_hardening.ts`) use portable types (`decimal(19,4)`, `decimal(19,8)`, standard `CHECK` constraints, static `MigrationSource`) so the **same schema** runs on both local SQLite and server PostgreSQL.
2. **Global Sync Metadata Columns**:
   - Domain tables include `uuid` (unique cross-DB identity), `tenant_id`, `device_id`, `sync_version`, `synced_at`, and `deleted_at` (on soft-deletable entities).
3. **Append-Only Financial Ledger**:
   - `cashbox_transactions` and `partner_account_transactions` are strictly immutable with explicit `direction` (`IN`/`OUT`) and `reversed_transaction_id` links.
   - Because balances are derived from append-only events rather than overwritten counters, two branches recording transactions rarely collide on merge.
4. **Idempotency & Transactional Outbox**:
   - `idempotency_keys` prevents duplicate financial posting on double-click or network retry.
   - `sync_outbox`, `sync_state`, and `sync_conflicts` tables store outbound mutations **inside the same local SQLite transaction** as the business record — zero network calls ever run inside a DB transaction.
5. **Pluggable Edition & Transport (`src/main/services/sync/`)**:
   - `edition = 'OFFLINE'` (default): uses `NoOpSyncTransport` (returns `SYNC_DISABLED` if sync is triggered; outbox recording stays off).
   - `edition = 'ONLINE_SYNC'`: enables outbox capture and pushes/pulls through `HttpSyncTransport` (`/api/v1/sync/push`, `/api/v1/sync/pull`).

## 3. What Remains to Build for the Online PostgreSQL Tier

When you are ready to launch the paid Online / Sync tier, implement these server-side components:

1. **Sync API Server (Node.js + Fastify/Express + PostgreSQL)**:
   - Reuse the exact Knex migrations in `src/main/db/migrations/` against PostgreSQL.
   - Enforce tenant isolation (`tenant_id` filter + PostgreSQL Row-Level Security policies).
2. **Auth, Device Tokens & Licensing Entitlement**:
   - Issue scoped JWT device tokens per tenant/device.
   - Verify active `ONLINE_SYNC` subscription entitlement before accepting push/pull requests.
3. **Push / Pull Endpoints**:
   - `POST /api/v1/sync/push`: ingest outbox batches idempotently by `idempotency_key` and `entity_uuid`; return per-item `SYNCED` / `CONFLICT` / `FAILED`.
   - `GET /api/v1/sync/pull?cursor=...`: return deltas ordered by a server-assigned monotonic sequence (`sync_seq` column or change log table) so no update is skipped.
4. **Critical Conflict Rule — Concurrent Transfer Delivery**:
   - Two branches could attempt to deliver the same transfer while offline.
   - On the server PostgreSQL database, enforce `SELECT ... FOR UPDATE` on `transfers` combined with the existing `UNIQUE(transfer_id)` constraint on `transfer_deliveries`. The first branch wins (`SYNCED`); the second receives `CONFLICT` and is queued in `sync_conflicts` for supervisor resolution.
5. **Offline → Online Upgrade Snapshot Flow**:
   - One-time initial upload endpoint to seed the customer's existing SQLite rows into their new PostgreSQL tenant, then flip `edition = 'ONLINE_SYNC'` and start delta sync.
6. **Delta Applier & Background Sync Scheduler**:
   - Implement entity-table delta application inside `SyncEngineService.pullUpdates()` and add a background timer (e.g., every 30–60s when online) with exponential backoff.
7. **Web / Mobile Client ("Access Anywhere")**:
   - Lightweight React/mobile dashboard talking directly to the PostgreSQL API using the same DTOs from `src/shared/`.

## 4. Open Business Rule to Confirm Before Production
- **Delivery Commission Policy (`src/main/services/delivery.service.ts`)**: Confirm whether `fee_paid_by = 'RECEIVER'` always deducts `delivery_fee` from `amount_delivered` (`destination_amount - delivery_fee`) or whether the receiver pays it separately (leaving `amount_delivered = destination_amount`). Currently both exact values are accepted and any other mismatch is rejected.
