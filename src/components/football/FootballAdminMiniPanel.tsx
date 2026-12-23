import { useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  Trophy,
  Wrench,
} from 'lucide-react';
import {
  adminSettleFootballPredictions,
  adminSyncFootballFromEspn,
  type FootballLeagueItem,
  type FootballMatchItem,
} from '../../services/footballFirestoreService';
import { getArabicLeagueName } from './footballFormatters';
import { AndroidBridge } from '../../utils/androidBridge';

interface FootballAdminMiniPanelProps {
  isAdmin: boolean;
  leagues?: FootballLeagueItem[];
  currentLeagueSlug?: string;
  currentMatches?: FootballMatchItem[];
  onDataUpdated?: () => void;
}

const FALLBACK_ADMIN_LEAGUES: Array<{ slug: string; name: string }> = [
  { slug: 'eng.1', name: 'الدوري الإنجليزي' },
  { slug: 'esp.1', name: 'الدوري الإسباني' },
  { slug: 'ksa.1', name: 'الدوري السعودي' },
  { slug: 'uefa.champions', name: 'أبطال أوروبا' },
  { slug: 'ita.1', name: 'الدوري الإيطالي' },
  { slug: 'ger.1', name: 'الدوري الألماني' },
  { slug: 'fra.1', name: 'الدوري الفرنسي' },
];

