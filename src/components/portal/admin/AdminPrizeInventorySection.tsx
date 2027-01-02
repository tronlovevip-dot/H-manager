import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Gamepad2,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  UploadCloud,
  UserPlus,
  X,
} from 'lucide-react';
import type { PackageItem } from '../../../types/hotspot';
import type {
  PrizeDeleteSummary,
  PrizePoolCategory,
  PrizeVoucherRecord,
  PrizeVoucherStatus,
  WheelGovernanceConfig,
} from '../../../types/nitroFeatures';
import { hashPrizeCodeSha256 } from '../../../services/localNitroDb';
import {
  buildBulkPrizeImportPreview,
  canTransitionPrizeStatus,
  computeDeterministicCodeFingerprint,
  prizeStatusArabicLabel,
  summarizePrizeDeletionTargets,
  type BulkPrizeImportPreview,
} from '../../../utils/adminHubLogic';
import {
  DEFAULT_GAME_PRIZE_PROFILE,
  DEFAULT_PREDICTION_PRIZE_PROFILE,
  DEFAULT_WELCOME_PRIZE_PROFILE,
  countAvailableByPrizeCategory,
  defaultProfileForPrizeCategory,
  normalizePrizeCategory,
  prizeCategoryArabicLabel,
} from '../../../utils/welcomeGiftAndDeviceGuardLogic';
import {
  buildDynamicPrizeTiersFromPortal,
  countAvailableGamePrizesByProfile,
  createCustomPrizeOddsRule,
} from '../../../utils/wheelControlLogic';

interface AdminPrizeInventorySectionProps {
  prizes: PrizeVoucherRecord[];
  wheelGovernance?: WheelGovernanceConfig;
  packages?: PackageItem[];
  onSaveWheelGovernance?: (next: WheelGovernanceConfig) => Promise<void>;
  onBulkAddPrizes: (
    validCodes: string[],
    prizeProfile: string,
    prizeCategory: PrizePoolCategory
  ) => Promise<void>;
  onUpdatePrizeStatus: (
    id: string,
    nextStatus: PrizeVoucherStatus
  ) => Promise<void>;
  onDeletePrizes?: (ids: string[]) => Promise<void>;
}

const INVENTORY_STATUS_BADGE: Record<PrizeVoucherStatus, string> = {
  AVAILABLE:
    'bg-emerald-500/14 dark:bg-emerald-500/18 border-emerald-500/40 dark:border-emerald-400/45 text-emerald-700 dark:text-emerald-300',
  RESERVED:
    'bg-amber-500/14 dark:bg-amber-500/18 border-amber-500/40 dark:border-amber-400/45 text-amber-700 dark:text-amber-200',
  ASSIGNED:
    'bg-purple-500/14 dark:bg-[#C084FC]/16 border-purple-500/40 dark:border-[#C084FC]/45 text-purple-700 dark:text-[#C084FC]',
  DELIVERED:
    'bg-[#A9833C]/14 dark:bg-[#D4B274]/18 border-[#A9833C]/40 dark:border-[#D4B274]/50 text-[#7A591F] dark:text-[#E8C98F]',
  REDEEMED:
    'bg-slate-500/14 dark:bg-slate-500/20 border-slate-300 dark:border-white/20 text-slate-700 dark:text-slate-300',
};

