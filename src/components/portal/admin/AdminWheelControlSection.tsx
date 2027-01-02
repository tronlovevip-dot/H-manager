import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Layers,
  Loader2,
  Pencil,
  Percent,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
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
  countAvailableGamePrizesByProfile,
  createCustomCardTierRule,
  createCustomPrizeOddsRule,
  DEFAULT_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  isSpeedProfileOrNonPackageTier,
  MAX_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  MIN_SCRATCH_REVEAL_THRESHOLD_PERCENT,
  parseArabicPackageBytes,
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
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [editingTierLabel, setEditingTierLabel] = useState('');
  const [editingTierSize, setEditingTierSize] = useState('');
  const [tierFormFeedback, setTierFormFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showAddTierForm, setShowAddTierForm] = useState(false);
  const [newTierLabel, setNewTierLabel] = useState('');
  const [newTierSize, setNewTierSize] = useState('');
  const [newTierTime, setNewTierTime] = useState('');
  const [newTierAttempts, setNewTierAttempts] = useState('1');
  const [editingPrizeId, setEditingPrizeId] = useState<string | null>(null);
  const [editingPrizeProfile, setEditingPrizeProfile] = useState('');
  const [showAddPrizeForm, setShowAddPrizeForm] = useState(false);
  const [newPrizeProfile, setNewPrizeProfile] = useState('');
  const [newPrizeProb, setNewPrizeProb] = useState('0');
  const [prizeFormFeedback, setPrizeFormFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const availableGameStockByProfile = useMemo(
    () => countAvailableGamePrizesByProfile(prizes),
    [prizes]
  );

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

  function handleStartEditTier(tier: CardTierAttemptsRule) {
    setTierFormFeedback(null);
    setEditingTierId(tier.tierId);
    setEditingTierLabel(tier.label);
    setEditingTierSize(tier.sizeLabel === 'غير محدد' ? '' : tier.sizeLabel);
  }

  function handleCancelEditTier() {
    setEditingTierId(null);
    setEditingTierLabel('');
    setEditingTierSize('');
    setTierFormFeedback(null);
  }

  function handleSaveEditTier(tierId: string) {
    const cleanLabel = editingTierLabel.trim().replace(/\s+/g, ' ');
    if (cleanLabel.length < 2) {
      setTierFormFeedback({
        type: 'error',
        text: 'يرجى إدخال اسم واضح لفئة الكرت (حرفان على الأقل).',
      });
      return;
    }
    if (isSpeedProfileOrNonPackageTier(cleanLabel)) {
      setTierFormFeedback({
        type: 'error',
        text: 'لا يمكن استخدام اسم سرعة أو تسمية مؤقتة كاسم لفئة الكرت.',
      });
      return;
    }
    const cleanSize = editingTierSize.trim() || 'غير محدد';
    setFeedback(null);
    setIsDirty(true);
    setCardTierRules((prev) =>
      prev.map((r) =>
        r.tierId === tierId
          ? {
              ...r,
              label: cleanLabel,
              sizeLabel: cleanSize,
              estimatedBytes:
                parseArabicPackageBytes(cleanSize) || r.estimatedBytes,
            }
          : r
      )
    );
    setEditingTierId(null);
    setEditingTierLabel('');
    setEditingTierSize('');
    setTierFormFeedback({
      type: 'success',
      text: 'تم تعديل اسم الكرت — اضغط «حفظ إعدادات بطائق نيترو» لحفظ التغيير على الخادم.',
    });
  }

  function handleAddCustomTier() {
    const parsedAttempts =
      newTierAttempts.trim() === '' ? 1 : Number(newTierAttempts);
    const result = createCustomCardTierRule({
      label: newTierLabel,
      sizeLabel: newTierSize,
      timeLabel: newTierTime,
      initialAttempts: parsedAttempts,
      existingTierIds: cardTierRules.map((t) => t.tierId),
    });
    if (!result.ok) {
      setTierFormFeedback({ type: 'error', text: result.errorAr });
      return;
    }
    setFeedback(null);
    setIsDirty(true);
    setCardTierRules((prev) => [...prev, result.rule]);
    setNewTierLabel('');
    setNewTierSize('');
    setNewTierTime('');
    setNewTierAttempts('1');
    setShowAddTierForm(false);
    setTierFormFeedback({
      type: 'success',
      text: `تمت إضافة «${result.rule.label}» — اضغط «حفظ إعدادات بطائق نيترو» لحفظها على الخادم.`,
    });
  }

  function handleDeleteCustomTier(tierId: string) {
    setFeedback(null);
    setIsDirty(true);
    if (editingTierId === tierId) {
      handleCancelEditTier();
    }
    setCardTierRules((prev) => prev.filter((r) => r.tierId !== tierId));
    setTierFormFeedback({
      type: 'success',
      text: 'تمت إزالة فئة الكرت المضافة — اضغط «حفظ إعدادات بطائق نيترو» لتطبيق الحذف.',
    });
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

  function handleStartEditPrizeRule(rule: WheelPrizeOddsRule) {
    setPrizeFormFeedback(null);
    setEditingPrizeId(rule.tierId);
    setEditingPrizeProfile(rule.prizeProfile);
  }

  function handleCancelEditPrizeRule() {
    setEditingPrizeId(null);
    setEditingPrizeProfile('');
    setPrizeFormFeedback(null);
  }

  function handleSaveEditPrizeRule(tierId: string) {
    const cleanProfile = editingPrizeProfile.trim().replace(/\s+/g, ' ');
    if (cleanProfile.length < 2) {
      setPrizeFormFeedback({
        type: 'error',
        text: 'يرجى إدخال اسم واضح لباقة الجائزة (حرفان على الأقل).',
      });
      return;
    }
    const duplicate = prizeOddsRules.some(
      (r) =>
        r.tierId !== tierId &&
        r.prizeProfile.trim().toLowerCase() === cleanProfile.toLowerCase()
    );
    if (duplicate) {
      setPrizeFormFeedback({
        type: 'error',
        text: 'توجد باقة جائزة مسجلة بهذا الاسم بالفعل.',
      });
      return;
    }
    setFeedback(null);
    setIsDirty(true);
    setPrizeOddsRules((prev) =>
      prev.map((r) =>
        r.tierId === tierId ? { ...r, prizeProfile: cleanProfile } : r
      )
    );
    setEditingPrizeId(null);
    setEditingPrizeProfile('');
    setPrizeFormFeedback({
      type: 'success',
      text: 'تم تعديل اسم باقة الجائزة — اضغط «حفظ إعدادات بطائق نيترو» لحفظ التغيير.',
    });
  }

  function handleAddCustomPrizeRule() {
    const parsedProb = newPrizeProb.trim() === '' ? 0 : Number(newPrizeProb);
    const result = createCustomPrizeOddsRule({
      prizeProfile: newPrizeProfile,
      probabilityPercent: parsedProb,
      existingRules: prizeOddsRules,
    });
    if (!result.ok) {
      setPrizeFormFeedback({ type: 'error', text: result.errorAr });
      return;
    }
    setFeedback(null);
    setIsDirty(true);
    setPrizeOddsRules((prev) => [...prev, result.rule]);
    setNewPrizeProfile('');
    setNewPrizeProb('0');
    setShowAddPrizeForm(false);
    setPrizeFormFeedback({
      type: 'success',
      text: `تمت إضافة باقة «${result.rule.prizeProfile}» — اضغط «حفظ إعدادات بطائق نيترو» لحفظها على الخادم.`,
    });
  }

  function handleDeleteCustomPrizeRule(tierId: string) {
    setFeedback(null);
    setIsDirty(true);
    if (editingPrizeId === tierId) {
      handleCancelEditPrizeRule();
    }
    setPrizeOddsRules((prev) => prev.filter((r) => r.tierId !== tierId));
    setSelectedPrizeTierIds((prev) => prev.filter((id) => id !== tierId));
    setPrizeFormFeedback({
      type: 'success',
      text: 'تمت إزالة باقة الجائزة المضافة — اضغط «حفظ إعدادات بطائق نيترو» لتطبيق الحذف.',
    });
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
    setEditingTierId(null);
    setShowAddTierForm(false);
    setTierFormFeedback(null);
    setEditingPrizeId(null);
    setShowAddPrizeForm(false);
    setPrizeFormFeedback(null);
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
      setTierFormFeedback(null);
      setPrizeFormFeedback(null);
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
            <span className="w-9 h-9 rounded-xl bg-[#A9833C]/14 dark:bg-[#D4B274]/16 border border-[#A9833C]/40 dark:border-[#D4B274]/45 flex items-center justify-center text-[#9E7835] dark:text-[#E8C98F]">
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
                <Layers className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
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
                <span className="text-xs font-black text-purple-700 dark:text-[#C084FC]">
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
              className="w-full accent-purple-600 dark:accent-[#C084FC] cursor-pointer"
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
              className="text-lg font-black font-mono tabular-nums text-[#9E7835] dark:text-[#E8C98F] mt-0.5"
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
                : 'bg-gradient-to-l from-emerald-500 via-[#C084FC] to-[#D4B274]'
            }`}
            style={{ width: `${Math.min(100, validation.totalWinProbability)}%` }}
          />
        </div>
      </section>

      {/* Section 1: Card Tier First-Login Attempts Table */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <CreditCard className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
            <div className="min-w-0">
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                أولاً: عدد نقاط نيترو الممنوحة حسب فئة الكرت
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                تُجلب الفئات تلقائياً من باقات النظام والكروت المسجلة ويمكنك تعديل أسمائها أو إضافة فئات جديدة.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 rounded-xl hud-subpanel text-[11px] font-black font-mono text-purple-700 dark:text-[#C084FC] tabular-nums shrink-0">
              {cardTierRules.length} فئات
            </span>
            <button
              type="button"
              data-testid="wheel-add-tier-toggle-btn"
              onClick={() => {
                setTierFormFeedback(null);
                setShowAddTierForm((prev) => !prev);
              }}
              className="min-h-[34px] px-2.5 rounded-xl bg-purple-500/15 dark:bg-[#C084FC]/15 border border-purple-500/45 dark:border-[#C084FC]/45 text-[11px] font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {showAddTierForm ? (
                <>
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>إغلاق</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>إضافة كرت</span>
                </>
              )}
            </button>
          </div>
        </div>

        {showAddTierForm && (
          <div
            data-testid="wheel-add-tier-form"
            className="rounded-2xl bg-purple-500/[0.07] dark:bg-[#C084FC]/[0.06] border border-purple-500/35 dark:border-[#C084FC]/35 p-3.5 space-y-2.5"
          >
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
              <span>إضافة فئة كرت جديدة</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>اسم الكرت / الفئة *</span>
                <input
                  type="text"
                  maxLength={80}
                  value={newTierLabel}
                  onChange={(e) => setNewTierLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddCustomTier();
                  }}
                  placeholder="مثال: كرت 300 ريال · باقة 3 أيام"
                  data-testid="wheel-new-tier-label-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>السعة المرجعية (اختياري)</span>
                <input
                  type="text"
                  maxLength={40}
                  value={newTierSize}
                  onChange={(e) => setNewTierSize(e.target.value)}
                  placeholder="مثال: 1 جيجا"
                  data-testid="wheel-new-tier-size-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>المدة المرجعية (اختياري)</span>
                <input
                  type="text"
                  maxLength={40}
                  value={newTierTime}
                  onChange={(e) => setNewTierTime(e.target.value)}
                  placeholder="مثال: 72 ساعة"
                  data-testid="wheel-new-tier-time-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>نقاط نيترو الممنوحة</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={newTierAttempts}
                  onChange={(e) => setNewTierAttempts(e.target.value)}
                  data-testid="wheel-new-tier-attempts-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                />
              </label>
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                data-testid="wheel-new-tier-submit-btn"
                onClick={handleAddCustomTier}
                className="min-h-[38px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة الكرت</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddTierForm(false);
                  setTierFormFeedback(null);
                }}
                className="min-h-[38px] px-3 rounded-xl hud-action-tile text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {tierFormFeedback && (
          <div
            data-testid="wheel-tier-form-feedback"
            className={`rounded-2xl border px-3 py-2 text-[11px] font-bold flex items-center gap-2 ${
              tierFormFeedback.type === 'success'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/18 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                : 'bg-rose-500/12 dark:bg-rose-500/18 border-rose-500/40 text-rose-700 dark:text-rose-200'
            }`}
          >
            {tierFormFeedback.type === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{tierFormFeedback.text}</span>
          </div>
        )}

        <div className="space-y-2">
          {cardTierRules.map((tier) => {
            const isEditing = editingTierId === tier.tierId;
            const isCustomTier = tier.tierId.startsWith('tier_custom_');
            return (
              <div
                key={tier.tierId}
                data-testid={`wheel-card-tier-${tier.tierId}`}
                className={`rounded-2xl hud-subpanel p-3 space-y-2.5 transition-opacity ${
                  tier.enabled ? 'opacity-100' : 'opacity-65'
                }`}
              >
                {isEditing ? (
                  <div
                    data-testid={`wheel-tier-edit-form-${tier.tierId}`}
                    className="space-y-2"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                        <span>اسم الكرت</span>
                        <input
                          type="text"
                          maxLength={80}
                          value={editingTierLabel}
                          onChange={(e) => setEditingTierLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditTier(tier.tierId);
                            if (e.key === 'Escape') handleCancelEditTier();
                          }}
                          data-testid={`wheel-tier-edit-label-input-${tier.tierId}`}
                          className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                          autoFocus
                        />
                      </label>
                      <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                        <span>السعة المرجعية</span>
                        <input
                          type="text"
                          maxLength={40}
                          value={editingTierSize}
                          onChange={(e) => setEditingTierSize(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditTier(tier.tierId);
                            if (e.key === 'Escape') handleCancelEditTier();
                          }}
                          placeholder="مثال: 700 ميجا"
                          data-testid={`wheel-tier-edit-size-input-${tier.tierId}`}
                          className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                        />
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`wheel-tier-edit-save-btn-${tier.tierId}`}
                        onClick={() => handleSaveEditTier(tier.tierId)}
                        className="min-h-[34px] px-3 rounded-xl hud-cta-primary text-[11px] font-black cursor-pointer"
                      >
                        حفظ الاسم
                      </button>
                      <button
                        type="button"
                        data-testid={`wheel-tier-edit-cancel-btn-${tier.tierId}`}
                        onClick={handleCancelEditTier}
                        className="min-h-[34px] px-3 rounded-xl hud-action-tile text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                          {tier.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStartEditTier(tier)}
                          aria-label={`تعديل اسم ${tier.label}`}
                          title="تعديل اسم الكرت"
                          data-testid={`wheel-tier-edit-btn-${tier.tierId}`}
                          className="w-7 h-7 rounded-lg bg-slate-200/70 dark:bg-white/[0.06] border border-slate-300/70 dark:border-white/[0.12] flex items-center justify-center text-purple-700 dark:text-[#C084FC] cursor-pointer shrink-0 hover:bg-purple-500/15"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {isCustomTier && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomTier(tier.tierId)}
                            aria-label={`حذف ${tier.label}`}
                            title="حذف الكرت المضاف"
                            data-testid={`wheel-tier-delete-btn-${tier.tierId}`}
                            className="w-7 h-7 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-300 cursor-pointer shrink-0 hover:bg-rose-500/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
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
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 2: Prize Odds Control (CUSTOM vs UNIFIED) */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-[#9E7835] dark:text-[#D4B274] shrink-0" />
            <div>
              <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                ثانياً: التحكم باحتمالات الفوز وفئات الجوائز
              </h4>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                اختر بين تحديد احتمال مستقل لكل جائزة، أو تطبيق احتمال موحد على الفئات التي تحددها فقط.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="wheel-add-prize-toggle-btn"
              onClick={() => {
                setPrizeFormFeedback(null);
                setShowAddPrizeForm((prev) => !prev);
              }}
              className="min-h-[38px] px-3 rounded-xl bg-[#A9833C]/14 dark:bg-[#D4B274]/16 border border-[#A9833C]/40 dark:border-[#D4B274]/45 text-[11px] font-black text-[#7A591F] dark:text-[#E8C98F] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {showAddPrizeForm ? (
                <>
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>إغلاق</span>
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>إضافة باقة</span>
                </>
              )}
            </button>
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
                className={`min-h-[38px] px-3 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  oddsMode === 'CUSTOM'
                    ? 'bg-[#A9833C] dark:bg-[#D4B274] text-white dark:text-[#05070B] shadow-sm'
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
                className={`min-h-[38px] px-3 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
                  oddsMode === 'UNIFIED'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                احتمال موحد للمحدد
              </button>
            </div>
          </div>
        </div>

        {showAddPrizeForm && (
          <div
            data-testid="wheel-add-prize-form"
            className="rounded-2xl bg-[#A9833C]/[0.08] dark:bg-[#D4B274]/[0.09] border border-[#A9833C]/35 dark:border-[#D4B274]/35 p-3.5 space-y-2.5"
          >
            <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-[#9E7835] dark:text-[#D4B274]" />
              <span>إضافة باقة جائزة جديدة</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="sm:col-span-2 space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>اسم باقة الجائزة *</span>
                <input
                  type="text"
                  maxLength={80}
                  value={newPrizeProfile}
                  onChange={(e) => setNewPrizeProfile(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddCustomPrizeRule();
                  }}
                  placeholder="مثال: هدية 300 ريال · 1 جيجا"
                  data-testid="wheel-new-prize-profile-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                />
              </label>
              <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                <span>احتمال الفوز (%)</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={newPrizeProb}
                  onChange={(e) => setNewPrizeProb(e.target.value)}
                  data-testid="wheel-new-prize-prob-input"
                  className="w-full min-h-[38px] rounded-xl hud-input-chassis px-3 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="wheel-new-prize-submit-btn"
                onClick={handleAddCustomPrizeRule}
                className="min-h-[38px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة الباقة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddPrizeForm(false);
                  setPrizeFormFeedback(null);
                }}
                className="min-h-[38px] px-3 rounded-xl hud-action-tile text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        {prizeFormFeedback && (
          <div
            data-testid="wheel-prize-form-feedback"
            className={`rounded-2xl border px-3 py-2 text-[11px] font-bold flex items-center gap-2 ${
              prizeFormFeedback.type === 'success'
                ? 'bg-emerald-500/12 dark:bg-emerald-500/18 border-emerald-500/40 text-emerald-700 dark:text-emerald-200'
                : 'bg-rose-500/12 dark:bg-rose-500/18 border-rose-500/40 text-rose-700 dark:text-rose-200'
            }`}
          >
            {prizeFormFeedback.type === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{prizeFormFeedback.text}</span>
          </div>
        )}

        {/* Unified Controls Toolbar when in UNIFIED mode */}
        {oddsMode === 'UNIFIED' && (
          <div
            data-testid="wheel-unified-controls"
            className="rounded-2xl bg-purple-500/10 dark:bg-[#C084FC]/[0.08] border border-purple-500/35 dark:border-[#C084FC]/35 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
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
                <span className="text-xs font-black text-purple-700 dark:text-[#C084FC]">%</span>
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
            const isEditingPrize = editingPrizeId === rule.tierId;
            const isCustomPrize = rule.tierId.startsWith('tier_prize_custom_');
            const availableStockCount =
              availableGameStockByProfile[rule.prizeProfile.trim()] ?? 0;
            return (
              <div
                key={rule.tierId}
                data-testid={`wheel-prize-rule-${rule.tierId}`}
                className={`rounded-2xl hud-subpanel p-3 space-y-2.5 transition-all ${
                  oddsMode === 'UNIFIED' && isSelectedForUnified
                    ? 'border-purple-500/50 dark:border-[#C084FC]/50 bg-purple-500/[0.06] dark:bg-[#C084FC]/[0.06]'
                    : ''
                }`}
              >
                {isEditingPrize ? (
                  <div
                    data-testid={`wheel-prize-edit-form-${rule.tierId}`}
                    className="space-y-2"
                  >
                    <label className="block space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                      <span>اسم باقة الجائزة</span>
                      <input
                        type="text"
                        maxLength={80}
                        value={editingPrizeProfile}
                        onChange={(e) => setEditingPrizeProfile(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveEditPrizeRule(rule.tierId);
                          if (e.key === 'Escape') handleCancelEditPrizeRule();
                        }}
                        data-testid={`wheel-prize-edit-input-${rule.tierId}`}
                        className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                        autoFocus
                      />
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`wheel-prize-edit-save-btn-${rule.tierId}`}
                        onClick={() => handleSaveEditPrizeRule(rule.tierId)}
                        className="min-h-[34px] px-3 rounded-xl hud-cta-primary text-[11px] font-black cursor-pointer"
                      >
                        حفظ الاسم
                      </button>
                      <button
                        type="button"
                        data-testid={`wheel-prize-edit-cancel-btn-${rule.tierId}`}
                        onClick={handleCancelEditPrizeRule}
                        className="min-h-[34px] px-3 rounded-xl hud-action-tile text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {oddsMode === 'UNIFIED' && (
                        <input
                          type="checkbox"
                          checked={isSelectedForUnified}
                          onChange={() => handleToggleUnifiedSelection(rule.tierId)}
                          aria-label={`تحديد ${rule.prizeProfile}`}
                          data-testid={`wheel-prize-select-${rule.tierId}`}
                          className="w-4 h-4 accent-purple-600 rounded cursor-pointer shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                            {rule.prizeProfile}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartEditPrizeRule(rule)}
                            aria-label={`تعديل اسم ${rule.prizeProfile}`}
                            title="تعديل اسم الباقة"
                            data-testid={`wheel-prize-edit-btn-${rule.tierId}`}
                            className="w-7 h-7 rounded-lg bg-slate-200/70 dark:bg-white/[0.06] border border-slate-300/70 dark:border-white/[0.12] flex items-center justify-center text-purple-700 dark:text-[#D8B4FE] cursor-pointer shrink-0 hover:bg-purple-500/15"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isCustomPrize && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCustomPrizeRule(rule.tierId)}
                              aria-label={`حذف ${rule.prizeProfile}`}
                              title="حذف الباقة المضافة"
                              data-testid={`wheel-prize-delete-btn-${rule.tierId}`}
                              className="w-7 h-7 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-600 dark:text-rose-300 cursor-pointer shrink-0 hover:bg-rose-500/20"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-500 dark:text-[#9CA8C7]">
                          <span>
                            {rule.enabled && rule.probabilityPercent > 0
                              ? `مفعّلة باحتمال ${rule.probabilityPercent}%`
                              : 'معطّلة حالياً (0%)'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-bold tabular-nums ${
                              availableStockCount > 0
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : rule.enabled && rule.probabilityPercent > 0
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-slate-500 dark:text-[#9CA8C7]'
                            }`}
                          >
                            متاح بالمخزون: {availableStockCount} كرت
                          </span>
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
                            ? 'bg-[#A9833C]/16 dark:bg-[#D4B274]/18 border-[#A9833C]/45 dark:border-[#D4B274]/50 text-[#7A591F] dark:text-[#E8C98F]'
                            : 'bg-slate-200/70 dark:bg-white/[0.05] border-slate-300 dark:border-white/[0.12] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {rule.enabled ? 'مفعّلة' : 'معطّلة'}
                      </button>
                    </div>
                  </div>
                )}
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
            <Activity className="w-4 h-4 text-purple-600 dark:text-[#C084FC] shrink-0" />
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
            className="min-h-[34px] px-2.5 rounded-xl hud-action-tile text-[11px] font-bold text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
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
            <div className="text-sm font-black font-mono text-purple-700 dark:text-[#C084FC] tabular-nums">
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
            <div className="text-sm font-black font-mono text-[#9E7835] dark:text-[#E8C98F] tabular-nums">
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