export function FootballAdminMiniPanel({
  isAdmin,
  leagues,
  currentLeagueSlug = 'eng.1',
  currentMatches = [],
  onDataUpdated,
}: FootballAdminMiniPanelProps) {
  const [syncing, setSyncing] = useState(false);
  const [syncAllLeagues, setSyncAllLeagues] = useState(false);
  const [settling, setSettling] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualMode, setManualMode] = useState<'match' | 'champion'>('match');

  // Manual match result override fields
  const [manualLeagueSlug, setManualLeagueSlug] = useState(currentLeagueSlug);
  const [manualEventId, setManualEventId] = useState('');
  const [manualHomeScore, setManualHomeScore] = useState('0');
  const [manualAwayScore, setManualAwayScore] = useState('0');

  // Manual league champion override fields
  const [championTeamId, setChampionTeamId] = useState('');
  const [championTeamName, setChampionTeamName] = useState('');
  const [championBonusPoints, setChampionBonusPoints] = useState('15');

  const [submittingManual, setSubmittingManual] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  if (!isAdmin) return null;

  const leagueOptions =
    leagues && leagues.length > 0
      ? leagues.map((l) => ({ slug: l.slug, name: getArabicLeagueName(l) }))
      : FALLBACK_ADMIN_LEAGUES;

  async function handleSyncEspn() {
    setSyncing(true);
    setStatusMessage(null);
    AndroidBridge.haptic('light');
    const res = await adminSyncFootballFromEspn({
      includeStandings: true,
      includeAllLeagues: syncAllLeagues,
    });
    setSyncing(false);

    if (res.ok) {
      setStatusMessage({
        type: 'success',
        text: `تمت مزامنة ${res.syncedScoreboards?.length ?? 0} بطولة و${res.syncedStandings?.length ?? 0} جدول ترتيب بنجاح (${res.writtenDocsCount ?? 0} وثيقة في الكاش).`,
      });
      onDataUpdated?.();
    } else {
      setStatusMessage({
        type: 'error',
        text: res.error || 'تعذر تحديث الكاش من ملف matches.json حالياً.',
      });
    }
  }

  async function handleAutoSettle() {
    setSettling(true);
    setStatusMessage(null);
    AndroidBridge.haptic('light');
    const res = await adminSettleFootballPredictions({});
    setSettling(false);

    if (res.ok) {
      setStatusMessage({
        type: 'success',
        text: `تمت تسوية ${res.settledPredictionsCount ?? 0} توقعاً وتوزيع ${res.totalPointsDistributed ?? 0} نقطة وتحديث قائمة المتصدرين (${res.leaderboardCount ?? 0}).`,
      });
      onDataUpdated?.();
    } else {
      setStatusMessage({
        type: 'error',
        text: res.error || 'تعذر تسوية المباريات المنتهية حالياً.',
      });
    }
  }

  async function handleManualOverrideSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingManual(true);
    setStatusMessage(null);
    AndroidBridge.haptic('light');

    if (manualMode === 'match') {
      const cleanEventId = manualEventId.trim();
      const homeScore = Number(manualHomeScore);
      const awayScore = Number(manualAwayScore);
      if (!cleanEventId || !Number.isInteger(homeScore) || !Number.isInteger(awayScore) || homeScore < 0 || awayScore < 0) {
        setSubmittingManual(false);
        setStatusMessage({
          type: 'error',
          text: 'يرجى إدخال معرف المباراة ونتيجة صحيحة (أرقام صحيحة موجبة).',
        });
        return;
      }

      const res = await adminSettleFootballPredictions({
        manualResult: {
          leagueSlug: manualLeagueSlug,
          eventId: cleanEventId,
          homeScore,
          awayScore,
        },
      });
      setSubmittingManual(false);
      if (res.ok) {
        setStatusMessage({
          type: 'success',
          text: `تم اعتماد النتيجة (${homeScore} - ${awayScore}) وتسوية ${res.settledPredictionsCount ?? 0} توقعاً وتوزيع ${res.totalPointsDistributed ?? 0} نقطة.`,
        });
        onDataUpdated?.();
      } else {
        setStatusMessage({
          type: 'error',
          text: res.error || 'تعذر اعتماد نتيجة المباراة يدوياً.',
        });
      }
      return;
    }

    // Champion override
    const cleanTeamId = championTeamId.trim();
    const cleanTeamName = championTeamName.trim();
    const bonus = Number(championBonusPoints);
    if (!cleanTeamId || cleanTeamName.length < 2 || !Number.isInteger(bonus) || bonus < 1 || bonus > 100) {
      setSubmittingManual(false);
      setStatusMessage({
        type: 'error',
        text: 'يرجى إدخال معرف الفريق البطل واسمه ونقاط المكافأة (1 إلى 100).',
      });
      return;
    }

    const res = await adminSettleFootballPredictions({
      manualChampion: {
        leagueSlug: manualLeagueSlug,
        championTeamId: cleanTeamId,
        championTeamName: cleanTeamName,
        bonusPoints: bonus,
      },
    });
    setSubmittingManual(false);

    if (res.ok) {
      setStatusMessage({
        type: 'success',
        text: `تم اعتماد بطل البطولة (${cleanTeamName}) وتوزيع ${res.totalPointsDistributed ?? 0} نقطة على ${res.settledPredictionsCount ?? 0} توقعاً.`,
      });
      onDataUpdated?.();
    } else {
      setStatusMessage({
        type: 'error',
        text: res.error || 'تعذر اعتماد بطل البطولة يدوياً.',
      });
    }
  }

  return (
    <section
      dir="rtl"
      data-testid="football-admin-mini-panel"
      aria-label="إدارة توقعات المباريات (صلاحية الأدمن)"
      className="cyber-card rounded-[22px] p-4 sm:p-5 space-y-3.5 border border-violet-500/35 dark:border-[#C084FC]/35"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-violet-500/15 dark:bg-[#8B5CF6]/20 border border-violet-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-violet-700 dark:text-[#C4B5FD] shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
              إدارة مباريات كرة القدم والتوقعات
            </h3>
            <p className="text-[11px] font-medium text-slate-500 dark:text-[#94A3B8]">
              يتم تحديث ملف المباريات matches.json تلقائياً كل 15 دقيقة عبر GitHub Actions و jsDelivr — أدوات اختيارية للتحديث الفوري والتسوية والاعتماد اليدوي
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={syncAllLeagues}
            onChange={(e) => setSyncAllLeagues(e.target.checked)}
            className="rounded border-slate-300 dark:border-white/20 accent-sky-600"
          />
          <span>مزامنة كل الـ 17 بطولة</span>
        </label>
      </div>

      {/* Primary 2 Admin Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={syncing || settling}
          data-testid="admin-football-sync-btn"
          onClick={() => void handleSyncEspn()}
          className="min-h-[44px] px-3.5 rounded-xl bg-gradient-to-l from-sky-600 to-indigo-600 dark:from-[#00E5FF] dark:to-[#38BDF8] text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-transform active:scale-[0.985]"
        >
          <RefreshCw className={`w-4 h-4 shrink-0 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? 'جاري التحديث من matches.json...' : 'تحديث كاش المباريات من matches.json'}</span>
        </button>

        <button
          type="button"
          disabled={settling || syncing}
          data-testid="admin-football-settle-btn"
          onClick={() => void handleAutoSettle()}
          className="min-h-[44px] px-3.5 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 dark:from-emerald-400 dark:to-teal-300 text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 transition-transform active:scale-[0.985]"
        >
          <Award className="w-4 h-4 shrink-0" />
          <span>
            {settling
              ? 'جاري التسوية وتوزيع النقاط...'
              : 'تسوية المباريات المنتهية وتوزيع النقاط'}
          </span>
        </button>
      </div>

      {/* Collapsible Manual Override Fallback */}
      <div className="pt-1 border-t border-slate-200/70 dark:border-white/[0.08]">
        <button
          type="button"
          data-testid="admin-football-manual-toggle"
          onClick={() => setManualOpen((v) => !v)}
          className="w-full min-h-[40px] px-2 rounded-xl flex items-center justify-between gap-2 text-xs font-extrabold text-violet-700 dark:text-[#C4B5FD] hover:bg-violet-500/8 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <Wrench className="w-3.5 h-3.5 shrink-0" />
            <span>اعتماد نتيجة مباراة أو بطل دوري يدوياً (خطة بديلة)</span>
          </span>
          {manualOpen ? (
            <ChevronUp className="w-4 h-4 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0" />
          )}
        </button>

        {manualOpen && (
          <form
            onSubmit={(e) => void handleManualOverrideSubmit(e)}
            data-testid="admin-football-manual-form"
            className="mt-3 p-3.5 rounded-2xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08] space-y-3"
          >
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/80 dark:bg-white/[0.05]">
              <button
                type="button"
                onClick={() => setManualMode('match')}
                className={`min-h-[38px] rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                  manualMode === 'match'
                    ? 'bg-slate-900 text-white dark:bg-[#00E5FF] dark:text-slate-950'
                    : 'text-slate-600 dark:text-[#B4C0DC]'
                }`}
              >
                اعتماد نتيجة مباراة
              </button>
              <button
                type="button"
                onClick={() => setManualMode('champion')}
                className={`min-h-[38px] rounded-lg text-xs font-extrabold cursor-pointer transition-colors ${
                  manualMode === 'champion'
                    ? 'bg-slate-900 text-white dark:bg-[#C084FC] dark:text-slate-950'
                    : 'text-slate-600 dark:text-[#B4C0DC]'
                }`}
              >
                اعتماد بطل دوري
              </button>
            </div>

            {/* League Selector */}
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                البطولة
              </label>
              <select
                value={manualLeagueSlug}
                onChange={(e) => setManualLeagueSlug(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-xs font-bold text-slate-900 dark:text-white"
              >
                {leagueOptions.map((opt) => (
                  <option key={opt.slug} value={opt.slug}>
                    {opt.name} ({opt.slug})
                  </option>
                ))}
              </select>
            </div>

            {manualMode === 'match' ? (
              <>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                    معرف المباراة (Event ID)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={manualEventId}
                    onChange={(e) => setManualEventId(e.target.value)}
                    placeholder="مثال: 704512"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-xs font-mono text-slate-900 dark:text-white"
                  />
                  {currentMatches.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {currentMatches.slice(0, 4).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setManualLeagueSlug(m.leagueSlug || manualLeagueSlug);
                            setManualEventId(m.id);
                            if (m.homeScore != null) setManualHomeScore(String(m.homeScore));
                            if (m.awayScore != null) setManualAwayScore(String(m.awayScore));
                          }}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.10] text-[10px] font-bold text-slate-700 dark:text-[#CBD5E1] cursor-pointer"
                        >
                          {m.homeTeam.abbreviation || m.homeTeam.name.slice(0, 8)} ×{' '}
                          {m.awayTeam.abbreviation || m.awayTeam.name.slice(0, 8)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                      أهداف المستضيف
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={manualHomeScore}
                      onChange={(e) => setManualHomeScore(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-sm font-black tabular-nums text-center text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                      أهداف الضيف
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      value={manualAwayScore}
                      onChange={(e) => setManualAwayScore(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-sm font-black tabular-nums text-center text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                    معرف الفريق البطل
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={championTeamId}
                    onChange={(e) => setChampionTeamId(e.target.value)}
                    placeholder="مثال: 86"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                    اسم الفريق البطل
                  </label>
                  <input
                    type="text"
                    value={championTeamName}
                    onChange={(e) => setChampionTeamName(e.target.value)}
                    placeholder="مثال: Real Madrid"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-[#B4C0DC]">
                    نقاط المكافأة
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={championBonusPoints}
                    onChange={(e) => setChampionBonusPoints(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white dark:bg-[#0B1020] border border-slate-300 dark:border-white/[0.14] text-sm font-black tabular-nums text-center text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submittingManual}
              data-testid="admin-football-manual-submit-btn"
              className="w-full min-h-[44px] rounded-xl arch-cta text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Trophy className="w-4 h-4 shrink-0" />
              <span>
                {submittingManual
                  ? 'جاري الاعتماد والتسوية...'
                  : manualMode === 'match'
                  ? 'اعتماد نتيجة المباراة وتسوية التوقعات'
                  : 'اعتماد بطل الدوري وتوزيع المكافأة'}
              </span>
            </button>
          </form>
        )}
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div
          role="status"
          data-testid="admin-football-status-banner"
          className={`rounded-xl p-3 text-xs font-bold flex items-center gap-2 border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-500/12 border-rose-500/35 text-rose-800 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}
    </section>
  );
}