export function AdminPrizeInventorySection({
  prizes,
  wheelGovernance,
  packages,
  onSaveWheelGovernance,
  onBulkAddPrizes,
  onUpdatePrizeStatus,
  onDeletePrizes,
}: AdminPrizeInventorySectionProps) {
  const registeredPrizeTiers = useMemo(
    () =>
      buildDynamicPrizeTiersFromPortal({
        prizes,
        packages,
        existingRules: wheelGovernance?.prizeOddsRules,
      }),
    [prizes, packages, wheelGovernance?.prizeOddsRules]
  );

  const availableGameByProfile = useMemo(
    () => countAvailableGamePrizesByProfile(prizes),
    [prizes]
  );

  const defaultSelectedGameProfile = useMemo(() => {
    const firstEnabled = registeredPrizeTiers.find(
      (r) => r.enabled && r.probabilityPercent > 0
    );
    return (
      firstEnabled?.prizeProfile ??
      registeredPrizeTiers[0]?.prizeProfile ??
      DEFAULT_GAME_PRIZE_PROFILE
    );
  }, [registeredPrizeTiers]);

  const [selectedPrizeCategory, setSelectedPrizeCategory] =
    useState<PrizePoolCategory>('GAME_PRIZE');
  const [rawBulkText, setRawBulkText] = useState('');
  const [prizeProfile, setPrizeProfile] = useState(defaultSelectedGameProfile);
  const [preview, setPreview] = useState<BulkPrizeImportPreview | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<
    PrizePoolCategory | 'ALL'
  >('ALL');
  const [profileFilter, setProfileFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<PrizeVoucherStatus | 'ALL'>(
    'ALL'
  );
  const [busy, setBusy] = useState(false);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [pendingDelete, setPendingDelete] = useState<{
    title: string;
    summary: PrizeDeleteSummary;
  } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [showAddTierForm, setShowAddTierForm] = useState(false);
  const [newTierProfile, setNewTierProfile] = useState('');
  const [newTierProb, setNewTierProb] = useState('0');
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [editingTierName, setEditingTierName] = useState('');
  const [tierActionBusy, setTierActionBusy] = useState(false);
  const [tierActionFeedback, setTierActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Keep GAME_PRIZE selection aligned with a valid registered prize tier when tiers load
  useEffect(() => {
    if (selectedPrizeCategory !== 'GAME_PRIZE') return;
    if (registeredPrizeTiers.length === 0) return;
    const stillExists = registeredPrizeTiers.some(
      (r) => r.prizeProfile.trim() === prizeProfile.trim()
    );
    if (!stillExists) {
      setPrizeProfile(defaultSelectedGameProfile);
    }
  }, [
    selectedPrizeCategory,
    registeredPrizeTiers,
    prizeProfile,
    defaultSelectedGameProfile,
  ]);

  const selectedGameTier = useMemo(
    () =>
      registeredPrizeTiers.find(
        (r) => r.prizeProfile.trim() === prizeProfile.trim()
      ) ?? null,
    [registeredPrizeTiers, prizeProfile]
  );

  const inventoryProfiles = useMemo(() => {
    const names = new Set<string>();
    for (const p of prizes) {
      const catMatch =
        categoryFilter === 'ALL' ||
        normalizePrizeCategory(p.prizeCategory) === categoryFilter;
      if (!catMatch) continue;
      const clean = (p.prizeProfile || '').trim();
      if (clean) names.add(clean);
    }
    return Array.from(names);
  }, [prizes, categoryFilter]);

  const knownShaHashes = useMemo(
    () => new Set(prizes.map((p) => p.codeHash)),
    [prizes]
  );

  async function handleBuildPreview() {
    if (previewBusy || !rawBulkText.trim()) return;
    setPreviewBusy(true);
    setFeedback(null);
    try {
      // Compute pre-commit SHA-256 map + synchronous preview without logging plaintext codes
      const prePreview = buildBulkPrizeImportPreview({
        rawText: rawBulkText,
        existingCodeHashes: new Set(),
        hashSyncFn: computeDeterministicCodeFingerprint,
      });

      const shaMatches = new Set<string>();
      for (const code of prePreview.validCodes) {
        const sha = await hashPrizeCodeSha256(code);
        if (knownShaHashes.has(sha)) {
          shaMatches.add(computeDeterministicCodeFingerprint(code));
        }
      }

      const finalPreview = buildBulkPrizeImportPreview({
        rawText: rawBulkText,
        existingCodeHashes: shaMatches,
        hashSyncFn: computeDeterministicCodeFingerprint,
      });
      setPreview(finalPreview);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر التحقق من قائمة الكروت حالياً. حاول مجدداً.',
      });
    } finally {
      setPreviewBusy(false);
    }
  }

  function handleSelectPrizeCategory(nextCategory: PrizePoolCategory) {
    setSelectedPrizeCategory(nextCategory);
    setTierActionFeedback(null);
    setShowAddTierForm(false);
    setEditingTierId(null);
    if (nextCategory === 'GAME_PRIZE') {
      setPrizeProfile(defaultSelectedGameProfile);
    } else if (nextCategory === 'PREDICTION_PRIZE') {
      setPrizeProfile((prev) => {
        const trimmed = prev.trim();
        const isGameTier = registeredPrizeTiers.some(
          (r) => r.prizeProfile.trim() === trimmed
        );
        if (
          !trimmed ||
          trimmed === DEFAULT_GAME_PRIZE_PROFILE ||
          trimmed === DEFAULT_WELCOME_PRIZE_PROFILE ||
          isGameTier
        ) {
          return DEFAULT_PREDICTION_PRIZE_PROFILE;
        }
        return prev;
      });
    } else {
      setPrizeProfile((prev) => {
        const trimmed = prev.trim();
        const isGameTier = registeredPrizeTiers.some(
          (r) => r.prizeProfile.trim() === trimmed
        );
        if (
          !trimmed ||
          trimmed === DEFAULT_GAME_PRIZE_PROFILE ||
          trimmed === DEFAULT_PREDICTION_PRIZE_PROFILE ||
          isGameTier
        ) {
          return DEFAULT_WELCOME_PRIZE_PROFILE;
        }
        return prev;
      });
    }
  }

  async function handleAddPrizePackageFromInventory() {
    if (!wheelGovernance || !onSaveWheelGovernance) {
      setTierActionFeedback({
        type: 'err',
        text: 'تعذر حفظ الباقة الجديدة لأن إعدادات اللعبة غير محملة حالياً.',
      });
      return;
    }
    const parsedProb = newTierProb.trim() === '' ? 0 : Number(newTierProb);
    const created = createCustomPrizeOddsRule({
      prizeProfile: newTierProfile,
      probabilityPercent: parsedProb,
      existingRules: registeredPrizeTiers,
    });
    if (!created.ok) {
      setTierActionFeedback({ type: 'err', text: created.errorAr });
      return;
    }
    setTierActionBusy(true);
    setTierActionFeedback(null);
    try {
      const nextRules = [...registeredPrizeTiers, created.rule];
      await onSaveWheelGovernance({
        ...wheelGovernance,
        prizeOddsRules: nextRules,
        updatedAtMillis: Date.now(),
      });
      setPrizeProfile(created.rule.prizeProfile);
      setNewTierProfile('');
      setNewTierProb('0');
      setShowAddTierForm(false);
      setTierActionFeedback({
        type: 'ok',
        text: `تمت إضافة باقة «${created.rule.prizeProfile}» وتحديدها تلقائياً لإضافة كروتها.`,
      });
    } catch (err) {
      setTierActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر إضافة الباقة الجديدة حالياً.',
      });
    } finally {
      setTierActionBusy(false);
    }
  }

  function handleStartEditSelectedTier() {
    if (!selectedGameTier) return;
    setTierActionFeedback(null);
    setShowAddTierForm(false);
    setEditingTierId(selectedGameTier.tierId);
    setEditingTierName(selectedGameTier.prizeProfile);
  }

  async function handleSaveRenamedPrizePackage() {
    if (!editingTierId || !wheelGovernance || !onSaveWheelGovernance) return;
    const cleanName = editingTierName.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2) {
      setTierActionFeedback({
        type: 'err',
        text: 'يرجى إدخال اسم واضح لباقة الجائزة (حرفان على الأقل).',
      });
      return;
    }
    if (cleanName.length > 80) {
      setTierActionFeedback({
        type: 'err',
        text: 'اسم باقة الجائزة طويل جداً (الحد الأقصى 80 حرفاً).',
      });
      return;
    }
    const duplicate = registeredPrizeTiers.some(
      (r) =>
        r.tierId !== editingTierId &&
        r.prizeProfile.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      setTierActionFeedback({
        type: 'err',
        text: 'توجد باقة جائزة مسجلة بهذا الاسم بالفعل.',
      });
      return;
    }
    setTierActionBusy(true);
    setTierActionFeedback(null);
    try {
      const nextRules = registeredPrizeTiers.map((r) =>
        r.tierId === editingTierId ? { ...r, prizeProfile: cleanName } : r
      );
      await onSaveWheelGovernance({
        ...wheelGovernance,
        prizeOddsRules: nextRules,
        updatedAtMillis: Date.now(),
      });
      setPrizeProfile(cleanName);
      setEditingTierId(null);
      setEditingTierName('');
      setTierActionFeedback({
        type: 'ok',
        text: `تم تحديث اسم الباقة إلى «${cleanName}» بنجاح.`,
      });
    } catch (err) {
      setTierActionFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر تعديل اسم الباقة حالياً.',
      });
    } finally {
      setTierActionBusy(false);
    }
  }

  async function handleCommitImport() {
    if (busy || !preview || preview.validCodes.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resolvedProfile =
        prizeProfile.trim() ||
        (selectedPrizeCategory === 'GAME_PRIZE'
          ? defaultSelectedGameProfile
          : defaultProfileForPrizeCategory(selectedPrizeCategory));
      await onBulkAddPrizes(
        preview.validCodes,
        resolvedProfile,
        selectedPrizeCategory
      );
      setFeedback({
        type: 'ok',
        text:
          selectedPrizeCategory === 'NEW_USER_WELCOME'
            ? `تم تشفير وإضافة ${preview.validCodes.length} كرت إلى مخزون «جوائز المستخدمين الجدد» ومزامنتها للصرف التلقائي عبر الدعم.`
            : selectedPrizeCategory === 'PREDICTION_PRIZE'
              ? `تم تشفير وإضافة ${preview.validCodes.length} كرت إلى خزنة «جوائز التوقعات» ومزامنتها للاستبدال الفوري.`
              : `تم تشفير وإضافة ${preview.validCodes.length} كرت لباقة «${resolvedProfile}» ضمن مخزون جوائز اللعبة المحمي.`,
      });
      setRawBulkText('');
      setPreview(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر تشفير وحفظ كروت الجوائز. تأكد من دعم WebCrypto وحاول مجدداً.',
      });
    } finally {
      setBusy(false);
    }
  }

  const filteredPrizes = useMemo(
    () =>
      prizes.filter((p) => {
        const statusMatch =
          statusFilter === 'ALL' || p.status === statusFilter;
        const categoryMatch =
          categoryFilter === 'ALL' ||
          normalizePrizeCategory(p.prizeCategory) === categoryFilter;
        const profileMatch =
          profileFilter === 'ALL' ||
          (p.prizeProfile || '').trim() === profileFilter;
        return statusMatch && categoryMatch && profileMatch;
      }),
    [prizes, statusFilter, categoryFilter, profileFilter]
  );

  const poolCounts = useMemo(
    () => countAvailableByPrizeCategory(prizes),
    [prizes]
  );

  const counts = useMemo(
    () => ({
      available: poolCounts.totalAvailable,
      gameAvailable: poolCounts.gameAvailable,
      predictionAvailable: poolCounts.predictionAvailable,
      welcomeAvailable: poolCounts.welcomeAvailable,
      assigned: prizes.filter(
        (p) =>
          p.status === 'ASSIGNED' ||
          p.status === 'DELIVERED' ||
          p.status === 'REDEEMED'
      ).length,
      total: prizes.length,
    }),
    [prizes, poolCounts]
  );

  const visibleIds = useMemo(
    () => filteredPrizes.map((p) => p.id),
    [filteredPrizes]
  );
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const selectedActiveCount = useMemo(
    () => prizes.filter((p) => selectedIds.has(p.id)).length,
    [prizes, selectedIds]
  );

  function toggleSelectId(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleToggleSelectAllVisible() {
    if (allVisibleSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of visibleIds) next.delete(id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of visibleIds) next.add(id);
        return next;
      });
    }
  }

  function requestDeleteIds(ids: string[], title: string) {
    if (!onDeletePrizes || ids.length === 0) return;
    const summary = summarizePrizeDeletionTargets(prizes, ids);
    if (summary.total === 0) return;
    setPendingDelete({ title, summary });
  }

  async function handleConfirmDelete() {
    if (deleteBusy || !pendingDelete || !onDeletePrizes) return;
    setDeleteBusy(true);
    try {
      const targetIds = pendingDelete.summary.ids;
      await onDeletePrizes(targetIds);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of targetIds) next.delete(id);
        return next;
      });
      setFeedback({
        type: 'ok',
        text: `تم حذف ${pendingDelete.summary.total} كود جائزة من المخزون بنجاح.`,
      });
      setPendingDelete(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر حذف أكواد الجوائز المحددة.',
      });
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleStatusTransition(
    id: string,
    nextStatus: PrizeVoucherStatus
  ) {
    if (statusBusyId === id) return;
    setStatusBusyId(id);
    setFeedback(null);
    try {
      await onUpdatePrizeStatus(id, nextStatus);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر تحديث حالة كرت الجائزة حالياً.',
      });
    } finally {
      setStatusBusyId(null);
    }
  }

  return (
    <div className="space-y-4" data-testid="admin-prize-inventory-section">
      {/* Bulk Encrypted Import Card */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />
            <div>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                تغذية مخزون كروت الجوائز (مشفّر AES-GCM)
              </h3>
              <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                الصق عشرات أو مئات الكروت (كرت في كل سطر) — تُفحص التكرارات قبل الحفظ وتُحفظ مشفرة محلياً
              </p>
            </div>
          </div>
          <div className="text-[10.5px] font-mono font-bold text-slate-600 dark:text-[#9CA8C7] shrink-0 tabular-nums">
            {selectedPrizeCategory === 'NEW_USER_WELCOME'
              ? `${counts.welcomeAvailable} متاح للجدد`
              : selectedPrizeCategory === 'PREDICTION_PRIZE'
                ? `${counts.predictionAvailable} متاح للتوقعات`
                : `${counts.gameAvailable} متاح للعبة`}
          </div>
        </div>

        {/* Segmented Pool Selector: Game Prizes vs Predictions Prizes vs New Users Welcome Prizes */}
        <div className="space-y-1.5">
          <span className="block text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            وجهة مخزون الكروت
          </span>
          <div
            role="tablist"
            aria-label="اختيار نوع مخزون الجوائز"
            data-testid="prize-pool-selector"
            className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100/90 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedPrizeCategory === 'GAME_PRIZE'}
              data-testid="prize-pool-btn-game"
              onClick={() => handleSelectPrizeCategory('GAME_PRIZE')}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-black inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                selectedPrizeCategory === 'GAME_PRIZE'
                  ? 'bg-purple-600 dark:bg-[#C084FC]/20 text-white dark:text-[#C084FC] border border-purple-500/60 dark:border-[#C084FC]/55 shadow-sm'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              <Gamepad2 className="w-4 h-4 shrink-0" />
              <span>جوائز اللعبة</span>
              <span className="font-mono text-[10.5px] opacity-85 tabular-nums">
                ({counts.gameAvailable})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedPrizeCategory === 'PREDICTION_PRIZE'}
              data-testid="prize-pool-btn-prediction"
              onClick={() => handleSelectPrizeCategory('PREDICTION_PRIZE')}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-black inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                selectedPrizeCategory === 'PREDICTION_PRIZE'
                  ? 'bg-[#A9833C] dark:bg-[#D4B274]/22 text-white dark:text-[#E8C98F] border border-[#A9833C]/65 dark:border-[#D4B274]/60 shadow-sm'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              <Trophy className="w-4 h-4 shrink-0" />
              <span>جوائز التوقعات</span>
              <span className="font-mono text-[10.5px] opacity-85 tabular-nums">
                ({counts.predictionAvailable})
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={selectedPrizeCategory === 'NEW_USER_WELCOME'}
              data-testid="prize-pool-btn-welcome"
              onClick={() => handleSelectPrizeCategory('NEW_USER_WELCOME')}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-black inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                selectedPrizeCategory === 'NEW_USER_WELCOME'
                  ? 'bg-emerald-600 dark:bg-emerald-500/22 text-white dark:text-emerald-300 border border-emerald-500/60 dark:border-emerald-400/55 shadow-sm'
                  : 'text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white border border-transparent'
              }`}
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>جوائز المستخدمين الجدد</span>
              <span className="font-mono text-[10.5px] opacity-85 tabular-nums">
                ({counts.welcomeAvailable})
              </span>
            </button>
          </div>
          <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
            {selectedPrizeCategory === 'NEW_USER_WELCOME'
              ? 'تُصرف هذه الكروت تلقائياً عبر رسالة الدعم فور تسجيل أي حساب عميل جديد مؤهل (مع حماية معرف الجهاز).'
              : selectedPrizeCategory === 'PREDICTION_PRIZE'
                ? 'خزنة مستقلة تُصرف كروتها حصراً عند استبدال نقاط التوقعات دون التداخل مع مخزون بطائق نيترو أو المستخدمين الجدد.'
                : 'تُصرف هذه الكروت حصراً للفائزين داخل لعبة بطائق نيترو دون التداخل مع خزنتي التوقعات أو المستخدمين الجدد.'}
          </p>
        </div>

        {selectedPrizeCategory === 'GAME_PRIZE' ? (
          <div
            data-testid="game-prize-tier-selector"
            className="rounded-2xl hud-subpanel p-3 space-y-2.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-900 dark:text-white">
                  اختر باقة الجائزة المسجّلة في احتمالات الفوز
                </div>
                <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                  تُصرف الكروت المضافة فقط عند فوز اللاعب بنفس الباقة المحددة أدناه.
                </div>
              </div>
              {onSaveWheelGovernance && wheelGovernance && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {selectedGameTier && (
                    <button
                      type="button"
                      data-testid="inventory-edit-prize-tier-btn"
                      onClick={handleStartEditSelectedTier}
                      className="min-h-[32px] px-2.5 rounded-lg hud-action-tile text-[10.5px] font-bold text-purple-700 dark:text-[#D8B4FE] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>تعديل الاسم</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="inventory-add-prize-tier-toggle-btn"
                    onClick={() => {
                      setTierActionFeedback(null);
                      setEditingTierId(null);
                      setShowAddTierForm((v) => !v);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-purple-500/15 dark:bg-[#C084FC]/15 border border-purple-500/45 dark:border-[#C084FC]/45 text-[10.5px] font-black text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {showAddTierForm ? (
                      <>
                        <X className="w-3 h-3" />
                        <span>إغلاق</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        <span>إضافة باقة</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {showAddTierForm && (
              <div
                data-testid="inventory-add-prize-tier-form"
                className="rounded-xl bg-purple-500/[0.08] dark:bg-[#C084FC]/[0.07] border border-purple-500/35 dark:border-[#C084FC]/35 p-3 space-y-2"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <label className="sm:col-span-2 space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                    <span>اسم الباقة الجديدة *</span>
                    <input
                      type="text"
                      maxLength={80}
                      value={newTierProfile}
                      onChange={(e) => setNewTierProfile(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void handleAddPrizePackageFromInventory();
                        }
                      }}
                      placeholder="مثال: هدية 300 ريال · 1 جيجا"
                      data-testid="inventory-new-prize-tier-name-input"
                      className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                    <span>احتمال الفوز (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={newTierProb}
                      onChange={(e) => setNewTierProb(e.target.value)}
                      data-testid="inventory-new-prize-tier-prob-input"
                      className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-center font-mono text-xs font-black text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={tierActionBusy}
                    data-testid="inventory-new-prize-tier-submit-btn"
                    onClick={() => void handleAddPrizePackageFromInventory()}
                    className="min-h-[34px] px-3.5 rounded-xl hud-cta-primary text-[11px] font-black cursor-pointer disabled:opacity-60"
                  >
                    {tierActionBusy ? 'جاري الحفظ...' : 'إضافة وتحديد الباقة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddTierForm(false);
                      setTierActionFeedback(null);
                    }}
                    className="min-h-[34px] px-3 rounded-xl hud-action-tile text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {editingTierId && (
              <div
                data-testid="inventory-edit-prize-tier-form"
                className="rounded-xl bg-[#A9833C]/[0.08] dark:bg-[#D4B274]/[0.09] border border-[#A9833C]/35 dark:border-[#D4B274]/35 p-3 space-y-2"
              >
                <label className="block space-y-1 text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                  <span>تعديل اسم الباقة المحددة</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={editingTierName}
                    onChange={(e) => setEditingTierName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        void handleSaveRenamedPrizePackage();
                      }
                      if (e.key === 'Escape') {
                        setEditingTierId(null);
                        setEditingTierName('');
                      }
                    }}
                    data-testid="inventory-edit-prize-tier-input"
                    className="w-full min-h-[36px] rounded-xl hud-input-chassis px-3 text-xs font-bold text-slate-900 dark:text-white"
                    autoFocus
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={tierActionBusy}
                    data-testid="inventory-edit-prize-tier-save-btn"
                    onClick={() => void handleSaveRenamedPrizePackage()}
                    className="min-h-[34px] px-3.5 rounded-xl hud-cta-primary text-[11px] font-black cursor-pointer disabled:opacity-60"
                  >
                    {tierActionBusy ? 'جاري الحفظ...' : 'حفظ الاسم'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTierId(null);
                      setEditingTierName('');
                      setTierActionFeedback(null);
                    }}
                    className="min-h-[34px] px-3 rounded-xl hud-action-tile text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}

            {tierActionFeedback && (
              <div
                className={`rounded-xl border px-3 py-2 text-[11px] font-bold flex items-center gap-2 ${
                  tierActionFeedback.type === 'err'
                    ? 'bg-rose-500/14 border-rose-500/40 text-rose-700 dark:text-rose-200'
                    : 'bg-emerald-500/14 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {tierActionFeedback.type === 'err' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{tierActionFeedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {registeredPrizeTiers.map((tier) => {
                const isSelected =
                  prizeProfile.trim() === tier.prizeProfile.trim();
                const stockCount =
                  availableGameByProfile[tier.prizeProfile.trim()] ?? 0;
                const isActiveOdds = tier.enabled && tier.probabilityPercent > 0;
                return (
                  <button
                    key={tier.tierId}
                    type="button"
                    data-testid={`game-prize-tier-option-${tier.tierId}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      setPrizeProfile(tier.prizeProfile);
                      setTierActionFeedback(null);
                      if (editingTierId && editingTierId !== tier.tierId) {
                        setEditingTierId(null);
                        setEditingTierName('');
                      }
                    }}
                    className={`rounded-xl p-2.5 text-right border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-purple-500/16 dark:bg-[#C084FC]/14 border-purple-500/60 dark:border-[#C084FC]/60 shadow-sm'
                        : 'bg-slate-100/65 dark:bg-white/[0.03] border-slate-200 dark:border-white/[0.08] hover:border-purple-500/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                        {tier.prizeProfile}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                        <span
                          className={
                            isActiveOdds
                              ? 'text-[#9E7835] dark:text-[#E8C98F]'
                              : 'text-slate-500 dark:text-[#9CA8C7]'
                          }
                        >
                          {isActiveOdds
                            ? `مفعّلة ${tier.probabilityPercent}%`
                            : 'معطّلة 0%'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`tabular-nums ${
                            stockCount > 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : isActiveOdds
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-500 dark:text-[#9CA8C7]'
                          }`}
                        >
                          {stockCount} كرت متاح
                        </span>
                      </div>
                    </div>
                    <span
                      className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                        isSelected
                          ? 'border-purple-600 dark:border-[#C084FC]'
                          : 'border-slate-400 dark:border-white/30'
                      }`}
                    >
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-purple-600 dark:bg-[#C084FC]" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="text-[10.5px] font-bold text-purple-800 dark:text-[#93EFFF] flex items-center gap-1.5 pt-0.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                الباقة المحددة لإضافة الكروت: {prizeProfile}
              </span>
            </div>
          </div>
        ) : (
          <label className="block space-y-1">
            <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
              وصف باقة الهدية
            </span>
            <input
              type="text"
              value={prizeProfile}
              onChange={(e) => setPrizeProfile(e.target.value)}
              aria-label="وصف باقة الهدية"
              className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="text-[10.5px] font-bold text-slate-600 dark:text-[#9CA8C7]">
            قائمة أرقام الكروت (سطر لكل كرت)
          </span>
          <textarea
            dir="ltr"
            value={rawBulkText}
            onChange={(e) => {
              setRawBulkText(e.target.value);
              setPreview(null);
            }}
            placeholder={'77410293\n88551122\n99110044'}
            aria-label="لصق كروت الجوائز"
            data-testid="bulk-prize-textarea"
            className="w-full h-32 rounded-xl hud-input-chassis p-3 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-[#64748B] focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!rawBulkText.trim() || previewBusy || busy}
            onClick={() => void handleBuildPreview()}
            data-testid="preview-bulk-prizes-btn"
            className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-extrabold text-purple-700 dark:text-[#C084FC] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{previewBusy ? 'جاري الفحص...' : 'معاينة التحقق قبل الحفظ'}</span>
          </button>

          {preview && preview.validCodes.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCommitImport()}
              data-testid="commit-bulk-prizes-btn"
              className="min-h-[40px] px-4 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UploadCloud className="w-4 h-4" />
              <span>
                {busy
                  ? 'جاري التشفير والحفظ...'
                  : `تأكيد التغذية المشفرة (${preview.validCodes.length})`}
              </span>
            </button>
          )}
        </div>

        {/* Validation Preview Summary */}
        {preview && (
          <div
            data-testid="bulk-prize-preview-box"
            className="rounded-2xl hud-subpanel border-purple-500/35 dark:border-[#C084FC]/35 p-3.5 space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="rounded-xl bg-emerald-500/12 dark:bg-emerald-500/15 border border-emerald-500/35 dark:border-emerald-400/35 p-2">
                <div className="text-[10px] text-emerald-700 dark:text-emerald-200">جاهزة للإضافة</div>
                <div className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {preview.validCodes.length}
                </div>
              </div>
              <div className="rounded-xl bg-amber-500/12 dark:bg-amber-500/15 border border-amber-500/35 dark:border-amber-400/35 p-2">
                <div className="text-[10px] text-amber-700 dark:text-amber-200">مكرر بالدفعة</div>
                <div className="text-base font-black font-mono text-amber-700 dark:text-amber-200 tabular-nums">
                  {preview.duplicateInBatch.length}
                </div>
              </div>
              <div className="rounded-xl bg-blue-500/12 dark:bg-[#3B82F6]/15 border border-blue-500/35 dark:border-[#60A5FA]/35 p-2">
                <div className="text-[10px] text-blue-700 dark:text-[#93C5FD]">موجود مسبقاً</div>
                <div className="text-base font-black font-mono text-blue-700 dark:text-[#93C5FD] tabular-nums">
                  {preview.duplicateInInventory.length}
                </div>
              </div>
              <div className="rounded-xl bg-rose-500/12 dark:bg-rose-500/15 border border-rose-500/35 dark:border-rose-400/35 p-2">
                <div className="text-[10px] text-rose-700 dark:text-rose-200">أسطر مرفوضة</div>
                <div className="text-base font-black font-mono text-rose-700 dark:text-rose-300 tabular-nums">
                  {preview.invalidLines.length}
                </div>
              </div>
            </div>

            {preview.invalidLines.length > 0 && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-2.5 space-y-1 text-[11px] text-rose-700 dark:text-rose-200">
                <div className="font-black flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>تفاصيل الأسطر غير الصالحة:</span>
                </div>
                {preview.invalidLines.slice(0, 6).map((item) => (
                  <div key={item.lineNumber} className="font-mono">
                    سطر {item.lineNumber}: {item.reason}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-center gap-2 ${
              feedback.type === 'err'
                ? 'bg-rose-500/14 dark:bg-rose-500/16 border-rose-500/40 dark:border-rose-400/40 text-rose-700 dark:text-rose-200'
                : 'bg-emerald-500/14 dark:bg-emerald-500/15 border-emerald-500/40 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {feedback.type === 'err' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </section>

      {/* Inventory Filter & Table (Masked Codes, Monotonic Lifecycle) */}
      <section className="rounded-[22px] hud-glass-panel p-4 space-y-3 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
            <h4 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
              سجل المخزون المحمي ({filteredPrizes.length} / {counts.total})
            </h4>
          </div>
          <span className="text-[10.5px] font-mono text-slate-600 dark:text-[#9CA8C7] inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" />
            <span>مخفي افتراضياً</span>
          </span>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {(
            [
              { id: 'ALL', label: `كل المخزون (${counts.total})` },
              { id: 'GAME_PRIZE', label: `جوائز اللعبة (${counts.gameAvailable} متاح)` },
              {
                id: 'PREDICTION_PRIZE',
                label: `جوائز التوقعات (${counts.predictionAvailable} متاح)`,
              },
              {
                id: 'NEW_USER_WELCOME',
                label: `جوائز الجدد (${counts.welcomeAvailable} متاح)`,
              },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              data-testid={`prize-filter-cat-${cat.id}`}
              onClick={() => {
                setCategoryFilter(cat.id);
                setProfileFilter('ALL');
              }}
              className={`min-h-[34px] px-3 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap cursor-pointer border ${
                categoryFilter === cat.id
                  ? 'hud-tab-active border-emerald-500/50 dark:border-emerald-400/50'
                  : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {inventoryProfiles.length > 1 && (
          <div
            data-testid="prize-profile-filter-bar"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar"
          >
            <button
              type="button"
              onClick={() => setProfileFilter('ALL')}
              className={`min-h-[30px] px-2.5 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer border ${
                profileFilter === 'ALL'
                  ? 'bg-[#A9833C]/16 dark:bg-[#D4B274]/18 border-[#A9833C]/45 dark:border-[#D4B274]/50 text-[#7A591F] dark:text-[#E8C98F]'
                  : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              كل الباقات
            </button>
            {inventoryProfiles.map((prof) => (
              <button
                key={prof}
                type="button"
                onClick={() => setProfileFilter(prof)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[10px] font-extrabold whitespace-nowrap cursor-pointer border ${
                  profileFilter === prof
                    ? 'bg-[#A9833C]/16 dark:bg-[#D4B274]/18 border-[#A9833C]/45 dark:border-[#D4B274]/50 text-[#7A591F] dark:text-[#E8C98F]'
                    : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
                }`}
              >
                {prof}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {(
            [
              'ALL',
              'AVAILABLE',
              'RESERVED',
              'ASSIGNED',
              'DELIVERED',
              'REDEEMED',
            ] as const
          ).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[34px] px-3 rounded-lg text-[10.5px] font-extrabold whitespace-nowrap cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 dark:focus-visible:ring-[#C084FC] ${
                statusFilter === st
                  ? 'hud-tab-active border-purple-500/50 dark:border-[#C084FC]/50'
                  : 'bg-slate-100/85 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-[#9CA8C7]'
              }`}
            >
              {st === 'ALL' ? 'الكل' : prizeStatusArabicLabel(st)}
            </button>
          ))}
        </div>

        {/* Bulk & List Delete Toolbar */}
        {onDeletePrizes && prizes.length > 0 && (
          <div
            data-testid="prize-delete-toolbar"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08] px-3 py-2"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {filteredPrizes.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAllVisible}
                  data-testid="select-all-prizes-btn"
                  className="min-h-[32px] px-2.5 rounded-lg hud-action-tile text-[10.5px] font-extrabold text-slate-700 dark:text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {allVisibleSelected ? (
                    <CheckSquare className="w-3.5 h-3.5 text-purple-600 dark:text-[#C084FC]" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-500 dark:text-[#9CA8C7]" />
                  )}
                  <span>
                    {allVisibleSelected
                      ? 'إلغاء تحديد المعروض'
                      : `تحديد المعروض (${filteredPrizes.length})`}
                  </span>
                </button>
              )}

              {selectedActiveCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    requestDeleteIds(
                      Array.from(selectedIds),
                      'حذف أكواد الجوائز المحددة'
                    )
                  }
                  data-testid="delete-selected-prizes-btn"
                  className="min-h-[32px] px-2.5 rounded-lg bg-rose-500/14 dark:bg-rose-500/20 border border-rose-500/45 dark:border-rose-400/50 text-[10.5px] font-black text-rose-700 dark:text-rose-200 inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف المحدد ({selectedActiveCount})</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {filteredPrizes.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    requestDeleteIds(
                      visibleIds,
                      statusFilter === 'ALL'
                        ? 'حذف كل قائمة الأكواد المدخلة'
                        : `حذف قائمة (${prizeStatusArabicLabel(statusFilter)})`
                    )
                  }
                  data-testid="delete-filtered-prize-list-btn"
                  className="min-h-[32px] px-2.5 rounded-lg hud-action-tile hud-action-tile-danger text-[10.5px] font-black text-rose-700 dark:text-rose-300 inline-flex items-center gap-1 cursor-pointer tabular-nums"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>
                    {statusFilter === 'ALL'
                      ? `حذف القائمة بالكامل (${filteredPrizes.length})`
                      : `حذف القائمة المعروضة (${filteredPrizes.length})`}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {filteredPrizes.length === 0 ? (
          <div className="rounded-2xl hud-subpanel p-6 text-center text-xs text-slate-600 dark:text-[#9CA8C7]">
            {categoryFilter === 'NEW_USER_WELCOME'
              ? 'لا توجد كروت في مخزون جوائز المستخدمين الجدد ضمن هذه الحالة حالياً.'
              : categoryFilter === 'PREDICTION_PRIZE'
                ? 'لا توجد كروت في خزنة جوائز التوقعات ضمن هذه الحالة حالياً.'
                : categoryFilter === 'GAME_PRIZE'
                  ? 'لا توجد كروت في مخزون جوائز اللعبة ضمن هذه الحالة حالياً.'
                  : 'لا توجد كروت جوائز في هذا التصنيف حالياً.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[360px] overflow-y-auto pe-1">
            {filteredPrizes.map((item) => {
              const isSelected = selectedIds.has(item.id);
              const itemCategory = normalizePrizeCategory(item.prizeCategory);
              return (
                <div
                  key={item.id}
                  data-testid={`prize-inventory-row-${item.id}`}
                  data-prize-category={itemCategory}
                  className={`rounded-xl hud-subpanel p-3 flex flex-wrap items-center justify-between gap-2 ${
                    isSelected
                      ? 'border-purple-500/55 dark:border-[#C084FC]/55 bg-purple-500/[0.06] dark:bg-[#C084FC]/[0.06]'
                      : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {onDeletePrizes && (
                      <button
                        type="button"
                        onClick={() => toggleSelectId(item.id)}
                        aria-label={`تحديد كرت الجائزة ${item.maskedCode}`}
                        data-testid={`select-prize-${item.id}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 dark:text-[#9CA8C7] hover:text-purple-600 dark:hover:text-[#C084FC] cursor-pointer shrink-0"
                      >
                        {isSelected ? (
                          <CheckSquare className="w-4 h-4 text-purple-600 dark:text-[#C084FC]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          dir="ltr"
                          className="font-mono text-xs sm:text-sm font-black text-slate-900 dark:text-white"
                        >
                          {item.maskedCode}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-black border ${INVENTORY_STATUS_BADGE[item.status]}`}
                        >
                          {prizeStatusArabicLabel(item.status)}
                        </span>
                        <span
                          className={`text-[10px] font-extrabold ${
                            itemCategory === 'NEW_USER_WELCOME'
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : itemCategory === 'PREDICTION_PRIZE'
                                ? 'text-[#9E7835] dark:text-[#E8C98F]'
                                : 'text-purple-700 dark:text-[#C084FC]'
                          }`}
                        >
                          · {prizeCategoryArabicLabel(itemCategory)}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7] truncate">
                        {item.prizeProfile}
                        {item.assignedToName ? ` · مخصص لـ ${item.assignedToName}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {item.status === 'AVAILABLE' &&
                      canTransitionPrizeStatus('AVAILABLE', 'RESERVED') && (
                        <button
                          type="button"
                          disabled={statusBusyId === item.id}
                          onClick={() =>
                            void handleStatusTransition(item.id, 'RESERVED')
                          }
                          className="h-7 px-2.5 rounded-lg hud-action-tile text-[10px] font-bold text-amber-700 dark:text-amber-200 cursor-pointer disabled:opacity-50"
                        >
                          حجز مؤقت
                        </button>
                      )}
                    {item.status === 'ASSIGNED' &&
                      canTransitionPrizeStatus('ASSIGNED', 'DELIVERED') && (
                        <button
                          type="button"
                          disabled={statusBusyId === item.id}
                          onClick={() =>
                            void handleStatusTransition(item.id, 'DELIVERED')
                          }
                          className="h-7 px-2.5 rounded-lg hud-action-tile text-[10px] font-bold text-[#9E7835] dark:text-[#E8C98F] cursor-pointer disabled:opacity-50"
                        >
                          تأكيد التسليم
                        </button>
                      )}
                    {item.status === 'DELIVERED' &&
                      canTransitionPrizeStatus('DELIVERED', 'REDEEMED') && (
                        <button
                          type="button"
                          disabled={statusBusyId === item.id}
                          onClick={() =>
                            void handleStatusTransition(item.id, 'REDEEMED')
                          }
                          className="h-7 px-2.5 rounded-lg hud-action-tile text-[10px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-50"
                        >
                          تم التفعيل
                        </button>
                      )}
                    {onDeletePrizes && (
                      <button
                        type="button"
                        onClick={() =>
                          requestDeleteIds(
                            [item.id],
                            `حذف كرت الجائزة (${item.maskedCode})`
                          )
                        }
                        aria-label={`حذف كرت الجائزة ${item.maskedCode}`}
                        data-testid={`delete-prize-${item.id}`}
                        className="w-7 h-7 rounded-lg hud-action-tile hud-action-tile-danger text-rose-600 dark:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-prize-delete-title"
          data-testid="confirm-delete-prizes-dialog"
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
        >
          <div className="w-full max-w-md rounded-[24px] hud-glass-panel border border-rose-500/45 dark:border-rose-400/45 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-xl bg-rose-500/16 dark:bg-rose-500/20 border border-rose-500/45 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div>
                  <h4
                    id="confirm-prize-delete-title"
                    className="text-sm font-black text-slate-900 dark:text-white"
                  >
                    {pendingDelete.title}
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7] tabular-nums">
                    سيتم حذف {pendingDelete.summary.total} كود جائزة من المخزون
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                aria-label="إغلاق نافذة التأكيد"
                className="w-8 h-8 rounded-lg hud-action-tile text-slate-600 dark:text-[#9CA8C7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-xl hud-subpanel p-2.5">
                <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                  غير مصروفة (متاح / محجوز)
                </div>
                <div className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {pendingDelete.summary.availableOrReserved}
                </div>
              </div>
              <div className="rounded-xl hud-subpanel p-2.5">
                <div className="text-[10px] text-slate-600 dark:text-[#9CA8C7]">
                  مصروفة (مخصصة / مسلّمة)
                </div>
                <div className="text-base font-black font-mono text-rose-700 dark:text-rose-300 tabular-nums">
                  {pendingDelete.summary.distributed}
                </div>
              </div>
            </div>

            {pendingDelete.summary.distributed > 0 && (
              <div className="rounded-xl bg-rose-500/12 dark:bg-rose-500/16 border border-rose-500/40 dark:border-rose-400/40 px-3 py-2.5 text-[11px] font-bold text-rose-800 dark:text-rose-200 leading-relaxed">
                تنبيه: يتضمن التحديد {pendingDelete.summary.distributed} كوداً مصروفاً أو مخصصاً لفائزين؛ سيتم حذفها من المخزون مع الإبقاء على سجل الفائزين التاريخي دون كسر.
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setPendingDelete(null)}
                data-testid="cancel-delete-prizes-btn"
                className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-bold text-slate-600 dark:text-[#9CA8C7] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleConfirmDelete()}
                data-testid="confirm-delete-prizes-btn"
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 tabular-nums"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deleteBusy
                    ? 'جاري الحذف...'
                    : `تأكيد الحذف (${pendingDelete.summary.total})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

