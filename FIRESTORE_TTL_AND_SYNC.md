# NITRO Hybrid Real-Time Sync & Firestore TTL Operations Guide

## 1. Ephemeral Relay Architecture (`sync_relay`)
- `sync_relay/{eventId}` is used exclusively as a temporary transport queue between the **MT Master Device** (IndexedDB on Web / Room on Android) and **Subscriber Devices**.
- Every mutation is saved locally first in the sender's local database + Outbox.
- Once the target device receives the event via `onSnapshot` (excluding `fromCache` snapshots from delivery confirmation), verifies sender & `resetEpoch`, and commits it inside a local transaction, it writes an ACK (`deliveryStatus: "ACK_SAVED"`) and the relay document is deleted immediately upon confirmed local save.
- **No raw secret hotspot passwords, admin credentials, or Firebase Admin SDK / GCP Service Account keys are ever placed in `sync_relay` or client builds.**

## 2. Cloud Firestore TTL Policy Setup (Safety Backup)
While active deletion removes `sync_relay` docs within seconds of receiver acknowledgment, a Firestore Time-To-Live (TTL) policy should be configured on `sync_relay.expiresAt` so abandoned or offline-expired documents are automatically purged by Google Cloud Firestore after expiration (~24 hours by default, configurable in MT settings).

> **Note:** TTL policies are infrastructure-level Cloud settings and are NOT automatically provisioned by client code or `firestore.rules`. Run the command below once against your provisioned Firebase/GCP project (and specified database ID if non-default):

```bash
gcloud firestore fields ttl update expiresAt \
  --collection-group=sync_relay \
  --enable-ttl \
  --project=gen-lang-client-0041538166 \
  --database=ai-studio-nitrohotspotstud-3881ef9c-901e-4d9a-b730-470772d97e70
```

To verify TTL status:
```bash
gcloud firestore fields describe expiresAt \
  --collection-group=sync_relay \
  --project=gen-lang-client-0041538166 \
  --database=ai-studio-nitrohotspotstud-3881ef9c-901e-4d9a-b730-470772d97e70
```

## 3. Deploying Updated Firestore Security Rules
Use the Firebase CLI or AI Studio Rules deployment workflow after verifying with ESLint and rules tests:
```bash
npx eslint firestore.rules
npx --yes tsx --test src/utils/firestoreRules.test.ts
```

## 4. Legacy Data Migration Safety Checklist (`users`, `daily_usage`, `vouchers`, `game_winners`, `chats`)
1. Only authenticated **MT** (`strangerperson621@gmail.com`) can trigger legacy migration inside **NITRO DATABASE CONTROL**.
2. Pre-migration counts are recorded from legacy Firestore collections (`users`, `daily_usage`, `vouchers`, `game_winners`, `chats`, `messages`).
3. Records are imported idempotently into the MT local master database preserving UIDs and thread/winner relationships.
4. Post-migration verification compares local counts vs source counts.
5. **Cleanup of legacy Firestore documents is NEVER run automatically** — MT may optionally execute verified legacy cleanup only after verification succeeds (`matched === true`).
