import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  clearWelcomeRecord,
  computeAuthUiState,
  markWelcomeDismissed,
  readWelcomeRecord,
  recordFreshLoginWelcome,
  WELCOME_DURATION_MS,
  type StorageLike,
} from './authTransitionState';
import {
  extractKnownPackageAmount,
  resolvePackageInfo,
  resolvePackageTitle,
} from './resolvePackageTitle';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    key: (idx) => Array.from(map.keys())[idx] ?? null,
    get length() {
      return map.size;
    },
  };
}

test('extractKnownPackageAmount respects strict boundaries and checks 10000 before 1000', () => {
  assert.equal(extractKnownPackageAmount('باقة 10000 ريال'), 10000);
  assert.equal(extractKnownPackageAmount('plan_10000_vip'), 10000);
  assert.equal(extractKnownPackageAmount('2500'), 2500);
  assert.equal(extractKnownPackageAmount('profile-1000'), 1000);
  assert.equal(extractKnownPackageAmount('٥٠٠'), 500);
  assert.equal(extractKnownPackageAmount('200'), 200);
  assert.equal(extractKnownPackageAmount('1200'), null);
  assert.equal(extractKnownPackageAmount('2000'), null);
  assert.equal(extractKnownPackageAmount('100000'), null);
  assert.equal(extractKnownPackageAmount('VIP Unlimited'), null);
  assert.equal(extractKnownPackageAmount(''), null);
  assert.equal(extractKnownPackageAmount(null), null);
});

test('resolvePackageTitle follows strict 3-tier priority: live status -> saved history -> مرحبا بكم', () => {
  // Tier 1: live status beats saved history
  assert.equal(
    resolvePackageTitle({
      voucherCode: '34339218',
      statusInfo: { profile: 'pkg-10000' },
      usedVouchers: [
        {
          id: '1',
          voucherCode: '34339218',
          maskedCode: '3433**',
          packageName: 'باقة 500',
          speedProfile: '4M/4M',
          status: 'ACTIVE',
          firstLoginAtMillis: 0,
          lastUsedAtMillis: 0,
          totalBytesUsed: 0,
          downloadBytesUsed: 0,
          uploadBytesUsed: 0,
          remainBytes: 0,
          sessionsCount: 1,
        },
      ],
    }),
    'باقة 10000'
  );

  // Tier 1 via config.packages matched on validity
  assert.equal(
    resolvePackageTitle({
      voucherCode: '88881111',
      session: {
        username: '88881111',
        speedValue: '4M/4M',
        validity: '10 أيام',
        remainBytesTotal: 1_000_000,
      },
      configPackages: [
        { title: 'الذهبية', time: '10 أيام', size: '10 GB', speed: '4M', price: '1000 ريال' },
      ],
    }),
    'باقة 1000'
  );

  // Tier 2: saved history when live status has no package info
  assert.equal(
    resolvePackageTitle({
      voucherCode: '55112233',
      statusInfo: { profile: 'default_profile', comment: '' },
      usedVouchers: [
        {
          id: 'uv-1',
          voucherCode: '55112233',
          maskedCode: '5511**',
          packageName: 'باقة 2500',
          speedProfile: '8M/8M',
          status: 'ACTIVE',
          firstLoginAtMillis: 0,
          lastUsedAtMillis: 0,
          totalBytesUsed: 0,
          downloadBytesUsed: 0,
          uploadBytesUsed: 0,
          remainBytes: 0,
          sessionsCount: 1,
        },
      ],
    }),
    'باقة 2500'
  );

  // Tier 2: backup voucher label carrying known package amount
  assert.equal(
    resolvePackageTitle({
      voucherCode: '99110022',
      backupVouchers: [
        { id: 'b1', code: '99110022', label: 'كرت 200 للطوارئ', createdAtMillis: 1 },
      ],
    }),
    'باقة 200'
  );

  // Tier 3: safe fallback (never guesses from voucher digits like 10002345)
  const fallbackWithDigits = resolvePackageInfo({
    voucherCode: '10002345',
    statusInfo: { profile: '', comment: '' },
  });
  assert.equal(fallbackWithDigits.title, 'مرحبا بكم');
  assert.equal(fallbackWithDigits.source, 'fallback');
  assert.equal(fallbackWithDigits.amount, null);
  assert.equal(fallbackWithDigits.displayCode, '10002345');

  // Empty code omits capsule cleanly
  const emptyInfo = resolvePackageInfo({ voucherCode: '   ' });
  assert.equal(emptyInfo.title, 'مرحبا بكم');
  assert.equal(emptyInfo.displayCode, null);
});

