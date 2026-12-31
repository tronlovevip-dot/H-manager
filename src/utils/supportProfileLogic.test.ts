import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SUPPORT_ADMIN_NAME,
  formatSupportAdminSenderLabel,
  formatSupportChatSubtitle,
  formatSupportConnectionBadge,
  formatSupportEmptyPrompt,
  formatSupportNotificationActorName,
  normalizeSupportAdminDisplayName,
  parseSupportProfileDoc,
  resolveAccountDisplayName,
  serializeSupportProfileDoc,
  SUPPORT_PROFILE_SETTING_ID,
} from './supportProfileLogic';
import {
  buildCustomerChatNotificationPayload,
  selectCustomerSupportNotificationsToDispatch,
} from './customerSupportNotificationLogic';

test('resolveAccountDisplayName preserves custom admin name instead of forcing MT', () => {
  assert.equal(
    resolveAccountDisplayName({
      docFullName: 'أبو محمد',
      authDisplayName: 'MT',
      email: 'strangerperson621@gmail.com',
      isAdmin: true,
    }),
    'أبو محمد'
  );

  assert.equal(
    resolveAccountDisplayName({
      docFullName: '   ',
      authDisplayName: 'مهندس الشبكة',
      email: 'strangerperson621@gmail.com',
      isAdmin: true,
    }),
    'مهندس الشبكة'
  );

  assert.equal(
    resolveAccountDisplayName({
      docFullName: '',
      authDisplayName: '',
      email: 'strangerperson621@gmail.com',
      isAdmin: true,
    }),
    DEFAULT_SUPPORT_ADMIN_NAME
  );

  assert.equal(
    resolveAccountDisplayName({
      docFullName: '',
      authDisplayName: '',
      email: 'customer@gmail.com',
      isAdmin: false,
    }),
    'customer'
  );
});

test('normalizeSupportAdminDisplayName and support_profile serialization enforce bounds and fallback', () => {
  assert.equal(normalizeSupportAdminDisplayName(''), 'MT');
  assert.equal(normalizeSupportAdminDisplayName('أ'), 'MT');
  assert.equal(normalizeSupportAdminDisplayName('  فريق   نيترو  '), 'فريق نيترو');

  const serialized = serializeSupportProfileDoc('  أبو علي  ');
  assert.deepEqual(serialized, {
    setting_id: SUPPORT_PROFILE_SETTING_ID,
    display_name: 'أبو علي',
  });

  const parsed = parseSupportProfileDoc({
    setting_id: 'support_profile',
    display_name: '  مركز  الدعم  ',
    updated_at_millis: 1730000000000,
  });
  assert.equal(parsed.displayName, 'مركز الدعم');
  assert.equal(parsed.updatedAtMillis, 1730000000000);
});

test('customer support UI labels dynamically reflect renamed admin without double prefixes', () => {
  // Default MT
  assert.equal(formatSupportAdminSenderLabel('MT'), 'الإدارة MT');
  assert.equal(
    formatSupportChatSubtitle({ displayName: 'MT', isCloudSynced: true }),
    'قناة محادثة مباشرة مع الإدارة MT'
  );
  assert.equal(
    formatSupportConnectionBadge({ isOnline: true, isCloudSynced: true, displayName: 'MT' }),
    'متصل · MT'
  );

  // Custom admin name
  assert.equal(formatSupportAdminSenderLabel('أبو علي'), 'الإدارة أبو علي');
  assert.equal(
    formatSupportChatSubtitle({ displayName: 'أبو علي', isCloudSynced: true }),
    'قناة محادثة مباشرة مع الإدارة أبو علي'
  );
  assert.equal(
    formatSupportChatSubtitle({ displayName: 'أبو علي', isCloudSynced: false }),
    'وضع محلي · تُزامن رسائلك تلقائياً مع الإدارة أبو علي'
  );
  assert.equal(
    formatSupportConnectionBadge({ isOnline: true, isCloudSynced: true, displayName: 'أبو علي' }),
    'متصل · أبو علي'
  );
  assert.equal(
    formatSupportConnectionBadge({ isOnline: false, isCloudSynced: true, displayName: 'أبو علي' }),
    'غير متصل'
  );
  assert.ok(formatSupportEmptyPrompt('أبو علي').includes('الإدارة أبو علي'));

  // Prefixed admin name should not duplicate "الإدارة"
  assert.equal(formatSupportAdminSenderLabel('إدارة الشبكة'), 'إدارة الشبكة');
  assert.equal(formatSupportAdminSenderLabel('الدعم الفني'), 'الدعم الفني');
  assert.equal(formatSupportNotificationActorName('أبو علي'), 'الدعم الفني أبو علي');
  assert.equal(formatSupportNotificationActorName('الدعم المباشر'), 'الدعم المباشر');
});

