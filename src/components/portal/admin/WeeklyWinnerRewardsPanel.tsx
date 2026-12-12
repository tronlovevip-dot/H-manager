import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Gift,
  Plus,
  Send,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  WeeklyPrizeCodeRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerDeliveryRecord,
  WeeklyWinnerRewardConfig,
  WeeklyWinnerShowcaseConfig,
} from '../../../types/nitroFeatures';
import { formatDataVolumeMbGb } from '../../../utils/topConsumersLogic';
import {
  buildWeeklyDeliveryId,
  DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
  DEFAULT_WEEKLY_GIFT_LABEL,
  formatWeekRangeLabelAr,
} from '../../../utils/weeklyWinnerRewardsLogic';
import { AndroidBridge } from '../../../utils/androidBridge';

interface WeeklyWinnerRewardsPanelProps {
  latestFinalizedArchive: WeeklyTopConsumerArchiveRecord | null;
  showcase: WeeklyWinnerShowcaseConfig;
  rewardConfig: WeeklyWinnerRewardConfig;
  prizeCodes: WeeklyPrizeCodeRecord[];
  deliveries: WeeklyWinnerDeliveryRecord[];
  onToggleHomeVisibility: (nextVisible: boolean) => Promise<void> | void;
  onSaveRewardConfig: (next: {
    autoSendEnabled: boolean;
    giftLabel: string;
    messageTemplate: string;
  }) => Promise<void> | void;
  onAddPrizeCodes: (
    rawText: string,
    label: string
  ) => Promise<{ addedCount: number; duplicateCount: number; invalidLines: string[] }>;
  onDeletePrizeCode: (codeId: string) => Promise<void> | void;
  onSendPrizeNowForArchive: (
    archive: WeeklyTopConsumerArchiveRecord
  ) => Promise<{ sentCount: number; outOfStockCount: number }>;
}

type CodeFilter = 'AVAILABLE' | 'SENT' | 'ALL';

