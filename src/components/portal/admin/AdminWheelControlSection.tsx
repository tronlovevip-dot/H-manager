import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Layers,
  Loader2,
  Percent,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type { PackageItem } from '../../../types/hotspot';
import type {
  CardTierAttemptsRule,
  NitroGameStatsSummary,
  PrizeVoucherRecord,
  UsedVoucherRecord,
  WheelGovernanceConfig,
  WheelOddsMode,
  WheelPrizeOddsRule,
} from '../../../types/nitroFeatures';
import { fetchAdminNitroGameStats } from '../../../services/nitroCardsService';
import {
  applyUnifiedRateToSelectedPrizeTiers,
  buildDynamicCardTiersFromPortal,
  buildDynamicPrizeTiersFromPortal,
  clampNonNegativeInt,
  clampProbability,
  clampRevealThresholdPercent,
  DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  validateWheelGovernanceConfig,
} from '../../../utils/wheelControlLogic';

interface AdminWheelControlSectionProps {
  governance: WheelGovernanceConfig;
  packages: PackageItem[];
  usedVouchers: UsedVoucherRecord[];
  prizes: PrizeVoucherRecord[];
  onSaveGovernance: (next: WheelGovernanceConfig) => Promise<void>;
}

export function AdminWheelControlSection({
  governance,
  packages,
  usedVouchers,
  prizes,
  onSaveGovernance,
}: AdminWheelControlSectionProps) {
  const [gameEnabled, setGameEnabled] = useState<boolean>(
    governance.gameEnabled !== false
  );
  const [revealThresholdPercent, setRevealThresholdPercent] = useState<number>(
    clampRevealThresholdPercent(governance.revealThresholdPercent)
  );
  const [cardTierRules, setCardTierRules] = useState<CardTierAttemptsRule[]>(() =>
    buildDynamicCardTiersFromPortal({
      packages,
      usedVouchers,
      existingRules: governance.cardTierRules,
    })
  );
  const [oddsMode, setOddsMode] = useState<WheelOddsMode>(governance.oddsMode);
  const [unifiedRatePercent, setUnifiedRatePercent] = useState<number>(
    governance.unifiedRatePercent
  );
  const [selectedPrizeTierIds, setSelectedPrizeTierIds] = useState<string[]>(
    governance.selectedPrizeTierIds
  );
  const [prizeOddsRules, setPrizeOddsRules] = useState<WheelPrizeOddsRule[]>(() =>
    buildDynamicPrizeTiersFromPortal({
      prizes,
      packages,
      existingRules: governance.prizeOddsRules,
    })
  );

  const [nitroStats, setNitroStats] = useState<NitroGameStatsSummary | null>(null);
  const [isLoadingStats, setIsLoadingStats] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const refreshStats = useCallback(async () => {
    setIsLoadingStats(true);
    try {
      const summary = await fetchAdminNitroGameStats();
      setNitroStats(summary);
    } finally {
      setIsLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  // Merge new dynamic card tiers & prize tiers from live portal data when governance or catalog changes,
  // unless the admin currently has unsaved draft edits in progress.
  useEffect(() => {
    if (isDirty) return;
    setGameEnabled(governance.gameEnabled !== false);
    setRevealThresholdPercent(
      clampRevealThresholdPercent(governance.revealThresholdPercent)
    );
    setCardTierRules(
      buildDynamicCardTiersFromPortal({
        packages,
        usedVouchers,
        existingRules: governance.cardTierRules,
      })
    );
    const mergedPrizes = buildDynamicPrizeTiersFromPortal({
      prizes,
      packages,
      existingRules: governance.prizeOddsRules,
    });
    setPrizeOddsRules(mergedPrizes);
    setOddsMode(governance.oddsMode);
    setUnifiedRatePercent(governance.unifiedRatePercent);
    setSelectedPrizeTierIds(
      governance.selectedPrizeTierIds.length > 0
        ? governance.selectedPrizeTierIds
        : mergedPrizes[0]
        ? [mergedPrizes[0].tierId]
        : []
    );
  }, [governance, packages, usedVouchers, prizes, isDirty]);

  const validation = useMemo(
    () =>
      validateWheelGovernanceConfig({
        gameEnabled,
        revealThresholdPercent,
        cardTierRules,
        oddsMode,
        unifiedRatePercent,
        selectedPrizeTierIds,
        prizeOddsRules,
      }),
    [
      gameEnabled,
      revealThresholdPercent,
      cardTierRules,
      oddsMode,
      unifiedRatePercent,
      selectedPrizeTierIds,
      prizeOddsRules,
    ]
  );

  function handleToggleCardTier(tierId: string) {
    setFeedback(null);
    setIsDirty(true);
    setCardTierRules((prev) =>
      prev.map((r) => (r.tierId === tierId ? { ...r, enabled: !r.enabled } : r))
    );
  }

  function handleChangeCardAttempts(tierId: string, rawVal: string) {
    setFeedback(null);
    setIsDirty(true);
    const parsed = rawVal.trim() === '' ? 0 : Number(rawVal);
    const nextAttempts = clampNonNegativeInt(parsed, 50);
    setCardTierRules((prev) =>
      prev.map((r) =>
        r.tierId === tierId ? { ...r, initialAttempts: nextAttempts } : r
      )
    );
  }

  function handleTogglePrizeRuleEnabled(tierId: string) {
    setFeedback(null);
    setIsDirty(true);
    setPrizeOddsRules((prev) =>
      prev.map((r) => (r.tierId === tierId ? { ...r, enabled: !r.enabled } : r))
    );
  }

  function handleChangePrizeProbability(tierId: string, rawVal: string) {
    setFeedback(null);
    setIsDirty(true);
    const parsed = rawVal.trim() === '' ? 0 : Number(rawVal);
    const clamped = clampProbability(parsed);
    setPrizeOddsRules((prev) =>
      prev.map((r) =>
        r.tierId === tierId
          ? {
              ...r,
              probabilityPercent: clamped,
              enabled: clamped > 0 ? r.enabled : false,
            }
          : r
      )
    );
  }

  function handleToggleUnifiedSelection(tierId: string) {
    setFeedback(null);
    setIsDirty(true);
    setSelectedPrizeTierIds((prev) =>
      prev.includes(tierId)
        ? prev.filter((id) => id !== tierId)
        : [...prev, tierId]
    );
  }

  function handleApplyUnifiedRate() {
    setFeedback(null);
    setIsDirty(true);
    const res = applyUnifiedRateToSelectedPrizeTiers({
      prizeOddsRules,
      selectedTierIds: selectedPrizeTierIds,
      unifiedRatePercent,
    });
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: res.errorAr || 'تعذر تطبيق الاحتمال الموحد.',
      });
      return;
    }
    setPrizeOddsRules(res.nextRules);
    setFeedback({
      type: 'success',
      text: `تم تطبيق نسبة ${unifiedRatePercent}% على ${selectedPrizeTierIds.length} فئة محددة دون تغيير باقي الفئات.`,
    });
  }

  function handleResetDefaults() {
    setFeedback(null);
    setIsDirty(true);
    setGameEnabled(true);
    setRevealThresholdPercent(DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT);
    setCardTierRules(
      buildDynamicCardTiersFromPortal({
        packages,
        usedVouchers,
      })
    );
    const freshPrizes = buildDynamicPrizeTiersFromPortal({
      prizes,
      packages,
    });
    setPrizeOddsRules(freshPrizes);
    setOddsMode('CUSTOM');
    setUnifiedRatePercent(freshPrizes[0]?.probabilityPercent ?? 25);
    setSelectedPrizeTierIds(freshPrizes[0] ? [freshPrizes[0].tierId] : []);
  }

  async function handleSave() {
    setFeedback(null);
    if (!validation.valid) {
      setFeedback({
        type: 'error',
        text: validation.errorsAr[0] || 'يرجى تصحيح أخطاء الإعدادات قبل الحفظ.',
      });
      return;
    }
    setIsSaving(true);
    try {
      await onSaveGovernance({
        gameEnabled,
        revealThresholdPercent: clampRevealThresholdPercent(revealThresholdPercent),
        cardTierRules,
        oddsMode,
        unifiedRatePercent: clampProbability(unifiedRatePercent),
        selectedPrizeTierIds,
        prizeOddsRules,
        updatedByUid: governance.updatedByUid,
        updatedAtMillis: Date.now(),
      });
      setIsDirty(false);
      setFeedback({
        type: 'success',
        text: 'تم حفظ إعدادات لعبة بطائق نيترو ونقاط نيترو والاحتمالات على الخادم بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر حفظ إعدادات بطائق نيترو، حاول مجدداً.',
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="admin-wheel-control-section">
      {/* Live Odds & Game Governance Summary Bar */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/20 border border-violet-400/45 dark:border-[#C084FC]/45 flex items-center justify-center text-violet-700 dark:text-[#E9D5FF]">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                حوكمة لعبة بطائق نيترو ونقاط نيترو (التحقق عبر الخادم)
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                تضبط هذه اللوحة تشغيل اللعبة، نسبة الكشط المطلوبة، نقاط نيترو لكل فئة كرت، ونسب الفوز المعتمدة في الخادم.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="min-h-[38px] px-3 rounded-xl hud-action-tile text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>

        {/* Game Enable/Disable Toggle + Scratch Reveal Threshold % */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="rounded-2xl hud-subpanel p-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                  gameEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 border-rose-500/45 text-rose-700 dark:text-rose-300'
                }`}
              >
                <Power className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 dark:text-white">
                  تفعيل لعبة بطائق نيترو
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                  {gameEnabled
                    ? 'اللعبة مفعّلة ومتاحة لجميع المشتركين'
                    : 'اللعبة متوقفة مؤقتاً عند العملاء'}
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={gameEnabled}
              data-testid="nitro-game-enabled-switch"
              onClick={() => {
                setFeedback(null);
                setIsDirty(true);
                setGameEnabled((v) => !v);
              }}
              className={`min-h-[38px] px-3 rounded-xl text-[11px] font-black border cursor-pointer shrink-0 transition-colors ${
                gameEnabled
                  ? 'bg-emerald-500/18 border-emerald-500/50 text-emerald-700 dark:text-emerald-200'
                  : 'bg-rose-500/18 border-rose-500/50 text-rose-700 dark:text-rose-200'
              }`}
            >
              {gameEnabled ? 'مفعّلة' : 'معطّلة'}
            </button>
          </div>

          <div className="rounded-2xl hud-subpanel p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-black text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-[#00E5FF]" />
                <span>نسبة كشط البطاقة المطلوبة</span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT}
                  max={MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT}
                  step={1}
                  dir="ltr"
                  value={revealThresholdPercent}
                  onChange={(e) => {
                    setFeedback(null);
                    setIsDirty(true);
                    setRevealThresholdPercent(
                      clampRevealThresholdPercent(
                        e.target.value.trim() === ''
                          ? DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT
                          : Number(e.target.value)
                      )
                    );
                  }}
                  data-testid="nitro-reveal-threshold-input"
                  aria-label="نسبة كشط البطاقة المطلوبة"
                  className="w-16 h-8 rounded-lg hud-input-chassis px-2 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                />
                <span className="text-xs font-black text-sky-700 dark:text-[#00E5FF]">
                  %
                </span>
              </div>
            </div>
            <input
              type="range"
              min={MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT}
              max={MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT}
              step={1}
              value={revealThresholdPercent}
              onChange={(e) => {
                setFeedback(null);
                setIsDirty(true);
                setRevealThresholdPercent(Number(e.target.value));
              }}
              aria-label="شريط تحديد نسبة كشط البطاقة"
              className="w-full accent-sky-600 dark:accent-[#00E5FF] cursor-pointer"
            />
          </div>
        </div>

        {/* Win vs Loss Probability Meter */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-2xl hud-subpanel p-3">
            <div className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
              إجمالي احتمال الفوز المفعّل
            </div>
            <div
              data-testid="wheel-total-win-probability"
              className={`text-lg font-black font-mono tabular-nums mt-0.5 ${
                validation.totalWinProbability > 100
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {validation.totalWinProbability}%
            </div>
          </div>
          <div className="rounded-2xl hud-subpanel p-3">
            <div className="text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
              احتمال «حظ أوفر» التلقائي
            </div>
            <div
              data-testid="wheel-lose-probability"
              className="text-lg font-black font-mono tabular-nums text-violet-700 dark:text-[#C4B5FD] mt-0.5"
            >
              {validation.loseProbability}%
            </div>
          </div>
        </div>

        <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden flex">
          <div
            className={`h-full transition-all duration-300 ${
              validation.totalWinProbability > 100
                ? 'bg-rose-500'
                : 'bg-gradient-to-l from-emerald-500 via-sky-500 to-violet-500'
            }`}
            style={{ width: `${Math.min(100, validation.totalWinProbability)}%` }}
          />
        </div>
      </section>

      {/* Section 1: Card Tier First-Login Attempts Table */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                أولاً: عدد نقاط نيترو الممنوحة حسب فئة الكرت
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                تُجلب الفئات تلقائياً من باقات النظام والكروت المسجلة وتُمنح عند أول دخول ناجح لكل كرت.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-xl hud-subpanel text-[11px] font-black font-mono text-sky-700 dark:text-[#00E5FF] tabular-nums shrink-0">
            {cardTierRules.length} فئات
          </span>
        </div>

        <div className="space-y-2">
          {cardTierRules.map((tier) => (
            <div
              key={tier.tierId}
              data-testid={`wheel-card-tier-${tier.tierId}`}
              className={`rounded-2xl hud-subpanel p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-opacity ${
                tier.enabled ? 'opacity-100' : 'opacity-65'
              }`}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                    {tier.label}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                  السعة المرجعية: <span className="font-bold">{tier.sizeLabel}</span>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  <span>نقاط نيترو:</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={1}
                    value={tier.initialAttempts}
                    onChange={(e) =>
                      handleChangeCardAttempts(tier.tierId, e.target.value)
                    }
                    data-testid={`wheel-tier-attempts-input-${tier.tierId}`}
                    className="w-16 min-h-[38px] rounded-xl hud-input-chassis px-2 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                  />
                </label>

                <button
                  type="button"
                  role="switch"
                  aria-checked={tier.enabled}
                  onClick={() => handleToggleCardTier(tier.tierId)}
                  data-testid={`wheel-tier-toggle-${tier.tierId}`}
                  className={`min-h-[38px] px-3 rounded-xl text-[11px] font-extrabold border cursor-pointer transition-colors ${
                    tier.enabled
                      ? 'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.12] text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tier.enabled ? 'مفعّل' : 'معطّل'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 2: Prize Odds Control (CUSTOM vs UNIFIED) */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-violet-600 dark:text-[#C084FC] shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                ثانياً: التحكم باحتمالات الفوز وفئات الجوائز
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                اختر بين تحديد احتمال مستقل لكل جائزة، أو تطبيق احتمال موحد على الفئات التي تحددها فقط.
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="وضع احتساب احتمالات الجوائز"
            className="inline-flex rounded-xl hud-subpanel p-1 gap-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={oddsMode === 'CUSTOM'}
              data-testid="wheel-odds-mode-custom"
              onClick={() => {
                setFeedback(null);
                setIsDirty(true);
                setOddsMode('CUSTOM');
              }}
              className={`min-h-[38px] px-3 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                oddsMode === 'CUSTOM'
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              احتمالات مخصصة
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={oddsMode === 'UNIFIED'}
              data-testid="wheel-odds-mode-unified"
              onClick={() => {
                setFeedback(null);
                setIsDirty(true);
                setOddsMode('UNIFIED');
              }}
              className={`min-h-[38px] px-3 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                oddsMode === 'UNIFIED'
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              احتمال موحد للمحدد
            </button>
          </div>
        </div>

        {/* Unified Controls Toolbar when in UNIFIED mode */}
        {oddsMode === 'UNIFIED' && (
          <div
            data-testid="wheel-unified-controls"
            className="rounded-2xl bg-sky-500/10 dark:bg-[#00E5FF]/[0.08] border border-sky-500/35 dark:border-[#00E5FF]/35 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  تحديد نسبة موحدة ({selectedPrizeTierIds.length} فئة محددة):
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.5}
                    value={unifiedRatePercent}
                    onChange={(e) => {
                      setIsDirty(true);
                      setUnifiedRatePercent(
                        clampProbability(
                          e.target.value.trim() === '' ? 0 : Number(e.target.value)
                        )
                      );
                    }}
                    data-testid="wheel-unified-rate-input"
                    className="w-24 min-h-[40px] rounded-xl hud-input-chassis px-3 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                  />
                </div>
                <span className="text-xs font-black text-sky-700 dark:text-[#00E5FF]">%</span>
                <button
                  type="button"
                  onClick={handleApplyUnifiedRate}
                  data-testid="wheel-apply-unified-btn"
                  className="min-h-[40px] px-3.5 rounded-xl hud-cta-primary text-xs font-extrabold cursor-pointer whitespace-nowrap"
                >
                  تطبيق على المحدد
                </button>
              </div>
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
              حدد فئة واحدة أو أكثر بالأسفل، ثم اضغط «تطبيق على المحدد» لتعديل احتمالها فقط دون المساس ببقية الفئات.
            </p>
          </div>
        )}

        {/* Prize Tiers List */}
        <div className="space-y-2">
          {prizeOddsRules.map((rule) => {
            const isSelectedForUnified = selectedPrizeTierIds.includes(rule.tierId);
            return (
              <div
                key={rule.tierId}
                data-testid={`wheel-prize-rule-${rule.tierId}`}
                className={`rounded-2xl hud-subpanel p-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 transition-all ${
                  oddsMode === 'UNIFIED' && isSelectedForUnified
                    ? 'border-sky-500/50 dark:border-[#00E5FF]/50 bg-sky-500/[0.06] dark:bg-[#00E5FF]/[0.06]'
                    : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {oddsMode === 'UNIFIED' && (
                    <input
                      type="checkbox"
                      checked={isSelectedForUnified}
                      onChange={() => handleToggleUnifiedSelection(rule.tierId)}
                      aria-label={`تحديد ${rule.prizeProfile}`}
                      data-testid={`wheel-prize-select-${rule.tierId}`}
                      className="w-4 h-4 accent-sky-600 rounded cursor-pointer shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                      {rule.prizeProfile}
                    </div>
                    <div className="text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
                      {rule.enabled && rule.probabilityPercent > 0
                        ? `مفعّلة باحتمال ${rule.probabilityPercent}%`
                        : 'معطّلة حالياً (0%)'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={rule.probabilityPercent}
                      disabled={oddsMode === 'UNIFIED'}
                      onChange={(e) =>
                        handleChangePrizeProbability(rule.tierId, e.target.value)
                      }
                      data-testid={`wheel-prize-prob-input-${rule.tierId}`}
                      className="w-20 min-h-[38px] rounded-xl hud-input-chassis px-2 text-center font-mono text-xs font-black text-slate-900 dark:text-white disabled:opacity-60"
                    />
                    <span className="text-xs font-black text-slate-600 dark:text-[#9CA8C7]">
                      %
                    </span>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    onClick={() => handleTogglePrizeRuleEnabled(rule.tierId)}
                    data-testid={`wheel-prize-toggle-${rule.tierId}`}
                    className={`min-h-[38px] px-3 rounded-xl text-[11px] font-extrabold border cursor-pointer transition-colors ${
                      rule.enabled
                        ? 'bg-violet-500/15 dark:bg-[#8B5CF6]/25 border-violet-500/45 dark:border-[#C084FC]/50 text-violet-800 dark:text-[#E9D5FF]'
                        : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.12] text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {rule.enabled ? 'مفعّلة' : 'معطّلة'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Validation Errors */}
        {!validation.valid && (
          <div
            data-testid="wheel-governance-validation-errors"
            className="rounded-2xl bg-rose-500/12 dark:bg-rose-500/18 border border-rose-500/40 px-3.5 py-2.5 space-y-1 text-xs font-bold text-rose-700 dark:text-rose-200"
          >
            {validation.errorsAr.map((err, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{err}</span>
              </div>
            ))}
          </div>
        )}

        {feedback && (
          <div
            data-testid="wheel-governance-feedback"
            className={`rounded-2xl border px-3.5 py-2.5 text-xs font-extrabold flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/18 border-emerald-500/45 text-emerald-700 dark:text-emerald-200'
                : 'bg-rose-500/12 dark:bg-rose-500/18 border-rose-500/45 text-rose-700 dark:text-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <button
          type="button"
          disabled={isSaving || !validation.valid}
          onClick={() => void handleSave()}
          data-testid="wheel-governance-save-btn"
          className="w-full min-h-[48px] rounded-2xl hud-cta-primary text-xs sm:text-sm font-black inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
        >
          {isSaving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جاري الحفظ والمزامنة...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>حفظ إعدادات بطائق نيترو</span>
            </>
          )}
        </button>
      </section>

      {/* Section 3: Live «بطائق نيترو» Participations & Stats */}
      <section
        data-testid="admin-nitro-participations-section"
        className="rounded-[22px] hud-glass-panel p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-600 dark:text-[#00E5FF] shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                ثالثاً: إحصائيات ومشاركات بطائق نيترو
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                مراقبة حية للمجموعات المنشأة والبطائق المكشوفة وطلبات الانتظار
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isLoadingStats}
            onClick={() => void refreshStats()}
            className="min-h-[34px] px-2.5 rounded-xl hud-action-tile text-[11px] font-bold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isLoadingStats ? 'animate-spin' : ''}`}
            />
            <span>تحديث</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">المجموعات</div>
            <div className="text-sm font-black font-mono text-slate-900 dark:text-white tabular-nums">
              {nitroStats?.totalRounds ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">البطائق المكشوفة</div>
            <div className="text-sm font-black font-mono text-sky-700 dark:text-[#00E5FF] tabular-nums">
              {nitroStats?.totalRevealedCards ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">حالات الفوز</div>
            <div className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
              {nitroStats?.totalWins ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">حظ أوفر</div>
            <div className="text-sm font-black font-mono text-violet-700 dark:text-[#C4B5FD] tabular-nums">
              {nitroStats?.totalLosses ?? 0}
            </div>
          </div>
          <div className="rounded-xl hud-subpanel p-2.5 col-span-2 sm:col-span-1">
            <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">بانتظار المخزون</div>
            <div className="text-sm font-black font-mono text-amber-700 dark:text-amber-300 tabular-nums">
              {nitroStats?.pendingBackorders ?? 0}
            </div>
          </div>
        </div>

        {nitroStats && nitroStats.recentParticipations.length > 0 ? (
          <div className="space-y-1.5 max-h-60 overflow-y-auto pt-1">
            {nitroStats.recentParticipations.slice(0, 15).map((rec) => (
              <div
                key={rec.cardId}
                className="rounded-xl hud-subpanel px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 dark:text-white truncate">
                    {rec.outcome === 'WIN'
                      ? `فوز: ${rec.prizeProfile || 'جائزة نيترو'}`
                      : rec.outcome === 'PENDING_STOCK'
                      ? `فوز معلق: ${rec.prizeProfile || 'جائزة نيترو'}`
                      : 'حظ أوفر'}
                  </div>
                  <div dir="ltr" className="text-[10px] font-mono text-slate-500 dark:text-[#9CA8C7] truncate text-right">
                    UID: {rec.uid} · Card #{rec.cardIndex + 1}
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-black shrink-0 ${
                    rec.outcome === 'WIN'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : rec.outcome === 'PENDING_STOCK'
                      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {rec.outcome === 'WIN'
                    ? 'تم التسليم'
                    : rec.outcome === 'PENDING_STOCK'
                    ? 'بانتظار المخزون'
                    : 'خسارة'}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500 dark:text-[#9CA8C7] text-center py-2">
            لا توجد مشاركات كشط مسجلة في السجل الحديث بعد.
          </p>
        )}
      </section>
    </div>
  );
}
