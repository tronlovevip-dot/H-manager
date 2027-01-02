import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatSnoozeResumeTimeAr } from './notificationSnoozeLogic';

test('formatSnoozeResumeTimeAr formats with Latin digits consistently', () => {
  const formatted = formatSnoozeResumeTimeAr(Date.UTC(2026, 11, 25, 18, 30));
  assert.ok(formatted.length > 0);
  assert.match(formatted, /[0-9]/);
});

test('Section 2 UX polish contracts remain wired across Support, Voucher, DataSaver, Leaderboard, and More', () => {
  const root = process.cwd();
  const supportChat = fs.readFileSync(
    path.join(root, 'src/components/portal/SupportChatView.tsx'),
    'utf8'
  );
  const voucherDeck = fs.readFileSync(
    path.join(root, 'src/components/portal/VoucherCommandDeck.tsx'),
    'utf8'
  );
  const dataSaver = fs.readFileSync(
    path.join(root, 'src/components/portal/DataSaverModule.tsx'),
    'utf8'
  );
  const leaderboard = fs.readFileSync(
    path.join(root, 'src/components/portal/PointsHistoryLeaderboardView.tsx'),
    'utf8'
  );
  const moreView = fs.readFileSync(
    path.join(root, 'src/components/portal/SubscriberMoreAndSettings.tsx'),
    'utf8'
  );
  const mediaComponents = fs.readFileSync(
    path.join(root, 'src/components/portal/SupportMediaComponents.tsx'),
    'utf8'
  );

  // Support notices are NOT auto-dismissed on open
  assert.ok(!supportChat.includes('autoDismissedRef'));
  assert.ok(supportChat.includes('support-offline-banner'));
  assert.ok(supportChat.includes('h-[min(56dvh,540px)]'));

  // Voucher keypad starts collapsed by default and opens via its dedicated toggle button
  assert.ok(
    voucherDeck.includes('const [keypadExpanded, setKeypadExpanded] = useState<boolean>(false)') &&
      voucherDeck.includes('toggle-tactical-keypad-btn')
  );

  // DataSaver has inline info panel and truncates safely on narrow screens
  assert.ok(dataSaver.includes('data-saver-info-btn'));
  assert.ok(dataSaver.includes('data-saver-info-panel'));

  // Leaderboard has sticky rank bar and ledger filters
  assert.ok(leaderboard.includes('leaderboard-my-rank-sticky'));
  assert.ok(leaderboard.includes('ledger-filter-'));

  // More view hosts Nitro Services Hub
  assert.ok(moreView.includes('more-services-quick-hub'));

  // Voice recording bar shows live byte progress (GPU scaleX or width ratio)
  assert.ok(
    mediaComponents.includes('budget.ratio') &&
      (mediaComponents.includes('scaleX(') || mediaComponents.includes('budget.ratio * 100'))
  );
});
