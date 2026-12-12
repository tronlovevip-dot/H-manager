import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canReadSupportThread,
  isVerifiedMtAdmin,
  resolveAuthorizedPortalRoute,
} from './adminAuthLogic.ts';

test('isVerifiedMtAdmin requires verified session + admin claim or trusted /admins doc', () => {
  assert.equal(
    isVerifiedMtAdmin({
      authState: 'unauthenticated',
      uid: 'u1',
      claimsAdmin: true,
    }),
    false
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'unverified',
      uid: 'u1',
      claimsAdmin: true,
    }),
    false
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'u1',
      claimsAdmin: false,
      claimsRole: 'user',
      hasAdminDoc: false,
    }),
    false
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'mt-admin-uid',
      claimsAdmin: true,
      claimsRole: 'admin',
      hasAdminDoc: true,
    }),
    true
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'mt-admin-uid',
      claimsAdmin: false,
      claimsRole: null,
      hasAdminDoc: true,
    }),
    true
  );
});

test('resolveAuthorizedPortalRoute blocks non-admins from admin dashboard, isolates admin away from subscriber tabs, and restricts guests', () => {
  assert.equal(resolveAuthorizedPortalRoute('admin', false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('admin', true), 'admin');
  assert.equal(resolveAuthorizedPortalRoute('profile', true), 'profile');
  assert.equal(resolveAuthorizedPortalRoute('chat', true), 'home');
  assert.equal(resolveAuthorizedPortalRoute('games', true), 'home');
  assert.equal(resolveAuthorizedPortalRoute('app-usage', true), 'home');
  assert.equal(resolveAuthorizedPortalRoute('chat', false), 'chat');

  // Unauthenticated guests are strictly locked to Voucher Entry ('home') and Login ('profile')
  assert.equal(resolveAuthorizedPortalRoute('home', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('profile', false, false), 'profile');
  assert.equal(resolveAuthorizedPortalRoute('app-usage', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('games', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('chat', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('usage-analytics', false, false), 'home');
  assert.equal(resolveAuthorizedPortalRoute('admin', true, false), 'home');
});

test('canReadSupportThread isolates subscriber threads and allows MT admin full inbox', () => {
  assert.equal(
    canReadSupportThread({
      requesterUid: 'sub-a',
      threadUid: 'sub-a',
      isAdmin: false,
    }),
    true
  );
  assert.equal(
    canReadSupportThread({
      requesterUid: 'sub-a',
      threadUid: 'sub-b',
      isAdmin: false,
    }),
    false
  );
  assert.equal(
    canReadSupportThread({
      requesterUid: 'mt-admin-uid',
      threadUid: 'sub-b',
      isAdmin: true,
    }),
    true
  );
});

test('isVerifiedMtAdmin rejects unauthorized emails and untrusted devices even with claims', () => {
  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'u-fake',
      email: 'someone@example.com',
      claimsAdmin: true,
      hasAdminDoc: true,
      trustedDeviceBound: true,
    }),
    false
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'mt-admin-uid',
      email: 'strangerperson621@gmail.com',
      claimsAdmin: true,
      trustedDeviceBound: false,
    }),
    false
  );

  assert.equal(
    isVerifiedMtAdmin({
      authState: 'verified',
      uid: 'mt-admin-uid',
      email: 'strangerperson621@gmail.com',
      claimsAdmin: true,
      trustedDeviceBound: true,
    }),
    true
  );
});