test('3-state post-login state machine enforces exact 30s sessionStorage persistence and logout reset', () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  // Logged out -> always State A
  assert.deepEqual(
    computeAuthUiState({ isConnected: false, voucherCode: '34339218', record: null, nowMillis: t0 }),
    { state: 'logged_out', remainingMs: 0 }
  );

  // Already connected with no sessionStorage record -> State C (connected_steady)
  assert.deepEqual(
    computeAuthUiState({ isConnected: true, voucherCode: '34339218', record: null, nowMillis: t0 }),
    { state: 'connected_steady', remainingMs: 0 }
  );

  // Fresh login records welcomedAt in sessionStorage -> State B (30s)
  const rec = recordFreshLoginWelcome(storage, '34339218', t0);
  assert.deepEqual(readWelcomeRecord(storage, '34339218'), rec);
  assert.deepEqual(
    computeAuthUiState({
      isConnected: true,
      voucherCode: '34339218',
      record: readWelcomeRecord(storage, '34339218'),
      nowMillis: t0,
    }),
    { state: 'just_connected_welcome', remainingMs: WELCOME_DURATION_MS }
  );

  // Refresh after 12s preserves exact remaining 18s (never resets to 30s)
  assert.deepEqual(
    computeAuthUiState({
      isConnected: true,
      voucherCode: '34339218',
      record: readWelcomeRecord(storage, '34339218'),
      nowMillis: t0 + 12_000,
    }),
    { state: 'just_connected_welcome', remainingMs: 18_000 }
  );

  // Elapsed 30s -> State C (connected_steady)
  assert.deepEqual(
    computeAuthUiState({
      isConnected: true,
      voucherCode: '34339218',
      record: readWelcomeRecord(storage, '34339218'),
      nowMillis: t0 + 30_000,
    }),
    { state: 'connected_steady', remainingMs: 0 }
  );

  // Dismissed flag prevents re-showing even before 30s
  markWelcomeDismissed(storage, '34339218', t0 + 5_000);
  assert.deepEqual(
    computeAuthUiState({
      isConnected: true,
      voucherCode: '34339218',
      record: readWelcomeRecord(storage, '34339218'),
      nowMillis: t0 + 6_000,
    }),
    { state: 'connected_steady', remainingMs: 0 }
  );

  // Mismatched voucher code falls back safely to connected_steady
  recordFreshLoginWelcome(storage, '11112222', t0);
  assert.deepEqual(
    computeAuthUiState({
      isConnected: true,
      voucherCode: '34339218',
      record: readWelcomeRecord(storage, '11112222'),
      nowMillis: t0 + 1_000,
    }),
    { state: 'connected_steady', remainingMs: 0 }
  );

  // Disconnect clears all welcome records
  clearWelcomeRecord(storage, '11112222');
  assert.equal(readWelcomeRecord(storage, '11112222'), null);
  assert.equal(readWelcomeRecord(storage, '34339218'), null);
});

test('Post-login ceramic components, Android logo drawable, and hard login invariant contracts hold', () => {
  const root = process.cwd();
  const portal = fs.readFileSync(path.join(root, 'src/components/PortalPreview.tsx'), 'utf8');
  const deck = fs.readFileSync(path.join(root, 'src/components/portal/VoucherCommandDeck.tsx'), 'utf8');
  const welcome = fs.readFileSync(path.join(root, 'src/components/portal/ConnectedWelcomeCard.tsx'), 'utf8');
  const statusCard = fs.readFileSync(path.join(root, 'src/components/portal/ConnectionStatusCard.tsx'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/styles/nitroNoirTheme.css'), 'utf8');

  const hook = fs.readFileSync(path.join(root, 'src/hooks/usePostLoginWelcomeFlow.ts'), 'utf8');

  // Hard invariant: login card only renders when !session.loggedIn
  assert.ok(portal.includes("screen === 'login' && !session.loggedIn"));
  assert.ok(portal.includes('ConnectedWelcomeCard'));
  assert.ok(portal.includes('ConnectionStatusCard'));
  assert.ok(portal.includes('usePostLoginWelcomeFlow'));
  assert.ok(hook.includes('resolvePackageInfo'));

  // Staggered sink-in wiring on VoucherCommandDeck
  assert.ok(deck.includes('nn-ceramic-sinking'));
  assert.ok(deck.includes('data-sink-stage="0"'));
  assert.ok(deck.includes('data-sink-stage="4"'));

  // Ceramic logo inside Welcome Card + Android Vector Drawable asset present
  assert.ok(welcome.includes('NitroCeramicLogo'));
  assert.ok(fs.existsSync(path.join(root, 'src/components/NitroCeramicLogo.tsx')));
  assert.ok(fs.existsSync(path.join(root, 'app/src/main/res/drawable/ic_nitro_logo.xml')));

  // ConnectionStatusCard has active pill, disconnect button, and 3 recessed wells
  assert.ok(statusCard.includes('حالة الاتصال'));
  assert.ok(statusCard.includes('نشط'));
  assert.ok(statusCard.includes('قطع الاتصال'));
  assert.ok(statusCard.includes('الوقت المتبقي'));
  assert.ok(statusCard.includes('المتبقي'));
  assert.ok(statusCard.includes('مدة الجلسة'));

  // CSS defines collapse grid and prefers-reduced-motion guard
  assert.ok(css.includes('grid-template-rows: 0fr'));
  assert.ok(css.includes('nn-ceramic-sink-light'));
  assert.ok(css.includes('nn-ceramic-sink-dark'));

  // Zero audio/sound APIs inside new welcome/status components
  assert.ok(!welcome.includes('Audio'));
  assert.ok(!statusCard.includes('Audio'));
});
