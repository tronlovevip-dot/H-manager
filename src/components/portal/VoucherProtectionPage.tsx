import { ArrowRight, ShieldCheck } from 'lucide-react';
import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  VoucherGuardBlockRecord,
  VoucherGuardRecord,
  VoucherGuardSessionRecord,
} from '../../types/nitroFeatures';
import { AndroidBridge } from '../../utils/androidBridge';
import { MultiUseProtectionView } from './MultiUseProtectionView';

interface VoucherProtectionPageProps {
  ownedGuards: VoucherGuardRecord[];
  activeConnectedSessions: VoucherGuardSessionRecord[];
  incidents: MultiUseIncidentRecord[];
  blocks: VoucherGuardBlockRecord[];
  allowedActorKeys: string[];
  archivedRejectedNotices: RejectedVoucherAnalysisReport[];
  isBusy: boolean;
  onBack: () => void;
  onIncidentAction: (
    incident: MultiUseIncidentRecord,
    action: 'ALLOWED' | 'KICKED' | 'BLOCKED' | 'UNBLOCKED'
  ) => Promise<void> | void;
  onToggleBlock: (
    block: VoucherGuardBlockRecord,
    nextIsActive: boolean
  ) => Promise<void> | void;
  onDeleteArchivedNotice: (id: string) => Promise<void> | void;
}

export function VoucherProtectionPage({
  ownedGuards,
  activeConnectedSessions,
  incidents,
  blocks,
  allowedActorKeys,
  archivedRejectedNotices,
  isBusy,
  onBack,
  onIncidentAction,
  onToggleBlock,
  onDeleteArchivedNotice,
}: VoucherProtectionPageProps) {
  const otherSessionsCount = activeConnectedSessions.filter((sess) => {
    const guard = ownedGuards.find(
      (g) => g.voucherHash.toLowerCase() === sess.voucherHash.toLowerCase()
    );
    const sessUid = (sess.actorUid || '').trim();
    const ownerUid = (guard?.ownerUid || '').trim();
    if (!guard) return Boolean(sessUid);
    return !sessUid || sessUid !== ownerUid;
  }).length;

  const activeBlocksCount = blocks.filter((b) => b.isActive).length;

  return (
    <div
      dir="rtl"
      data-testid="voucher-protection-page"
      className="space-y-4"
    >
      <section className="relative overflow-hidden rounded-[24px] glass-tier-1 glass-specular-edge glass-accent-cyan p-4 sm:p-5 space-y-4">
        <div className="nn-hairline-top-cyan" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-purple-500/14 dark:bg-[#C084FC]/12 border border-purple-500/35 dark:border-[#C084FC]/30 flex items-center justify-center text-purple-700 dark:text-[#C084FC] shrink-0">
              <ShieldCheck className="w-5 h-5" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="nn-eyebrow text-purple-700/85 dark:text-[#C084FC]/85">
                DEDICATED SECURITY HUB
              </div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-[#F4F6FB]">
                حماية الكروت
              </h1>
              <p className="text-xs text-slate-600 dark:text-[#8E9BB0] leading-relaxed">
                قسم خاص ومستقل لمراقبة جلسات المستخدمين الآخرين، السماح أو المنع أو الحظر، وسجل الكروت المنتهية
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="voucher-protection-back-btn"
            onClick={() => {
              AndroidBridge.haptic('light');
              onBack();
            }}
            className="min-h-[44px] px-3 rounded-xl glass-tier-3 glass-interactive text-xs font-black text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          >
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
            <span>رجوع</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
          <div className="rounded-xl glass-no-blur border border-slate-200/70 dark:border-white/[0.07] p-3">
            <div className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0]">
              بطاقات محمية
            </div>
            <div className="text-lg font-black text-purple-700 dark:text-[#C084FC] mt-0.5 tabular-nums">
              {ownedGuards.length}
            </div>
          </div>

          <div className="rounded-xl glass-no-blur border border-slate-200/70 dark:border-white/[0.07] p-3">
            <div className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0]">
              جلسات أخرى نشطة
            </div>
            <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
              {otherSessionsCount}
            </div>
          </div>

          <div className="rounded-xl glass-no-blur border border-slate-200/70 dark:border-white/[0.07] p-3">
            <div className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0]">
              تنبيهات مسجلة
            </div>
            <div className="text-lg font-black text-amber-700 dark:text-[#F3D999] mt-0.5 tabular-nums">
              {incidents.length}
            </div>
          </div>

          <div className="rounded-xl glass-no-blur border border-slate-200/70 dark:border-white/[0.07] p-3">
            <div className="text-[11px] font-bold text-slate-500 dark:text-[#8E9BB0]">
              محظورون حالياً
            </div>
            <div className="text-lg font-black text-rose-700 dark:text-rose-300 mt-0.5 tabular-nums">
              {activeBlocksCount}
            </div>
          </div>
        </div>
      </section>

      <MultiUseProtectionView
        ownedGuards={ownedGuards}
        activeConnectedSessions={activeConnectedSessions}
        incidents={incidents}
        blocks={blocks}
        allowedActorKeys={allowedActorKeys}
        archivedRejectedNotices={archivedRejectedNotices}
        isBusy={isBusy}
        onIncidentAction={onIncidentAction}
        onToggleBlock={onToggleBlock}
        onDeleteArchivedNotice={onDeleteArchivedNotice}
      />
    </div>
  );
}
