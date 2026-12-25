import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminChatViewportFrame,
  detectSoftKeyboardOpen,
  isMobileChatViewportWidth,
  shouldAutoScrollChatToBottom,
} from './adminInboxViewportLogic';

test('detectSoftKeyboardOpen detects mobile browser visualViewport shrink', () => {
  const res = detectSoftKeyboardOpen({
    layoutHeight: 844,
    viewportHeight: 460,
    viewportOffsetTop: 0,
    baselineHeight: 844,
    isInputFocused: true,
  });

  assert.equal(res.isKeyboardOpen, true);
  assert.equal(res.keyboardInsetPx, 384);
});

test('detectSoftKeyboardOpen detects Android adjustResize shrink against baseline', () => {
  // On Android WebView with adjustResize, both innerHeight and visualViewport.height shrink together
  const res = detectSoftKeyboardOpen({
    layoutHeight: 480,
    viewportHeight: 480,
    viewportOffsetTop: 0,
    baselineHeight: 844,
    isInputFocused: true,
  });

  assert.equal(res.isKeyboardOpen, true);
  assert.equal(res.keyboardInsetPx, 364);
});

test('detectSoftKeyboardOpen stays false on normal mobile viewport with no keyboard', () => {
  const res = detectSoftKeyboardOpen({
    layoutHeight: 844,
    viewportHeight: 844,
    viewportOffsetTop: 0,
    baselineHeight: 844,
    isInputFocused: false,
  });

  assert.equal(res.isKeyboardOpen, false);
  assert.equal(res.keyboardInsetPx, 0);
});

test('computeAdminChatViewportFrame pins frame above keyboard and disables extra bottom safe area while typing', () => {
  const frame = computeAdminChatViewportFrame({
    layoutHeight: 844,
    viewportHeight: 430,
    viewportOffsetTop: 12,
    baselineHeight: 844,
    isInputFocused: true,
  });

  assert.equal(frame.isKeyboardOpen, true);
  assert.equal(frame.topPx, 12);
  assert.equal(frame.heightPx, 430);
  assert.equal(frame.bottomSafeAreaActive, false);
});

test('computeAdminChatViewportFrame keeps bottom safe area when keyboard is closed', () => {
  const frame = computeAdminChatViewportFrame({
    layoutHeight: 844,
    viewportHeight: 844,
    viewportOffsetTop: 0,
    baselineHeight: 844,
    isInputFocused: false,
  });

  assert.equal(frame.isKeyboardOpen, false);
  assert.equal(frame.heightPx, 844);
  assert.equal(frame.bottomSafeAreaActive, true);
});

test('shouldAutoScrollChatToBottom always anchors on thread open and keyboard open', () => {
  assert.equal(
    shouldAutoScrollChatToBottom({
      reason: 'thread-opened',
      scrollTop: 0,
      scrollHeight: 2000,
      clientHeight: 400,
    }),
    true
  );

  assert.equal(
    shouldAutoScrollChatToBottom({
      reason: 'keyboard-opened',
      scrollTop: 200,
      scrollHeight: 2000,
      clientHeight: 300,
    }),
    true
  );
});

test('shouldAutoScrollChatToBottom respects manual scroll-up on passive resize or messages', () => {
  // User scrolled far up reading old messages
  assert.equal(
    shouldAutoScrollChatToBottom({
      reason: 'messages-changed',
      scrollTop: 100,
      scrollHeight: 2000,
      clientHeight: 400,
    }),
    false
  );

  // User near bottom -> auto-scroll
  assert.equal(
    shouldAutoScrollChatToBottom({
      reason: 'viewport-resized',
      scrollTop: 1520,
      scrollHeight: 2000,
      clientHeight: 400,
    }),
    true
  );
});

test('isMobileChatViewportWidth classifies mobile vs desktop widths cleanly', () => {
  assert.equal(isMobileChatViewportWidth(390), true);
  assert.equal(isMobileChatViewportWidth(767), true);
  assert.equal(isMobileChatViewportWidth(768), false);
  assert.equal(isMobileChatViewportWidth(1440), false);
});
