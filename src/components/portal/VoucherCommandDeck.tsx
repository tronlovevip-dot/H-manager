import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowBigUp,
  Bookmark,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Delete,
  Fingerprint,
  Gift,
  Hash,
  History,
  Keyboard,
  QrCode,
  RotateCcw,
  Trash2,
  Type,
  Zap,
} from 'lucide-react';
import type { SavedCard } from '../../types/hotspot';
import type { UsedVoucherRecord, UserMyPrizeRecord } from '../../types/nitroFeatures';
import { AndroidBridge, MAX_RECENT_VOUCHERS } from '../../utils/androidBridge';
import { HudAudio } from '../../utils/hudAudioEngine';
import type { CardValidationResult } from '../../utils/hotspotLogic';
import {
  applyTacticalKeypadAction,
  buildSegmentedVoucherSlots,
  getNitroIgnitionState,
  getTacticalLetterRows,
  getVoucherHudGlowState,
  toggleTacticalKeypadMode,
  toggleTacticalLetterCase,
  type TacticalKeypadInputMode,
  type TacticalLetterCase,
} from '../../utils/hudThemeLogic';
import { mapVoucherKeyEventToAction } from '../../utils/hudMotionAndUxLogic';
import {
  resolveClipboardPasteOutcome,
  resolveQuickVoucherSuggestion,
} from '../../utils/predictiveIntelligenceLogic';
import { buildRecentVoucherDisplayItems } from '../../utils/recentVouchersLogic';
import {
  loadBackupVouchers,
  type BackupVoucherItem,
} from '../../utils/backupVouchersLogic';
import { BackupVouchersTray } from './BackupVouchersTray';

interface VoucherCommandDeckProps {
  cardInput: string;
  onCardChange: (rawValue: string) => void;
  onCardBlur: () => void;
  cardValidation: CardValidationResult;
  showCardError: boolean;
  showCardSuccess: boolean;
  isShaking: boolean;
  isConnecting: boolean;
  savedCards: SavedCard[];
  usedVouchers?: UsedVoucherRecord[];
  availableGifts?: UserMyPrizeRecord[];
  userUid?: string | null;
  onSelectSavedCard: (username: string) => void;
  onRemoveSavedCard: (username: string) => void;
  onOpenQrScanner: () => void;
  onSubmit: (e?: FormEvent) => void;
  embedded?: boolean;
  isSinking?: boolean;
}

const COMPACT_ROW_TOP: ReadonlyArray<string> = ['1', '2', '3', '4', '5'];
const COMPACT_ROW_BOTTOM: ReadonlyArray<string> = ['6', '7', '8', '9', '0'];

