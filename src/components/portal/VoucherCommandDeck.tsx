import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowBigUp,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Delete,
  Fingerprint,
  Gift,
  Hash,
  History,
  Keyboard,
  Loader2,
  Power,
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
  onSelectSavedCard: (username: string) => void;
  onRemoveSavedCard: (username: string) => void;
  onOpenQrScanner: () => void;
  onSubmit: (e?: FormEvent) => void;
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
  onSelectSavedCard,
  onRemoveSavedCard,
  onOpenQrScanner,
  onSubmit,
}: VoucherCommandDeckProps) {
  const [showHistoryTray, setShowHistoryTray] = useState(false);
  const [historyOpenedAtMillis, setHistoryOpenedAtMillis] = useState<number>(() =>
    Date.now()
  );
  const [keypadExpanded, setKeypadExpanded] = useState(true);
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
      ? 'border-rose-500/75 shadow-[0_0_26px_-8px_rgba(244,63,94,0.55)]'
      : glowState === 'valid'
      ? 'border-[#C084FC]/80 shadow-[0_0_30px_-10px_rgba(168,85,247,0.65)]'
      : glowState === 'typing' || glowState === 'focused'
      ? 'border-[#A855F7]/55'
      : 'border-[#A78BFA]/25';

  const ignitionClass =
    ignitionState.mode === 'igniting'
      ? 'hud-ignition-engaging'
      : ignitionState.mode === 'armed'
      ? 'hud-ignition-armed'
      : ignitionState.mode === 'charging'
      ? 'hud-ignition-charging'
      : ignitionState.mode === 'fault'
      ? 'hud-ignition-fault'
      : 'hud-ignition-standby';

  return (
    <div className="space-y-2.5" data-testid="voucher-command-deck">
      {/* Unified Form Container: 10% Black Transparency + 15px Blur housing Slots, Keypad & +20% Soft-Square Fingerprint Button */}
      <div
        data-testid="voucher-unified-form"
        data-glow-state={glowState}
        className={`hud-unified-command-form rounded-[24px] p-3 space-y-2.5 overflow-hidden ${
          isShaking ? 'animate-shake ' : ''
        }${unifiedBorderClass}`}
      >
        {/* Top Specular Hairline */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-8 top-0 h-px transition-opacity duration-200 ${
            glowState === 'idle' ? 'opacity-50' : 'opacity-100'
          } ${
            glowState === 'error'
              ? 'bg-gradient-to-r from-transparent via-rose-500 to-transparent'
              : 'hud-top-hairline'
          }`}
        />

        {/* Upper Section inside Unified Form: Frameless Soft-Square Fingerprint Trigger + Segmented Digital Slots */}
        <div className="flex items-center gap-3">
          {/* NITRO IGNITION TRIGGER (Frameless inside unified form: +20% Larger Soft-Square Fingerprint Unit) */}
          <motion.button
            type="submit"
            disabled={isConnecting}
            whileTap={{ scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 460, damping: 24 }}
            aria-label={
              isConnecting ? 'جاري التحقق وتسجيل الدخول' : 'تسجيل الدخول بالبصمة'
            }
            data-testid="fingerprint-login-btn"
            data-ignition-mode={ignitionState.mode}
            className="group relative bg-transparent border-0 shadow-none px-1.5 py-1 flex flex-col items-center justify-center gap-2 shrink-0 cursor-pointer disabled:cursor-wait focus-visible:outline-none"
          >
            {/* Central Biometric + Power Ignition Soft-Square Core (+20% Larger Squircle) */}
            <div className="relative flex items-center justify-center">
              {(ignitionState.isReady || ignitionState.mode === 'igniting') && (
                <span
                  aria-hidden="true"
                  className="animate-sonar-ring pointer-events-none absolute -inset-1.5 rounded-[24px] border border-[#E879F9]/65"
                />
              )}

              {/* Soft-Square Fingerprint Button (74x74px mobile, 82x82px desktop) */}
              <span
                aria-hidden="true"
                className={`hud-ignition-trigger ${ignitionClass} relative w-[74px] h-[74px] sm:w-[82px] sm:h-[82px] rounded-[22px] flex items-center justify-center overflow-hidden transition-all duration-300`}
              >
                {/* Top Specular Hairline */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-0 h-px hud-top-hairline"
                />

                {/* Biometric Laser Scan Line */}
                <span
                  className={`animate-bio-scan absolute inset-x-2 h-[2px] rounded-full ${
                    ignitionState.isReady
                      ? 'bg-[#F0ABFC] shadow-[0_0_10px_#F0ABFC]'
                      : 'bg-[#A855F7]/55'
                  }`}
                />

                {isConnecting ? (
                  <Loader2
                    className={`relative z-10 w-8 h-8 animate-spin ${
                      ignitionState.isReady
                        ? 'text-white'
                        : 'text-violet-700 dark:text-white'
                    }`}
                  />
                ) : (
                  <div className="relative z-10 flex items-center justify-center">
                    <Fingerprint
                      className={`w-9 h-9 sm:w-10 sm:h-10 transition-transform duration-200 group-hover:scale-110 ${
                        ignitionState.isReady
                          ? 'text-white drop-shadow-[0_0_12px_rgba(233,213,255,0.95)]'
                          : 'text-violet-700 dark:text-[#C4B5FD]/85'
                      }`}
                    />
                    <Power
                      className={`w-3.5 h-3.5 absolute -bottom-1 -right-1 rounded-full bg-white dark:bg-[#090D1E] p-[1.5px] shadow-sm ${
                        ignitionState.isReady
                          ? 'text-emerald-600 dark:text-emerald-300'
                          : 'text-slate-500 dark:text-[#94A3B8]'
                      }`}
                    />
                  </div>
                )}
              </span>
            </div>

            {/* Label directly beneath the soft-square button */}
            <span
              className={`text-[11px] sm:text-xs font-black leading-none whitespace-nowrap transition-colors ${
                ignitionState.isReady
                  ? 'text-violet-700 dark:text-white dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.65)]'
                  : 'text-slate-700 dark:text-[#CBD5E1]'
              }`}
            >
              {ignitionState.labelAr}
            </span>
          </motion.button>

          {/* Segmented Digital Slots Area directly integrated inside Unified Form */}
          <div className="flex-1 min-w-0 py-0.5 flex flex-col justify-between gap-2">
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

            {/* Header Bar: Status Label + Uniform Action Icon Buttons (QR, Keyboard, History, Clear) */}
            <div className="relative z-10 flex items-center justify-between gap-1 sm:gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-extrabold text-violet-800 dark:text-[#E9D5FF] whitespace-nowrap min-w-0">
                {showCardSuccess && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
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

              <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                {cardInput.length > 0 && (
                  <button
                    type="button"
                    onClick={() => triggerKeypadUpdate({ type: 'clear' }, 'CLR')}
                    aria-label="تصفير الكرت"
                    title="تصفير الكرت"
                    data-testid="tactical-key-clear"
                    className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-500/12 dark:bg-rose-500/15 border border-rose-500/35 dark:border-rose-400/40 text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 dark:hover:text-white flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                  >
                    <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>
                )}

                {/* QR Scanner Icon Button */}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => {
                    AndroidBridge.haptic('medium');
                    if (window.AndroidBridge?.openQrScanner) {
                      window.AndroidBridge.openQrScanner();
                      return;
                    }
                    onOpenQrScanner();
                  }}
                  aria-label="مسح رمز QR"
                  title="مسح رمز QR"
                  data-testid="open-qr-scanner-btn"
                  className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-sky-500/12 dark:bg-[#3B82F6]/18 border border-sky-500/40 dark:border-[#60A5FA]/50 text-sky-700 dark:text-[#93C5FD] hover:bg-sky-500/20 dark:hover:text-white dark:hover:border-[#60A5FA] shadow-[0_4px_12px_-4px_rgba(2,132,199,0.28)] dark:shadow-[0_0_14px_-4px_rgba(96,165,250,0.55)] flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
                >
                  <QrCode className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl border flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC] ${
                    keypadExpanded
                      ? 'bg-violet-500/16 dark:bg-[#8B5CF6]/25 border-violet-500/50 dark:border-[#C084FC]/65 text-violet-700 dark:text-[#E9D5FF] shadow-[0_4px_12px_-4px_rgba(109,40,217,0.28)] dark:shadow-[0_0_14px_-4px_rgba(168,85,247,0.65)]'
                      : 'bg-slate-100 dark:bg-white/[0.05] border-indigo-500/18 dark:border-white/[0.12] text-slate-600 dark:text-[#9CA8C7] hover:text-slate-950 dark:hover:text-white hover:border-violet-500/45 dark:hover:border-[#A78BFA]/45'
                  }`}
                >
                  <Keyboard className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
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
                    setShowHistoryTray((prev) => !prev);
                  }}
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center border cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC] ${
                    showHistoryTray
                      ? 'bg-violet-500/18 dark:bg-[#8B5CF6]/28 text-violet-700 dark:text-[#E9D5FF] border-violet-500/55 dark:border-[#C084FC]/65 shadow-[0_4px_12px_-4px_rgba(109,40,217,0.28)] dark:shadow-[0_0_14px_-4px_rgba(168,85,247,0.65)]'
                      : 'bg-slate-100 dark:bg-white/[0.05] border-indigo-500/18 dark:border-white/[0.12] text-slate-600 dark:text-[#CBD5E1] hover:border-violet-500/45 dark:hover:border-[#A78BFA]/45 hover:text-violet-700 dark:hover:text-[#E9D5FF]'
                  }`}
                >
                  <History className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            {/* Segmented Digital Slots Row */}
            <div
              dir="ltr"
              role="group"
              aria-label="خانات رقم الكرت الرقمية"
              data-testid="segmented-voucher-slots"
              onClick={() => {
                if (!keypadExpanded) setKeypadExpanded(true);
              }}
              className="relative z-10 grid gap-1 sm:gap-1.5 items-center cursor-pointer select-none"
              style={{
                gridTemplateColumns: `repeat(${slots.length}, minmax(0, 1fr))`,
              }}
            >
              {slots.map((slot) => {
                const slotClass = slot.isFilled
                  ? 'hud-digital-slot-filled text-violet-900 dark:text-white'
                  : slot.isCursor
                  ? 'hud-digital-slot-cursor text-sky-700 dark:text-[#93C5FD]'
                  : 'text-slate-400 dark:text-[#475569]';

                return (
                  <div
                    key={`${slot.index}-${slot.isPulsing ? pulseNonce : 'idle'}`}
                    data-testid={`voucher-slot-${slot.index}`}
                    data-filled={slot.isFilled}
                    className={`hud-digital-slot ${slotClass} ${
                      slot.isPulsing ? 'hud-digital-slot-pulse' : ''
                    } h-10 sm:h-11 rounded-xl flex flex-col items-center justify-center font-mono font-black text-sm sm:text-base tabular-nums`}
                  >
                    {slot.isFilled ? (
                      <span className="dark:drop-shadow-[0_0_8px_rgba(233,213,255,0.75)]">
                        {slot.char}
                      </span>
                    ) : slot.isCursor ? (
                      <span
                        aria-hidden="true"
                        className="hud-slot-cursor-bar w-2.5 h-0.5 rounded-full bg-sky-600 dark:bg-[#60A5FA] shadow-[0_0_8px_rgba(2,132,199,0.65)] dark:shadow-[0_0_8px_#60A5FA]"
                      />
                    ) : (
                      <span aria-hidden="true" className="text-[11px] opacity-55 dark:opacity-35">
                        ·
                      </span>
                    )}

                    {/* Bottom Slot Index LED Dot */}
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 w-1 h-1 rounded-full transition-all ${
                        slot.isFilled
                          ? 'bg-violet-600 dark:bg-[#C084FC] shadow-[0_0_6px_rgba(109,40,217,0.65)] dark:shadow-[0_0_6px_#C084FC]'
                          : slot.isCursor
                          ? 'bg-sky-600 dark:bg-[#60A5FA]'
                          : 'bg-slate-300 dark:bg-white/[0.12]'
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Bottom Slot Telemetry Caption + Relocated Compact Mode Switch (ABC <-> 123) */}
            <div className="relative z-10 flex items-center justify-between gap-1.5 text-[9.5px] font-mono text-slate-600 dark:text-[#9CA8C7]">
              <span className="truncate min-w-0">
                {cardInput.length === 0
                  ? 'اضغط أو الصق'
                  : `${cardInput.length} خانات · ${ignitionState.subLabelAr}`}
              </span>
              <div className="flex items-center gap-2 shrink-0">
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
                    className={`h-[26px] px-2.5 rounded-lg border inline-flex items-center gap-1 text-[10px] font-extrabold cursor-pointer select-none whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#C084FC] ${
                      keypadMode === 'letters'
                        ? 'bg-violet-500/18 dark:bg-[#8B5CF6]/28 border-violet-500/55 dark:border-[#C084FC]/65 text-violet-800 dark:text-[#E9D5FF]'
                        : 'bg-slate-100/90 dark:bg-white/[0.06] border-indigo-500/20 dark:border-white/[0.12] text-violet-700 dark:text-[#C4B5FD] hover:border-violet-500/45'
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
                <span dir="ltr" className="text-violet-700 dark:text-[#C4B5FD] font-bold tabular-nums shrink-0">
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
              data-keypad-mode={keypadMode}
              data-letter-case={letterCase}
              className="pt-1.5 border-t border-indigo-500/15 dark:border-white/[0.08]"
            >
              {keypadMode === 'numbers' ? (
                <div className="space-y-1" data-testid="tactical-numbers-pad">
                  {/* Compact Tactile 6x2 Matrix: Row 1 (1-5 + Paste), Row 2 (6-0 + Backspace) */}
                  <div
                    dir="ltr"
                    className="grid grid-cols-6 gap-1 select-none"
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
                          className={`hud-keypad-key h-[35px] sm:h-[37px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span className="dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]">
                            {digit}
                          </span>
                        </button>
                      );
                    })}

                    {/* Row 1 Action: Quick Paste */}
                    <button
                      type="button"
                      onClick={() => void handleQuickPaste()}
                      data-testid="tactical-key-paste"
                      title="لصق سريع من الحافظة"
                      className="hud-keypad-key h-[35px] sm:h-[37px] rounded-lg flex items-center justify-center gap-1 text-[10.5px] font-extrabold text-sky-700 dark:text-[#93C5FD] hover:text-sky-900 dark:hover:text-white cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
                    >
                      <ClipboardPaste className="w-3 h-3 text-sky-600 dark:text-[#60A5FA] shrink-0" />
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
                          className={`hud-keypad-key h-[35px] sm:h-[37px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black tabular-nums cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span className="dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]">
                            {digit}
                          </span>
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
                      className="hud-keypad-key h-[35px] sm:h-[37px] rounded-lg flex items-center justify-center gap-1 text-[10.5px] font-extrabold text-rose-600 dark:text-rose-300 disabled:opacity-40 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <Delete className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>مسح</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  dir="ltr"
                  className="space-y-1 select-none"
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
                          className={`hud-keypad-key h-[33px] sm:h-[35px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span className="dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]">
                            {ch}
                          </span>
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
                          className={`hud-keypad-key h-[33px] sm:h-[35px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                            isJustPressed ? 'hud-digital-slot-pulse' : ''
                          }`}
                        >
                          <span className="dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]">
                            {ch}
                          </span>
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
                      className={`hud-keypad-key min-w-[38px] sm:min-w-[42px] h-[33px] sm:h-[35px] rounded-lg flex items-center justify-center cursor-pointer transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                        letterCase === 'upper'
                          ? 'border-violet-500/75 dark:border-[#C084FC]/80 bg-violet-500/20 dark:bg-[#8B5CF6]/30 text-violet-800 dark:text-white shadow-[0_0_12px_-3px_rgba(168,85,247,0.65)]'
                          : 'text-slate-600 dark:text-[#9CA8C7]'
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
                            className={`hud-keypad-key h-[33px] sm:h-[35px] rounded-lg flex items-center justify-center font-mono text-xs sm:text-sm font-black cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:focus-visible:ring-[#00E5FF] ${
                              isJustPressed ? 'hud-digital-slot-pulse' : ''
                            }`}
                          >
                            <span className="dark:drop-shadow-[0_0_8px_rgba(192,132,252,0.55)]">
                              {ch}
                            </span>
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
                      className="hud-keypad-key min-w-[38px] sm:min-w-[42px] h-[33px] sm:h-[35px] rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-300 disabled:opacity-40 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                    >
                      <Delete className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                    </button>
                  </div>

                  {/* Slim Paste Action Strip (no duplicate mode or case buttons) */}
                  <button
                    type="button"
                    onClick={() => void handleQuickPaste()}
                    data-testid="tactical-key-paste"
                    title="لصق سريع من الحافظة"
                    className="hud-keypad-key w-full h-[30px] sm:h-[32px] rounded-lg flex items-center justify-center gap-1.5 text-[10.5px] font-extrabold text-sky-700 dark:text-[#93C5FD] hover:text-sky-900 dark:hover:text-white cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-sky-600 dark:text-[#60A5FA] shrink-0" />
                    <span dir="rtl">لصق سريع</span>
                  </button>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Saved Vouchers HUD Drawer */}
      <AnimatePresence initial={false}>
        {showHistoryTray && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            data-testid="recent-vouchers-tray"
            className="rounded-2xl hud-glass-panel p-3.5 space-y-2.5 overflow-hidden"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-6 top-0 h-px hud-top-hairline"
            />
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-[#CBD5E1]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="truncate">الكروت الأخيرة المحفوظة</span>
                {recentVoucherItems.length > 0 && (
                  <span
                    data-testid="recent-vouchers-count"
                    dir="ltr"
                    className="px-1.5 py-0.5 rounded-md bg-violet-500/12 dark:bg-[#8B5CF6]/20 border border-violet-500/25 dark:border-[#C084FC]/35 text-[10px] font-mono font-bold text-violet-700 dark:text-[#E9D5FF] shrink-0"
                  >
                    {recentVoucherItems.length} / {MAX_RECENT_VOUCHERS}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowHistoryTray(false)}
                className="text-violet-700 dark:text-[#C4B5FD] px-2.5 py-1 rounded-lg hover:bg-violet-500/10 dark:hover:bg-white/10 cursor-pointer transition-colors shrink-0"
              >
                إغلاق
              </button>
            </div>

            {recentVoucherItems.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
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
                      ? 'bg-emerald-500/12 dark:bg-emerald-400/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                      : item.statusTone === 'exhausted'
                      ? 'bg-rose-500/12 dark:bg-rose-400/15 border-rose-500/35 text-rose-700 dark:text-rose-300'
                      : 'bg-amber-500/12 dark:bg-amber-400/15 border-amber-500/35 text-amber-700 dark:text-amber-300';

                  return (
                    <div
                      key={item.card.username}
                      data-testid={`recent-voucher-item-${item.rank}`}
                      className="flex items-center rounded-xl hud-action-tile overflow-hidden border border-indigo-500/20 dark:border-[#A78BFA]/28"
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
                        className="flex-1 min-w-0 min-h-[46px] px-2.5 py-1.5 flex items-center gap-2.5 text-right cursor-pointer hover:bg-violet-500/[0.06] dark:hover:bg-white/[0.04] transition-colors"
                      >
                        {/* Rank number badge (1 = latest saved voucher) */}
                        <span
                          aria-label={`الترتيب ${item.rank}`}
                          data-testid={`recent-voucher-rank-${item.rank}`}
                          dir="ltr"
                          className={`w-6 h-6 rounded-lg border text-[11px] font-mono font-black flex items-center justify-center shrink-0 tabular-nums ${
                            item.rank === 1
                              ? 'bg-violet-600 dark:bg-[#8B5CF6] border-violet-400/70 text-white shadow-[0_0_10px_-2px_rgba(139,92,246,0.6)]'
                              : 'bg-slate-100/90 dark:bg-white/[0.06] border-indigo-500/20 dark:border-white/[0.12] text-slate-700 dark:text-[#CBD5E1]'
                          }`}
                        >
                          {item.rank}
                        </span>

                        {/* Code + relative time + optional status */}
                        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span
                              dir="ltr"
                              className="text-xs font-mono font-extrabold text-slate-900 dark:text-slate-100 truncate tabular-nums"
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
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-[#9CA8C7] leading-none"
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
                        className="w-9 self-stretch flex items-center justify-center text-slate-400 hover:text-rose-500 border-r border-slate-200/60 dark:border-white/10 cursor-pointer shrink-0 transition-colors"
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
            className={`w-full min-h-[46px] rounded-[18px] px-3.5 py-2 border flex items-center justify-between gap-2.5 text-right cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 ${
              quickSuggestion.source === 'gift'
                ? 'bg-gradient-to-l from-amber-500/12 via-violet-500/10 to-sky-500/10 dark:from-amber-400/14 dark:via-[#8B5CF6]/14 dark:to-[#00E5FF]/10 border-amber-500/40 dark:border-amber-400/45 hover:border-amber-500/65 focus-visible:ring-amber-400'
                : 'hud-subpanel border-indigo-500/20 dark:border-white/[0.10] hover:border-violet-500/45 dark:hover:border-[#00E5FF]/45 focus-visible:ring-sky-500 dark:focus-visible:ring-[#00E5FF]'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                  quickSuggestion.source === 'gift'
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-600 dark:text-amber-300'
                    : 'bg-sky-500/12 dark:bg-[#00E5FF]/14 border-sky-500/35 dark:border-[#00E5FF]/40 text-sky-700 dark:text-[#00E5FF]'
                }`}
              >
                {quickSuggestion.source === 'gift' ? (
                  <Gift className="w-4 h-4" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-black text-slate-900 dark:text-white truncate">
                  {quickSuggestion.titleAr}
                </div>
                <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7] truncate">
                  {quickSuggestion.subtitleAr}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                dir="ltr"
                className="font-mono text-xs font-black text-violet-800 dark:text-[#00E5FF] tabular-nums"
              >
                {quickSuggestion.code}
              </span>
              <span className="px-2 py-1 rounded-lg bg-violet-600/15 dark:bg-white/[0.08] text-[10px] font-extrabold text-violet-800 dark:text-white whitespace-nowrap">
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