export function WeeklyWinnerRewardsPanel({
  latestFinalizedArchive,
  showcase,
  rewardConfig,
  prizeCodes,
  deliveries,
  onToggleHomeVisibility,
  onSaveRewardConfig,
  onAddPrizeCodes,
  onDeletePrizeCode,
  onSendPrizeNowForArchive,
}: WeeklyWinnerRewardsPanelProps) {
  const [rawCodesInput, setRawCodesInput] = useState('');
  const [codeLabelInput, setCodeLabelInput] = useState(
    rewardConfig.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL
  );
  const [templateInput, setTemplateInput] = useState(
    rewardConfig.messageTemplate || DEFAULT_WEEKLY_CONGRATS_TEMPLATE
  );
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [filter, setFilter] = useState<CodeFilter>('AVAILABLE');
  const [revealCodes, setRevealCodes] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const availableCount = useMemo(
    () => prizeCodes.filter((c) => c.status === 'AVAILABLE').length,
    [prizeCodes]
  );
  const sentCount = useMemo(
    () => prizeCodes.filter((c) => c.status === 'SENT').length,
    [prizeCodes]
  );

  const filteredCodes = useMemo(() => {
    if (filter === 'ALL') return prizeCodes;
    return prizeCodes.filter((c) => c.status === filter);
  }, [prizeCodes, filter]);

  const deliveryIdSet = useMemo(
    () => new Set(deliveries.map((d) => d.deliveryId)),
    [deliveries]
  );

  const pendingLatestWinners = useMemo(() => {
    if (!latestFinalizedArchive || latestFinalizedArchive.winners.length === 0) {
      return [];
    }
    return latestFinalizedArchive.winners.filter(
      (w) => !deliveryIdSet.has(buildWeeklyDeliveryId(latestFinalizedArchive.weekId, w.uid))
    );
  }, [latestFinalizedArchive, deliveryIdSet]);

  async function handleToggleVisibility() {
    if (busyAction) return;
    setBusyAction('visibility');
    setFeedback(null);
    try {
      AndroidBridge.haptic('light');
      await onToggleHomeVisibility(!showcase.isVisible);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleAutoSend() {
    if (busyAction) return;
    setBusyAction('autosend');
    setFeedback(null);
    try {
      AndroidBridge.haptic('light');
      await onSaveRewardConfig({
        autoSendEnabled: !rewardConfig.autoSendEnabled,
        giftLabel: codeLabelInput.trim() || rewardConfig.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL,
        messageTemplate:
          templateInput.trim() || rewardConfig.messageTemplate || DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveTemplate() {
    if (busyAction) return;
    setBusyAction('template');
    setFeedback(null);
    try {
      await onSaveRewardConfig({
        autoSendEnabled: rewardConfig.autoSendEnabled,
        giftLabel: codeLabelInput.trim() || DEFAULT_WEEKLY_GIFT_LABEL,
        messageTemplate: templateInput.trim() || DEFAULT_WEEKLY_CONGRATS_TEMPLATE,
      });
      setFeedback('تم حفظ إعدادات نص التهنئة ووصف الجائزة.');
      setShowTemplateEditor(false);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubmitCodes() {
    if (!rawCodesInput.trim() || busyAction) return;
    setBusyAction('add-codes');
    setFeedback(null);
    try {
      const res = await onAddPrizeCodes(
        rawCodesInput,
        codeLabelInput.trim() || rewardConfig.giftLabel || DEFAULT_WEEKLY_GIFT_LABEL
      );
      if (res.addedCount > 0) {
        setRawCodesInput('');
      }
      const parts: string[] = [];
      if (res.addedCount > 0) parts.push(`تمت إضافة ${res.addedCount} كود`);
      if (res.duplicateCount > 0) parts.push(`تجاهل ${res.duplicateCount} مكرر`);
      if (res.invalidLines.length > 0) parts.push(`${res.invalidLines.length} سطر غير صالح`);
      setFeedback(parts.join(' · ') || 'لم يتم العثور على أكواد صالحة للإضافة.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleManualSendLatest() {
    if (!latestFinalizedArchive || busyAction) return;
    setBusyAction('manual-send');
    setFeedback(null);
    try {
      const res = await onSendPrizeNowForArchive(latestFinalizedArchive);
      if (res.sentCount > 0) {
        setFeedback(
          res.outOfStockCount > 0
            ? `تم إرسال ${res.sentCount} كود وبقي ${res.outOfStockCount} فائز بانتظار أكواد إضافية.`
            : `تم إرسال كود الجائزة إلى ${res.sentCount} فائز عبر صندوق الدعم وحسابه بنجاح.`
        );
      } else if (res.outOfStockCount > 0) {
        setFeedback('صندوق الأكواد فارغ حالياً — أضف كوداً أولاً ثم اضغط الإرسال.');
      } else {
        setFeedback('تم تسليم الجائزة لجميع فائزي هذا الأسبوع مسبقاً.');
      }
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyCode(rec: WeeklyPrizeCodeRecord) {
    try {
      await navigator.clipboard.writeText(rec.code);
    } catch {
      // ignore
    }
    setCopiedId(rec.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === rec.id ? null : prev)), 1600);
  }

  const latestWinnerNames = latestFinalizedArchive?.winners
    .map((w) => w.customerName)
    .join(' • ');
  const latestWeekLabel = latestFinalizedArchive
    ? formatWeekRangeLabelAr(
        latestFinalizedArchive.startYmd,
        latestFinalizedArchive.endYmd
      )
    : null;

  return (
    <section
      aria-label="التحكم في عرض الفائز وصندوق أكواد الجوائز"
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1426] p-4 sm:p-5 space-y-5"
    >
      {/* 1. Home Display Toggle + Auto-Send Prize Toggle */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Gift className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>عرض الفائز بالرئيسية وجائزة الكود التلقائية</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تحكّم بظهور اسم الفائز تحت زر «إيقاف تحديثات جوجل» وأتمتة إرسال أكواد الجوائز.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Toggle A: Show / Hide Winner on Home */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>عرض الفائز في الصفحة الرئيسية</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                {showcase.isVisible
                  ? latestWinnerNames
                    ? `يظهر حالياً: ${latestWinnerNames}`
                    : 'مفعّل — سيظهر تلقائياً عند اعتماد أول أسبوع'
                  : 'مخفي عن الصفحة الرئيسية للزوار والمشتركين'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={showcase.isVisible}
              disabled={busyAction === 'visibility'}
              onClick={handleToggleVisibility}
              data-testid="toggle-home-winner-visibility"
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-black transition-colors shrink-0 cursor-pointer border ${
                showcase.isVisible
                  ? 'bg-amber-500/15 dark:bg-amber-400/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'
              }`}
            >
              {showcase.isVisible ? 'ظاهر بالرئيسية' : 'مخفي'}
            </button>
          </div>

          {/* Toggle B: Auto-Send Prize Code */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>إرسال كود جائزة تلقائياً للفائز</span>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                {rewardConfig.autoSendEnabled
                  ? `مفعّل · متاح ${availableCount} كود للإرسال التلقائي`
                  : 'متوقف — يمكنك التفعيل أو الإرسال يدوياً من الصندوق'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={rewardConfig.autoSendEnabled}
              disabled={busyAction === 'autosend'}
              onClick={handleToggleAutoSend}
              data-testid="toggle-auto-send-weekly-prize"
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-black transition-colors shrink-0 cursor-pointer border ${
                rewardConfig.autoSendEnabled
                  ? 'bg-emerald-500/15 dark:bg-emerald-400/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-white/15 text-slate-600 dark:text-slate-300'
              }`}
            >
              {rewardConfig.autoSendEnabled ? 'إرسال تلقائي مفعّل' : 'متوقف'}
            </button>
          </div>
        </div>

        {/* Pending Undelivered Finalized Winner Bar */}
        {latestFinalizedArchive && pendingLatestWinners.length > 0 && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-50/70 dark:bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-xs">
              <p className="font-extrabold text-amber-900 dark:text-amber-200">
                فائز أسبوع {latestWeekLabel} لم يستلم كود جائزة بعد ({pendingLatestWinners.map((w) => w.customerName).join(' • ')})
              </p>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-200/75 mt-0.5">
                الاستهلاك:{' '}
                <span dir="ltr" className="font-mono tabular-nums font-bold">
                  {formatDataVolumeMbGb(pendingLatestWinners[0].totalBytes)}
                </span>{' '}
                · الأكواد المتاحة بالصندوق:{' '}
                <span className="font-mono tabular-nums font-bold">{availableCount}</span>
              </p>
            </div>
            <button
              type="button"
              disabled={availableCount === 0 || busyAction === 'manual-send'}
              onClick={handleManualSendLatest}
              className="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>إرسال كود الجائزة الآن</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Dedicated Weekly Prize Codes Box */}
      <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-black text-slate-900 dark:text-white">
              صندوق أكواد جوائز الفائز الأسبوعي
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              أدخل كوداً واحداً أو الصق عدة أكواد (كود في كل سطر)؛ يُسحب الأقدم تلقائياً دون تكرار.
            </p>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums flex items-center gap-2">
            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
              متاح: {availableCount}
            </span>
            <span aria-hidden="true">·</span>
            <span>مُرسل: {sentCount}</span>
            <span aria-hidden="true">·</span>
            <span>الإجمالي: {prizeCodes.length}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="sm:col-span-2">
            <label
              htmlFor="weekly-prize-codes-input"
              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
            >
              الأكواد (كود في كل سطر)
            </label>
            <textarea
              id="weekly-prize-codes-input"
              data-testid="weekly-prize-codes-textarea"
              rows={3}
              dir="ltr"
              value={rawCodesInput}
              onChange={(e) => setRawCodesInput(e.target.value)}
              placeholder={'88442211\n99331100\nNITRO-5GB-2026'}
              className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-black/30 px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
            />
          </div>

          <div className="flex flex-col justify-between gap-2">
            <div>
              <label
                htmlFor="weekly-prize-label-input"
                className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
              >
                وصف الجائزة / الباقة
              </label>
              <input
                id="weekly-prize-label-input"
                type="text"
                value={codeLabelInput}
                onChange={(e) => setCodeLabelInput(e.target.value)}
                placeholder="مثال: كرت 5 جيجا مجاني"
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-white/15 bg-slate-50 dark:bg-black/30 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/50"
              />
            </div>

            <button
              type="button"
              disabled={!rawCodesInput.trim() || busyAction === 'add-codes'}
              onClick={handleSubmitCodes}
              data-testid="add-weekly-prize-codes-btn"
              className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-slate-950 disabled:opacity-50 text-xs font-black px-4 py-2 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة إلى الصندوق</span>
            </button>
          </div>
        </div>

        {/* Optional Congrats Template Customizer */}
        <div>
          <button
            type="button"
            onClick={() => setShowTemplateEditor((v) => !v)}
            className="text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
          >
            {showTemplateEditor ? 'إخفاء تخصيص رسالة التهنئة' : 'تخصيص رسالة التهنئة المرسلة مع الكود'}
          </button>

          {showTemplateEditor && (
            <div className="mt-2 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.02] p-3 space-y-2">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                استخدم الرمز <span dir="ltr" className="font-mono font-bold">{'{CODE}'}</span> ليتم استبداله تلقائياً بكود الجائزة.
              </p>
              <textarea
                rows={2}
                value={templateInput}
                onChange={(e) => setTemplateInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-white/15 bg-white dark:bg-black/30 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500/50"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={busyAction === 'template'}
                  onClick={handleSaveTemplate}
                  className="min-h-[40px] px-4 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer"
                >
                  حفظ نص التهنئة
                </button>
              </div>
            </div>
          )}
        </div>

        {feedback && (
          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
            {feedback}
          </p>
        )}

        {/* Filter Bar + Codes Table */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05]">
            {(['AVAILABLE', 'SENT', 'ALL'] as CodeFilter[]).map((key) => {
              const label =
                key === 'AVAILABLE'
                  ? `المتاحة (${availableCount})`
                  : key === 'SENT'
                  ? `المرسلة (${sentCount})`
                  : `الكل (${prizeCodes.length})`;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    filter === key
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setRevealCodes((v) => !v)}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/10 text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer"
          >
            {revealCodes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{revealCodes ? 'إخفاء الأكواد' : 'كشف الأكواد'}</span>
          </button>
        </div>

        {filteredCodes.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-3 text-center">
            {filter === 'AVAILABLE'
              ? 'لا توجد أكواد متاحة في الصندوق حالياً — أضف أكواداً أعلاه لتفعيل الجائزة التلقائية.'
              : 'لا توجد أكواد ضمن هذه الفئة حالياً.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-white/10 rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden max-h-64 overflow-y-auto">
            {filteredCodes.map((rec) => (
              <div
                key={rec.id}
                className="px-3 py-2.5 flex items-center justify-between gap-3 bg-white dark:bg-transparent hover:bg-slate-50/80 dark:hover:bg-white/[0.02]"
              >
                <div className="min-w-0">
                  <p
                    dir="ltr"
                    className="font-mono tabular-nums text-xs font-black text-slate-900 dark:text-white text-right"
                  >
                    {revealCodes ? rec.code : rec.maskedCode}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    <span>{rec.label || DEFAULT_WEEKLY_GIFT_LABEL}</span>
                    <span aria-hidden="true"> · </span>
                    {rec.status === 'SENT' ? (
                      <span className="text-amber-700 dark:text-amber-300 font-semibold">
                        أُرسل إلى {rec.assignedWinnerName || 'فائز'} ({rec.assignedWeekId || '—'})
                      </span>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                        متاح للإرسال
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyCode(rec)}
                    aria-label="نسخ الكود"
                    className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                  >
                    {copiedId === rec.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {rec.status !== 'SENT' && (
                    <button
                      type="button"
                      onClick={() => onDeletePrizeCode(rec.id)}
                      aria-label="حذف الكود"
                      className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