export function VoucherCommandDeck({
  cardInput,
  onCardChange,
  onCardBlur,
  cardValidation,
  showCardError,
  showCardSuccess,
  isShaking,
  isConnecting,
  savedCards,
  usedVouchers,
  availableGifts,
  userUid = null,
  onSelectSavedCard,
  onRemoveSavedCard,
  onOpenQrScanner,
  onSubmit,
  embedded = false,
  isSinking = false,
}: VoucherCommandDeckProps) {
  const [showHistoryTray, setShowHistoryTray] = useState(false);
  const [showBackupTray, setShowBackupTray] = useState(false);
  const [backupVouchers, setBackupVouchers] = useState<BackupVoucherItem[]>(() =>
    loadBackupVouchers()
  );
  const [historyOpenedAtMillis, setHistoryOpenedAtMillis] = useState<number>(() =>
    Date.now()
  );
  const [keypadExpanded, setKeypadExpanded] = useState<boolean>(false);
  const [keypadMode, setKeypadMode] = useState<TacticalKeypadInputMode>('numbers');
  const [letterCase, setLetterCase] = useState<TacticalLetterCase>('lower');
  const [lastPulsedSlot, setLastPulsedSlot] = useState<number | null>(null);
  const [pulseNonce, setPulseNonce] = useState(0);
  const [lastPressedKey, setLastPressedKey] = useState<string | null>(null);
  const [pasteFeedback, setPasteFeedback] = useState<string | null>(null);
  const pasteFeedbackTimerRef = useRef<number | null>(null);

  const keypadModeRef = useRef<TacticalKeypadInputMode>(keypadMode);
  keypadModeRef.current = keypadMode;

  const letterRows = useMemo(
    () => getTacticalLetterRows(letterCase),
    [letterCase]
  );

  // Track latest value synchronously so ultra-fast multi-touch taps never drop a digit
  const latestCardRef = useRef(cardInput);
  useEffect(() => {
    latestCardRef.current = cardInput;
  }, [cardInput]);

  useEffect(() => {
    return () => {
      if (pasteFeedbackTimerRef.current !== null) {
        window.clearTimeout(pasteFeedbackTimerRef.current);
      }
    };
  }, []);

  function showTemporaryPasteFeedback(message: string, durationMs = 2200) {
    if (pasteFeedbackTimerRef.current !== null) {
      window.clearTimeout(pasteFeedbackTimerRef.current);
    }
    setPasteFeedback(message);
    pasteFeedbackTimerRef.current = window.setTimeout(() => {
      setPasteFeedback(null);
      pasteFeedbackTimerRef.current = null;
    }, durationMs);
  }

  const glowState = getVoucherHudGlowState({
    valueLength: cardInput.length,
    isFocused: keypadExpanded,
    isValid: cardValidation.valid,
    showError: showCardError,
  });

  const ignitionState = useMemo(
    () =>
      getNitroIgnitionState({
        valueLength: cardInput.length,
        isValid: cardValidation.valid,
        isConnecting,
        showError: showCardError,
        targetLength: 8,
      }),
    [cardInput.length, cardValidation.valid, isConnecting, showCardError]
  );

  const slots = useMemo(
    () => buildSegmentedVoucherSlots(cardInput, 8, 12, lastPulsedSlot),
    [cardInput, lastPulsedSlot]
  );

  // Clear temporary slot pulse highlight after animation completes
  useEffect(() => {
    if (lastPulsedSlot === null) return;
    const timer = window.setTimeout(() => {
      setLastPulsedSlot(null);
    }, 440);
    return () => window.clearTimeout(timer);
  }, [lastPulsedSlot, pulseNonce]);

  const triggerKeypadUpdateRef = useRef<
    (
      action:
        | { type: 'digit'; digit: string }
        | { type: 'backspace' }
        | { type: 'clear' }
        | { type: 'paste'; text: string },
      keyLabel: string
    ) => void
  >(() => undefined);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const isConnectingRef = useRef(isConnecting);
  isConnectingRef.current = isConnecting;

  function triggerKeypadUpdate(
    action:
      | { type: 'digit'; digit: string }
      | { type: 'backspace' }
      | { type: 'clear' }
      | { type: 'paste'; text: string },
    keyLabel: string
  ) {
    if (action.type === 'digit') {
      HudAudio.playKeypadDigit(action.digit);
    } else if (action.type === 'backspace') {
      HudAudio.play('keypad-delete', { force: true });
    } else if (action.type === 'clear') {
      HudAudio.play('keypad-clear', { force: true });
    } else if (action.type === 'paste') {
      HudAudio.play('keypad-paste', { force: true });
    }
    AndroidBridge.haptic('light');
    const result = applyTacticalKeypadAction(latestCardRef.current, action, 12);
    latestCardRef.current = result.nextValue;
    setLastPulsedSlot(result.pulsedIndex);
    setPulseNonce((n) => n + 1);
    setLastPressedKey(keyLabel);
    onCardChange(result.nextValue);
  }
  triggerKeypadUpdateRef.current = triggerKeypadUpdate;

  // Seamless desktop & external keyboard entry + native OS paste directly into the segmented slots
  useEffect(() => {
    function handleWindowKeyDown(e: KeyboardEvent) {
      if (isConnectingRef.current) return;
      const target = e.target as HTMLElement | null;
      const mapped = mapVoucherKeyEventToAction({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        targetTagName: target?.tagName,
        targetInputId: target?.id,
        allowLetters: keypadModeRef.current === 'letters',
      });
      if (mapped.type === 'ignore') return;
      if (mapped.type === 'digit') {
        e.preventDefault();
        triggerKeypadUpdateRef.current({ type: 'digit', digit: mapped.digit }, mapped.digit);
      } else if (mapped.type === 'backspace') {
        if (latestCardRef.current.length > 0) {
          e.preventDefault();
          triggerKeypadUpdateRef.current({ type: 'backspace' }, 'DEL');
        }
      } else if (mapped.type === 'clear') {
        if (latestCardRef.current.length > 0) {
          e.preventDefault();
          triggerKeypadUpdateRef.current({ type: 'clear' }, 'CLR');
        }
      } else if (mapped.type === 'submit') {
        if (latestCardRef.current.length > 0 && target?.tagName !== 'BUTTON') {
          e.preventDefault();
          onSubmitRef.current();
        }
      }
    }

    function handleWindowPaste(e: ClipboardEvent) {
      if (isConnectingRef.current) return;
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toUpperCase();
      const isExternalInput =
        (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') &&
        target?.id !== 'card-code-input';
      if (isExternalInput) return;

      const pastedRaw = e.clipboardData?.getData('text')?.trim() ?? '';
      if (!pastedRaw) return;
      e.preventDefault();
      const outcome = resolveClipboardPasteOutcome(
        { text: pastedRaw, status: 'ok' },
        12
      );
      if (!outcome.ok) {
        showTemporaryPasteFeedback(outcome.feedbackAr);
        return;
      }
      triggerKeypadUpdateRef.current({ type: 'paste', text: outcome.code }, 'PASTE');
      showTemporaryPasteFeedback(outcome.feedbackAr);
    }

    window.addEventListener('keydown', handleWindowKeyDown);
    window.addEventListener('paste', handleWindowPaste);
    return () => {
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('paste', handleWindowPaste);
    };
  }, []);

  const quickSuggestion = useMemo(
    () =>
      resolveQuickVoucherSuggestion({
        cardInput,
        availableGifts,
        savedCards,
      }),
    [cardInput, availableGifts, savedCards]
  );

  const recentVoucherItems = useMemo(
    () =>
      buildRecentVoucherDisplayItems(
        savedCards,
        usedVouchers,
        historyOpenedAtMillis,
        MAX_RECENT_VOUCHERS
      ),
    [savedCards, usedVouchers, historyOpenedAtMillis]
  );

  async function handleQuickPaste() {
    AndroidBridge.haptic('medium');
    const clipboardResult = await AndroidBridge.readClipboardText();
    const outcome = resolveClipboardPasteOutcome(clipboardResult, 12);
    if (!outcome.ok) {
      showTemporaryPasteFeedback(outcome.feedbackAr, 2400);
      return;
    }

    triggerKeypadUpdate({ type: 'paste', text: outcome.code }, 'PASTE');
    showTemporaryPasteFeedback(outcome.feedbackAr, 2200);
  }

  const unifiedBorderClass =
    glowState === 'error'
      ? 'border-rose-500/75 shadow-[0_0_26px_-8px_rgba(244,63,94,0.5)]'
      : glowState === 'valid'
      ? 'glass-accent-cyan border-[#A78BFA]/55 shadow-[0_0_28px_-10px_rgba(139,92,246,0.42)]'
      : glowState === 'typing' || glowState === 'focused'
      ? 'border-white/18'
      : '';

  const ignitionClass =
    ignitionState.mode === 'igniting'
      ? 'hud-ignition-engaging nn-ignition-armed'
      : ignitionState.mode === 'armed'
      ? 'hud-ignition-armed nn-ignition-armed'
      : ignitionState.mode === 'charging'
      ? 'hud-ignition-charging'
      : ignitionState.mode === 'fault'
      ? 'hud-ignition-fault'
      : 'hud-ignition-standby';

  return (
    <div className="h-full flex flex-col space-y-2.5" data-testid="voucher-command-deck">
      {/* Unified Form Container: Luxury Technology Liquid Glass Cockpit Vault */}
      <div
        data-testid="voucher-unified-form"
        data-glow-state={glowState}
        className={
          embedded
            ? `relative flex-1 flex flex-col justify-between space-y-3.5 rounded-[28px] p-4 sm:p-5 bg-[#EEF2F8] shadow-[-8px_-8px_18px_rgba(255,255,255,0.92),10px_12px_24px_rgba(163,177,198,0.42)] border border-white/65 dark:bg-transparent dark:shadow-none dark:border-0 dark:p-0 dark:rounded-none ${
                isShaking ? 'animate-shake ' : ''
              }${isSinking ? 'nn-ceramic-sinking' : ''}`
            : `relative flex-1 flex flex-col justify-between glass-tier-1 glass-specular-edge nn-cockpit-vault rounded-[28px] p-4 sm:p-5 space-y-3.5 overflow-hidden ${
                isShaking ? 'animate-shake ' : ''
              }${isSinking ? 'nn-ceramic-sinking ' : ''}${unifiedBorderClass}`
        }
      >
        {/* Top Specular Hairline */}
        {!embedded && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-8 top-0 h-px transition-opacity duration-200 ${
              glowState === 'idle' ? 'opacity-65' : 'opacity-100'
            } ${
              glowState === 'error'
                ? 'bg-gradient-to-r from-transparent via-rose-500 to-transparent'
                : glowState === 'valid'
                ? 'bg-gradient-to-r from-transparent via-[#A78BFA] to-transparent'
                : 'bg-gradient-to-r from-transparent via-violet-500/50 dark:via-[#A78BFA]/60 to-transparent'
            }`}
          />
        )}

        {/* Full-Width Header Bar: Status Label + Uniform Raised Icon Buttons */}
        <div className="relative z-10 flex items-center justify-between gap-2 pb-1">
          <span data-sink-stage="3" className="inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-extrabold text-[#1E2433] dark:text-[#F4F6FB] whitespace-nowrap min-w-0">
            {showCardSuccess && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#2FE3A7] shrink-0" />
            )}
            <span className="truncate">
              {pasteFeedback ? (
                pasteFeedback
              ) : (
                <>
                  أدخل رقم الكرت
                  <span> هنا</span>
                </>
              )}
            </span>
          </span>

          <div data-sink-stage="0" className="flex items-center gap-1.5 shrink-0">
            {/* QR Scanner Icon Button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                AndroidBridge.haptic('medium');
                onOpenQrScanner();
              }}
              aria-label="مسح رمز QR"
              title="مسح رمز QR"
              data-testid="open-qr-scanner-btn"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl nn-header-chip text-[#7C3AED] dark:text-[#C4B5FD] flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
            >
              <QrCode className="w-[18px] h-[18px]" />
            </motion.button>

            {/* Toggle Tactical Keypad Icon Button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                AndroidBridge.haptic('light');
                setKeypadExpanded((prev) => !prev);
              }}
              aria-expanded={keypadExpanded}
              aria-label="لوحة الأرقام التكتيكية"
              title="لوحة الأرقام التكتيكية"
              data-testid="toggle-tactical-keypad-btn"
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                keypadExpanded
                  ? 'bg-violet-600/12 dark:bg-[#8B5CF6]/20 border border-violet-600/40 dark:border-[#A78BFA]/45 text-[#7C3AED] dark:text-[#C4B5FD] shadow-[var(--neu-inset-sm)]'
                  : 'nn-header-chip text-[#475569] dark:text-[#9AA3B5]'
              }`}
            >
              <Keyboard className="w-[18px] h-[18px]" />
            </motion.button>

            {/* Backup Vouchers Wallet Toggle Button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              aria-label="كروتي الاحتياطية"
              title="كروتي الاحتياطية"
              aria-expanded={showBackupTray}
              data-testid="backup-vouchers-toggle"
              onClick={() => {
                AndroidBridge.haptic('light');
                setBackupVouchers(loadBackupVouchers());
                setShowHistoryTray(false);
                setShowBackupTray((prev) => !prev);
              }}
              className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                showBackupTray
                  ? 'bg-violet-600/12 dark:bg-[#8B5CF6]/20 text-[#7C3AED] dark:text-[#C4B5FD] border border-violet-600/40 dark:border-[#A78BFA]/45 shadow-[var(--neu-inset-sm)]'
                  : 'nn-header-chip text-[#475569] dark:text-[#C6CFE0]'
              }`}
            >
              <Bookmark className="w-[18px] h-[18px]" />
              {backupVouchers.length > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -left-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#7C3AED] dark:bg-[#8B5CF6] text-white text-[10px] font-black leading-none flex items-center justify-center tabular-nums"
                >
                  {backupVouchers.length}
                </span>
              )}
            </motion.button>

            {/* Saved Vouchers History Icon Button */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              aria-label="الكروت المحفوظة"
              title="الكروت المحفوظة"
              aria-expanded={showHistoryTray}
              data-testid="recent-vouchers-toggle"
              onClick={() => {
                AndroidBridge.haptic('light');
                setHistoryOpenedAtMillis(Date.now());
                setShowBackupTray(false);
                setShowHistoryTray((prev) => !prev);
              }}
              className={`w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                showHistoryTray
                  ? 'bg-violet-600/12 dark:bg-[#8B5CF6]/20 text-[#7C3AED] dark:text-[#C4B5FD] border border-violet-600/40 dark:border-[#A78BFA]/45 shadow-[var(--neu-inset-sm)]'
                  : 'nn-header-chip text-[#475569] dark:text-[#C6CFE0]'
              }`}
            >
              <History className="w-[18px] h-[18px]" />
            </motion.button>
          </div>
        </div>

        {/* Upper Section inside Unified Form: Biometric Ignition Core + Machined Digital Slots */}
        <div className="flex items-center gap-3">
          {/* NITRO IGNITION TRIGGER (Obsidian-Titanium Biometric Squircle) */}
          <button
            type="submit"
            disabled={isConnecting}
            aria-label={
              isConnecting ? 'جاري التحقق وتسجيل الدخول' : 'تسجيل الدخول بالبصمة'
            }
            data-testid="fingerprint-login-btn"
            data-ignition-mode={ignitionState.mode}
            data-sink-stage="4"
            className="group relative bg-transparent border-0 shadow-none px-0.5 py-0.5 flex flex-col items-center justify-center gap-1.5 shrink-0 cursor-pointer touch-manipulation select-none active:scale-95 transition-transform duration-150 disabled:cursor-wait disabled:active:scale-100 focus-visible:outline-none"
          >
            {/* Central Biometric + Power Ignition Sculpted Neumorphic Key */}
            <div className="relative flex items-center justify-center">
              {(ignitionState.isReady || ignitionState.mode === 'igniting' || isConnecting) && (
                <>
                  <span aria-hidden="true" className="nn-fp-ripple" />
                  <span aria-hidden="true" className="nn-fp-ripple nn-fp-ripple-delayed" />
                </>
              )}

              {/* Soft-Square Tactile Fingerprint Pad (78x78px mobile, 84x84px desktop) */}
              <span
                aria-hidden="true"
                data-ready={ignitionState.isReady ? 'true' : 'false'}
                className={`hud-ignition-trigger nn-ignition-core ${ignitionClass} ${
                  ignitionState.mode === 'fault' ? 'nn-fp-fault-shake' : ''
                } relative w-[78px] h-[78px] sm:w-[84px] sm:h-[84px] rounded-[24px] flex items-center justify-center overflow-hidden transition-all duration-300`}
              >
                {/* Porcelain Diagonal Glaze Sheen */}
                <span
                  aria-hidden="true"
                  className={`nn-fp-glaze ${
                    ignitionState.isReady || ignitionState.mode === 'igniting' || isConnecting
                      ? 'nn-fp-glaze-armed'
                      : ''
                  }`}
                />

                {/* Delicate Top Convex Rim Specular Highlight */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-4 top-0 h-[1.5px] rounded-full ${
                    ignitionState.isReady || ignitionState.mode === 'igniting'
                      ? 'bg-gradient-to-r from-transparent via-white/75 dark:via-[#DDD6FE]/55 to-transparent'
                      : 'bg-gradient-to-r from-transparent via-white/95 dark:via-[#DDD6FE]/40 to-transparent'
                  }`}
                />

                {/* Subtle Inner Recessed Optical Halo Ring */}
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-[6px] rounded-[18px] border transition-colors duration-300 ${
                    ignitionState.isReady || ignitionState.mode === 'igniting'
                      ? 'border-white/22 dark:border-[#DDD6FE]/18'
                      : ignitionState.mode === 'charging'
                      ? 'border-[#7C3AED]/24 dark:border-[#C084FC]/28'
                      : ignitionState.mode === 'fault'
                      ? 'border-rose-500/28 dark:border-rose-400/32'
                      : 'border-white/60 dark:border-white/[0.04]'
                  }`}
                />

                {/* Optical Biometric Ridge Scan Line (charging, armed, or connecting) */}
                {(ignitionState.mode === 'charging' ||
                  ignitionState.isReady ||
                  ignitionState.mode === 'igniting' ||
                  isConnecting) && (
                  <span
                    aria-hidden="true"
                    className={`nn-fp-scanline ${
                      isConnecting
                        ? 'nn-fp-scanline-connecting'
                        : ignitionState.isReady || ignitionState.mode === 'igniting'
                        ? 'nn-fp-scanline-armed'
                        : ''
                    }`}
                  />
                )}

                {/* Connecting Ceramic Orbital Ring (keeps fingerprint illuminated inside) */}
                {isConnecting && <span aria-hidden="true" className="nn-fp-orbit" />}

                <div className="relative z-10 flex items-center justify-center">
                  <Fingerprint
                    strokeWidth={1.9}
                    className={`w-10 h-10 sm:w-11 sm:h-11 transition-transform duration-200 group-hover:scale-105 ${
                      isConnecting
                        ? 'text-white nn-fp-icon-ready drop-shadow-[0_2px_12px_rgba(46,16,101,0.55)] dark:drop-shadow-[0_0_16px_rgba(221,214,254,0.8)]'
                        : ignitionState.isReady
                        ? 'text-white nn-fp-icon-ready drop-shadow-[0_2px_10px_rgba(46,16,101,0.55)] dark:drop-shadow-[0_0_14px_rgba(196,181,253,0.72)]'
                        : ignitionState.mode === 'fault'
                        ? 'text-rose-600 dark:text-rose-300'
                        : ignitionState.mode === 'charging'
                        ? 'text-[#6D28D9] dark:text-[#DDD6FE] nn-fp-icon-breathe drop-shadow-[0_2px_8px_rgba(124,58,237,0.22)] dark:drop-shadow-[0_0_12px_rgba(167,139,250,0.45)]'
                        : 'text-[#7C3AED] dark:text-[#C4B5FD] nn-fp-icon-breathe drop-shadow-[0_1px_4px_rgba(124,58,237,0.16)] dark:drop-shadow-[0_0_10px_rgba(167,139,250,0.40)]'
                    }`}
                  />
                </div>
              </span>
            </div>

            {/* Label directly beneath the soft-square button */}
            <span
              className={`text-[12px] font-black leading-none whitespace-nowrap transition-colors ${
                ignitionState.isReady
                  ? 'text-[#6D28D9] dark:text-[#C4B5FD]'
                  : ignitionState.mode === 'fault'
                  ? 'text-rose-600 dark:text-rose-300'
                  : 'text-[#1E2433] dark:text-[#E2E8F5]'
              }`}
            >
              {ignitionState.labelAr}
            </span>
          </button>

          {/* Segmented Digital Slots Area directly integrated inside Unified Form */}
          <div className="flex-1 min-w-0 py-0.5 flex flex-col justify-center gap-2.5">
            {/* Accessible non-virtual-keyboard input binding */}
            <input
              id="card-code-input"
              type="text"
              inputMode="none"
              value={cardInput}
              onChange={(e) => onCardChange(e.target.value)}
              onBlur={onCardBlur}
              aria-label="أدخل رقم الكرت هنا"
              aria-invalid={showCardError}
              aria-describedby={showCardError ? 'card-code-error' : undefined}
              autoComplete="off"
              dir="ltr"
              className="sr-only"
            />

            {/* Segmented Digital Slots Row */}
            <div
              dir="ltr"
              role="group"
              aria-label="خانات رقم الكرت الرقمية"
              data-testid="segmented-voucher-slots"
              data-sink-stage="2"
              onClick={() => {
                if (!keypadExpanded) setKeypadExpanded(true);
              }}
              className="relative z-10 grid gap-1.5 sm:gap-2 items-center cursor-pointer select-none"
              style={{
                gridTemplateColumns: `repeat(${slots.length}, minmax(0, 1fr))`,
              }}
            >
              {slots.map((slot) => {
                const slotClass = slot.isFilled
                  ? 'nn-slot-cell-filled text-[#1E2433] dark:text-[#F6F8FC]'
                  : slot.isCursor
                  ? 'nn-slot-cell-cursor text-[#7C3AED] dark:text-[#C4B5FD]'
                  : 'text-[#8B5CF6] dark:text-[#A78BFA]';

                return (
                  <div
                    key={`${slot.index}-${slot.isPulsing ? pulseNonce : 'idle'}`}
                    data-testid={`voucher-slot-${slot.index}`}
                    data-filled={slot.isFilled}
                    className={`nn-slot-cell ${slotClass} ${
                      slot.isPulsing ? 'hud-digital-slot-pulse' : ''
                    } h-[50px] sm:h-[56px] rounded-full flex flex-col items-center justify-center gap-1 font-mono font-black text-sm sm:text-base tabular-nums bg-[#E6ECF4] dark:bg-[#151822] shadow-[inset_3px_3px_6px_rgba(163,177,198,0.48),inset_-3px_-3px_6px_rgba(255,255,255,0.88)] dark:shadow-[inset_3px_3px_7px_rgba(5,7,13,0.82),inset_-2px_-2px_5px_rgba(255,255,255,0.035)] border border-white/55 dark:border-white/[0.04]`}
                  >
                    {slot.isFilled ? (
                      <span>{slot.char}</span>
                    ) : slot.isCursor ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="hud-slot-cursor-bar w-2.5 h-[2px] rounded-full bg-[#7C3AED] dark:bg-[#A78BFA]"
                        />
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-[#7C3AED] dark:bg-[#A78BFA]"
                        />
                      </>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[#9D74F7]/70 dark:bg-[#A78BFA]/85"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Bottom Slot Telemetry Caption + Clear Reset + Relocated Mode Switch (ABC <-> 123) */}
            <div data-sink-stage="2" className="relative z-10 flex items-center justify-between gap-1.5 text-[11px] sm:text-xs font-sans text-slate-600 dark:text-[#9AA3B5]">
              <div className="flex items-center gap-1.5 min-w-0">
                {cardInput.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => triggerKeypadUpdate({ type: 'clear' }, 'CLR')}
                    aria-label="تصفير الكرت"
                    title="تصفير الكرت"
                    data-testid="tactical-key-clear"
                    className="min-h-[30px] px-2.5 rounded-full bg-rose-500/10 hover:bg-rose-500/18 dark:bg-rose-500/14 dark:hover:bg-rose-500/22 border border-rose-500/32 text-rose-600 dark:text-rose-300 inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <RotateCcw className="w-3 h-3 shrink-0" />
                    <span>تصفير</span>
                  </button>
                ) : (
                  <span className="truncate font-semibold">
                    اضغط أو الصق
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {keypadExpanded && (
                  <button
                    type="button"
                    onClick={() => {
                      AndroidBridge.haptic('light');
                      HudAudio.play('ui-tap', { force: true });
                      setKeypadMode((prev) => toggleTacticalKeypadMode(prev));
                    }}
                    data-testid="tactical-key-mode-toggle"
                    aria-label={
                      keypadMode === 'numbers'
                        ? 'إخفاء الأرقام وإظهار الحروف'
                        : 'إخفاء الحروف وإظهار الأرقام'
                    }
                    className={`min-h-[30px] px-2.5 rounded-full border inline-flex items-center gap-1 text-[10.5px] font-extrabold cursor-pointer select-none whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                      keypadMode === 'letters'
                        ? 'bg-violet-600/14 dark:bg-[#8B5CF6]/22 border-violet-600/45 dark:border-[#A78BFA]/45 text-[#6D28D9] dark:text-[#C4B5FD] shadow-[var(--neu-inset-sm)]'
                        : 'nn-header-chip text-[#1E2433] dark:text-[#D5DCE8]'
                    }`}
                  >
                    {keypadMode === 'numbers' ? (
                      <>
                        <Type className="w-3 h-3 shrink-0" />
                        <span dir="ltr" className="font-mono font-black">ABC</span>
                        <span>حروف</span>
                      </>
                    ) : (
                      <>
                        <Hash className="w-3 h-3 shrink-0" />
                        <span dir="ltr" className="font-mono font-black">123</span>
                        <span>أرقام</span>
                      </>
                    )}
                  </button>
                )}
                <span dir="ltr" className="font-mono text-[#7C3AED] dark:text-[#C4B5FD] font-bold tabular-nums shrink-0">
                  {cardInput.length} / {slots.length}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Lower Section inside the SAME Unified Form: Tactical HUD Keypad (Numbers <-> Letters + small/CAPITAL) */}
        <AnimatePresence initial={false}>
          {keypadExpanded && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ type: 'spring', stiffness: 440, damping: 32 }}
              data-testid="tactical-hud-keypad"
              data-sink-stage="1"
              data-keypad-mode={keypadMode}
              data-letter-case={letterCase}
              className="pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06]"
            >
              {keypadMode === 'numbers' ? (
                <div className="space-y-1.5" data-testid="tactical-numbers-pad">
                  {/* Natural RTL 6x2 Tactile Matrix: Row 1 (1→5 right-to-left + Paste on left), Row 2 (6→0 right-to-left + Backspace on left) */}
                  <div
                    dir="rtl"
                    className="grid grid-cols-6 gap-1.5 sm:gap-2 select-none"
                  >
                    {COMPACT_ROW_TOP.map((digit) => {
                      const isJustPressed = lastPressedKey === digit;
                      return (
                        <button
                          key={digit}
                          type="button"
                          onClick={() =>
                            triggerKeypadUpdate({ type: 'digit', digit }, digit)
                          }
                          data-testid={`tactical-key-${digit}`}
                          className={`nn-tactile-key min-h-[44px] rounded-xl flex items-center justify-center font-mono text-sm sm:text-[15px] font-black tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span>{digit}</span>
                        </button>
                      );
                    })}

                    {/* Row 1 Action: Quick Paste */}
                    <button
                      type="button"
                      onClick={() => void handleQuickPaste()}
                      data-testid="tactical-key-paste"
                      title="لصق سريع من الحافظة"
                      className="nn-tactile-key min-h-[44px] rounded-xl flex items-center justify-center gap-1 text-[11.5px] sm:text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                      <span>لصق</span>
                    </button>

                    {COMPACT_ROW_BOTTOM.map((digit) => {
                      const isJustPressed = lastPressedKey === digit;
                      return (
                        <button
                          key={digit}
                          type="button"
                          onClick={() =>
                            triggerKeypadUpdate({ type: 'digit', digit }, digit)
                          }
                          data-testid={`tactical-key-${digit}`}
                          className={`nn-tactile-key min-h-[44px] rounded-xl flex items-center justify-center font-mono text-sm sm:text-[15px] font-black tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span>{digit}</span>
                        </button>
                      );
                    })}

                    {/* Row 2 Action: Backspace */}
                    <button
                      type="button"
                      onClick={() =>
                        triggerKeypadUpdate({ type: 'backspace' }, 'DEL')
                      }
                      disabled={cardInput.length === 0}
                      aria-label="حذف آخر رقم"
                      data-testid="tactical-key-backspace"
                      className="nn-tactile-key min-h-[44px] rounded-xl flex items-center justify-center gap-1 text-[11.5px] sm:text-xs font-extrabold text-rose-600 dark:text-rose-300 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:opacity-70 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <Delete className="w-3.5 h-3.5 shrink-0" />
                      <span>مسح</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  dir="ltr"
                  className="space-y-1.5 select-none"
                  data-testid="tactical-letters-pad"
                >
                  {/* QWERTY Row 1 (10 keys) */}
                  <div className="grid grid-cols-10 gap-1">
                    {letterRows.row1.map((ch) => {
                      const isJustPressed = lastPressedKey === ch;
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() =>
                            triggerKeypadUpdate({ type: 'digit', digit: ch }, ch)
                          }
                          data-testid={`tactical-key-letter-${ch.toLowerCase()}`}
                          className={`nn-tactile-key min-h-[40px] sm:min-h-[42px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span>{ch}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* QWERTY Row 2 (9 keys, gently inset) */}
                  <div className="grid grid-cols-9 gap-1 px-2 sm:px-3">
                    {letterRows.row2.map((ch) => {
                      const isJustPressed = lastPressedKey === ch;
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() =>
                            triggerKeypadUpdate({ type: 'digit', digit: ch }, ch)
                          }
                          data-testid={`tactical-key-letter-${ch.toLowerCase()}`}
                          className={`nn-tactile-key min-h-[40px] sm:min-h-[42px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span>{ch}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* QWERTY Row 3: Single Shift (small/CAPITAL) + 7 Letters + Backspace */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        AndroidBridge.haptic('light');
                        HudAudio.play('ui-tap', { force: true });
                        setLetterCase((prev) => toggleTacticalLetterCase(prev));
                      }}
                      aria-pressed={letterCase === 'upper'}
                      aria-label={
                        letterCase === 'upper'
                          ? 'تحويل الحروف إلى صغيرة small'
                          : 'تحويل الحروف إلى كبيرة CAPITAL'
                      }
                      title={
                        letterCase === 'upper'
                          ? 'الحروف كبيرة (CAPITAL) — اضغط للتحويل إلى صغيرة'
                          : 'الحروف صغيرة (small) — اضغط للتحويل إلى كبيرة'
                      }
                      data-testid="tactical-key-case-toggle"
                      className={`nn-tactile-key min-w-[40px] sm:min-w-[44px] min-h-[40px] sm:min-h-[42px] rounded-lg flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                        letterCase === 'upper'
                          ? 'border-[#A78BFA]/75 bg-[#8B5CF6]/22 text-violet-800 dark:text-[#C4B5FD]'
                          : 'text-slate-600 dark:text-[#9AA3B5]'
                      }`}
                    >
                      <ArrowBigUp
                        className={`w-4 h-4 ${
                          letterCase === 'upper' ? 'fill-current' : ''
                        }`}
                      />
                    </button>

                    <div className="flex-1 grid grid-cols-7 gap-1 min-w-0">
                      {letterRows.row3.map((ch) => {
                        const isJustPressed = lastPressedKey === ch;
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() =>
                              triggerKeypadUpdate({ type: 'digit', digit: ch }, ch)
                            }
                            data-testid={`tactical-key-letter-${ch.toLowerCase()}`}
                            className={`nn-tactile-key min-h-[40px] sm:min-h-[42px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA] ${
                              isJustPressed ? 'hud-digital-slot-pulse' : ''
                            }`}
                          >
                            <span>{ch}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        triggerKeypadUpdate({ type: 'backspace' }, 'DEL')
                      }
                      disabled={cardInput.length === 0}
                      aria-label="حذف آخر حرف"
                      data-testid="tactical-key-backspace"
                      className="nn-tactile-key min-w-[40px] sm:min-w-[44px] min-h-[40px] sm:min-h-[42px] rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-300 disabled:text-slate-500 dark:disabled:text-slate-400 disabled:opacity-70 cursor-pointer disabled:cursor-not-allowed shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Slim Paste Action Strip */}
                  <button
                    type="button"
                    onClick={() => void handleQuickPaste()}
                    data-testid="tactical-key-paste"
                    title="لصق سريع من الحافظة"
                    className="nn-tactile-key w-full min-h-[40px] rounded-xl flex items-center justify-center gap-1.5 text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" />
                    <span dir="rtl">لصق سريع</span>
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Backup Vouchers Wallet Drawer («كروتي الاحتياطية») */}
      <AnimatePresence initial={false}>
        {showBackupTray && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          >
            <BackupVouchersTray
              items={backupVouchers}
              userUid={userUid}
              availableGifts={availableGifts}
              onItemsChange={setBackupVouchers}
              actionLabelAr="تعبئة"
              onClose={() => setShowBackupTray(false)}
              onSelectVoucher={(code) => {
                triggerKeypadUpdate({ type: 'paste', text: code }, 'BACKUP');
                onSelectSavedCard(code);
                setShowBackupTray(false);
                showTemporaryPasteFeedback('تمت تعبئة الكرت الاحتياطي — اضغط دخول');
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Saved Vouchers HUD Drawer */}
      <AnimatePresence initial={false}>
        {showHistoryTray && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            data-testid="recent-vouchers-tray"
            className="relative rounded-2xl glass-tier-1 glass-specular-edge p-3.5 space-y-2.5 overflow-hidden"
          >
            <span aria-hidden="true" className="nn-hairline-top-gold" />
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-[#D5DCE8]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate">الكروت الأخيرة المحفوظة</span>
                {recentVoucherItems.length > 0 && (
                  <span
                    data-testid="recent-vouchers-count"
                    dir="ltr"
                    className="px-1.5 py-0.5 rounded-md bg-[#D4B274]/14 border border-[#D4B274]/35 text-[10px] font-mono font-bold text-[#9E7835] dark:text-[#E8C98F] shrink-0"
                  >
                    {recentVoucherItems.length} / {MAX_RECENT_VOUCHERS}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryTray(false)}
                className="text-violet-700 dark:text-[#C4B5FD] px-2.5 py-1 rounded-lg hover:bg-[#8B5CF6]/12 cursor-pointer transition-colors shrink-0"
              >
                إغلاق
              </button>
            </div>

            {recentVoucherItems.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#9AA3B5] text-center py-2">
                لا توجد كروت محفوظة بعد
              </p>
            ) : (
              <div
                data-testid="recent-vouchers-list"
                className="max-h-[296px] overflow-y-auto space-y-1.5 pr-0.5"
              >
                {recentVoucherItems.map((item) => {
                  const statusBadgeClass =
                    item.statusTone === 'active'
                      ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-[#2FE3A7]'
                      : item.statusTone === 'exhausted'
                      ? 'bg-rose-500/12 border-rose-500/35 text-rose-700 dark:text-rose-300'
                      : 'bg-[#D4B274]/14 border-[#D4B274]/35 text-[#9E7835] dark:text-[#E8C98F]';

                  return (
                    <div
                      key={item.card.username}
                      data-testid={`recent-voucher-item-${item.rank}`}
                      className="flex items-center rounded-xl nn-surface-midnight overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          onSelectSavedCard(item.card.username);
                          setLastPulsedSlot(Math.min(11, item.card.username.length - 1));
                          setPulseNonce((n) => n + 1);
                          setShowHistoryTray(false);
                        }}
                        className="flex-1 min-w-0 min-h-[46px] px-2.5 py-1.5 flex items-center gap-2.5 text-right cursor-pointer hover:bg-[#8B5CF6]/[0.08] transition-colors"
                      >
                        {/* Rank number badge (1 = latest saved voucher) */}
                        <span
                          aria-label={`الترتيب ${item.rank}`}
                          data-testid={`recent-voucher-rank-${item.rank}`}
                          dir="ltr"
                          className={`w-6 h-6 rounded-lg border text-[11px] font-mono font-black flex items-center justify-center shrink-0 tabular-nums ${
                            item.rank === 1
                              ? 'bg-[#D4B274]/22 border-[#D4B274]/55 text-[#8D6A2A] dark:text-[#F0D59C]'
                              : 'bg-slate-100/90 dark:bg-white/[0.05] border-slate-200 dark:border-[#9CA7B8]/18 text-slate-700 dark:text-[#D5DCE8]'
                          }`}
                        >
                          {item.rank}
                        </span>

                        {/* Code + relative time + optional status */}
                        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span
                              dir="ltr"
                              className="text-xs font-mono font-extrabold text-slate-900 dark:text-[#F6F8FC] truncate tabular-nums"
                            >
                              {item.card.username}
                            </span>
                            {item.statusLabelAr && (
                              <span
                                data-testid={`recent-voucher-status-${item.rank}`}
                                className={`px-1.5 py-0.5 rounded-md border text-[9.5px] font-extrabold leading-none whitespace-nowrap shrink-0 ${statusBadgeClass}`}
                              >
                                {item.statusLabelAr}
                              </span>
                            )}
                          </div>
                          {item.relativeTimeAr && (
                            <span
                              data-testid={`recent-voucher-time-${item.rank}`}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-[#9AA3B5] leading-none"
                            >
                              <Clock className="w-3 h-3 shrink-0 opacity-75" />
                              <span className="truncate">{item.relativeTimeAr}</span>
                            </span>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={`حذف الكرت ${item.card.username}`}
                        onClick={() => {
                          AndroidBridge.haptic('light');
                          onRemoveSavedCard(item.card.username);
                        }}
                        className="w-9 self-stretch flex items-center justify-center text-slate-400 hover:text-rose-500 border-r border-slate-200/60 dark:border-[#9CA7B8]/14 cursor-pointer shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Predictive 1-Tap Quick-Fill Strip (Available Gift Prize or Last Used Voucher) */}
      <AnimatePresence>
        {quickSuggestion && !isConnecting && !showHistoryTray && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            data-testid="smart-voucher-suggestion"
            data-suggestion-source={quickSuggestion.source}
            onClick={() => {
              AndroidBridge.haptic('medium');
              triggerKeypadUpdate({ type: 'paste', text: quickSuggestion.code }, 'SUGGEST');
              onSelectSavedCard(quickSuggestion.code);
            }}
            className={`w-full min-h-[48px] rounded-[18px] px-3.5 py-2 border flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 ${
              quickSuggestion.source === 'gift'
                ? 'nn-membership-card focus-visible:ring-[#D4B274]'
                : 'nn-surface-midnight hover:border-[#A78BFA]/45 focus-visible:ring-[#A78BFA]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                  quickSuggestion.source === 'gift'
                    ? 'bg-[#D4B274]/16 border-[#D4B274]/45 text-[#9E7835] dark:text-[#E8C98F]'
                    : 'bg-[#8B5CF6]/14 border-[#A78BFA]/38 text-violet-700 dark:text-[#C4B5FD]'
                }`}
              >
                {quickSuggestion.source === 'gift' ? (
                  <Gift className="w-4 h-4" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-black text-slate-900 dark:text-[#F6F8FC] truncate">
                  {quickSuggestion.titleAr}
                </div>
                <div className="text-[10px] text-slate-600 dark:text-[#9AA3B5] truncate">
                  {quickSuggestion.subtitleAr}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                dir="ltr"
                className="font-mono text-xs font-black text-violet-700 dark:text-[#C4B5FD] tabular-nums"
              >
                {quickSuggestion.code}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-[#D4B274]/16 border border-[#D4B274]/30 text-[10px] font-extrabold text-[#9E7835] dark:text-[#E8C98F] whitespace-nowrap">
                تعبئة
              </span>
            </div>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Validation Error Alert */}
      <AnimatePresence>
        {showCardError && cardValidation.error && (
          <motion.div
            id="card-code-error"
            role="alert"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18 }}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-rose-500/12 border border-rose-500/40 text-xs font-bold text-rose-600 dark:text-rose-300 shadow-[0_0_20px_-8px_rgba(244,63,94,0.45)]"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{cardValidation.error}</span>
            </span>
            <button
              type="button"
              onClick={() => onSubmit()}
              className="text-[11px] underline decoration-dotted cursor-pointer shrink-0"
            >
              إعادة المحاولة
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