test('customer support notifications carry the updated admin display name', () => {
  const payload = buildCustomerChatNotificationPayload(
    {
      id: 'reply-1',
      senderId: 'admin-uid',
      isAdmin: true,
      text: 'تم تفعيل كرتك بنجاح',
      timestampMillis: 2000,
    },
    'أبو علي'
  );
  assert.equal(payload.kind, 'support');
  assert.equal(payload.actorName, 'الدعم الفني أبو علي');

  const dispatch = selectCustomerSupportNotificationsToDispatch({
    isVerifiedCustomer: true,
    isChatActivelyVisible: false,
    hasHydratedBaseline: true,
    chatMessages: [
      {
        id: 'reply-2',
        senderId: 'admin-uid',
        isAdmin: true,
        text: 'أهلاً بك',
        timestampMillis: 3000,
      },
    ],
    supportInboxNotices: [],
    lastReadMillis: 1000,
    alreadyNotifiedIds: new Set(),
    supportAdminName: 'مهندس الشبكة',
  });
  assert.equal(dispatch.toNotify.length, 1);
  assert.equal(dispatch.toNotify[0]?.actorName, 'الدعم الفني مهندس الشبكة');
});

test('source regression guards ensure admin name is never overwritten back to MT and syncs to support_profile', () => {
  const root = process.cwd();
  const firebaseSvc = fs.readFileSync(
    path.join(root, 'src/services/nitroFirebaseService.ts'),
    'utf8'
  );
  assert.equal(
    firebaseSvc.includes("const targetName = isMt ? 'MT' : nameCheck.normalized;"),
    false,
    'updateUserProfileDetails must not discard custom admin fullName'
  );
  assert.equal(
    firebaseSvc.includes("data?.full_name !== 'MT'"),
    false,
    'verifyUserIsCloudAdmin must not overwrite custom admin full_name back to MT'
  );
  assert.ok(
    firebaseSvc.includes('saveSupportAdminDisplayName'),
    'nitroFirebaseService must sync admin display name to public support_profile'
  );

  const authDomain = fs.readFileSync(
    path.join(root, 'src/state/useAuthDomain.ts'),
    'utf8'
  );
  assert.equal(
    authDomain.includes("fullName: isMtEmail ? 'MT' :"),
    false,
    'useAuthDomain must not force MT over saved full_name'
  );

  const profileView = fs.readFileSync(
    path.join(root, 'src/components/portal/ProfileAuthView.tsx'),
    'utf8'
  );
  assert.ok(
    profileView.includes('resolveAccountDisplayName'),
    'ProfileAuthView must resolve dynamic admin display name'
  );

  const supportChat = fs.readFileSync(
    path.join(root, 'src/components/portal/SupportChatView.tsx'),
    'utf8'
  );
  assert.ok(
    supportChat.includes('supportAdminName') &&
      supportChat.includes('formatSupportAdminSenderLabel'),
    'SupportChatView must render live supportAdminName'
  );

  const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('function isValidSupportProfileDoc(data, settingId)'));
  assert.ok(rules.includes("settingId == 'support_profile'"));
});
