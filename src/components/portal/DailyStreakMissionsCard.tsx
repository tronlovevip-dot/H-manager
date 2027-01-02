import { useEffect, useMemo, useState } from 'react';
import { Check, CheckCircle2, Circle, Flame, Loader2 } from 'lucide-react';
import {
  computeDailyStreakSummary,
  evaluateDailyMissions,
  loadLocalDailyCheckIns,
} from '../../utils/dailyStreakLogic';
import {
  fetchUserDailyCheckInKeys,
  recordTodayDailyCheckIn,
} from '../../services/dailyStreakService';
import { AndroidBridge } from '../../utils/androidBridge';

interface DailyStreakMissionsCardProps {
  userUid: string;
  todayPredictionsCount: number;
  hasAvailableNitroPoints: boolean;
  onOpenPointsHistory?: () => void;
}

export function DailyStreakMissionsCard({
  userUid,
  todayPredictionsCount,
  hasAvailableNitroPoints,
  onOpenPointsHistory,
}: DailyStreakMissionsCardProps) {
  const [checkInKeys, setCheckInKeys] = useState<string[]>(() =>
    loadLocalDailyCheckIns(userUid)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [syncNoticeAr, setSyncNoticeAr] = useState<string | null>(null);

  useEffect(() => {
    if (!userUid) return;
    let active = true;
    setCheckInKeys(loadLocalDailyCheckIns(userUid));
    void fetchUserDailyCheckInKeys(userUid).then((keys) => {
      if (active) setCheckInKeys(keys);
    });
    return () => {
      active = false;
    };
  }, [userUid]);

  const streak = useMemo(
    () => computeDailyStreakSummary(checkInKeys),
    [checkInKeys]
  );

  const missionsState = useMemo(
    () =>
      evaluateDailyMissions({
        checkedInToday: streak.checkedInToday,
        todayPredictionsCount,
        hasAvailableNitroPoints,
      }),
    [streak.checkedInToday, todayPredictionsCount, hasAvailableNitroPoints]
  );

  async function handleCheckInToday() {
    if (isSaving || streak.checkedInToday || !userUid) return;
    setIsSaving(true);
    AndroidBridge.haptic('success');
    try {
      const completedIds = missionsState.missions
        .filter((m) => m.completed || m.id === 'daily_checkin')
        .map((m) => m.id);
      const res = await recordTodayDailyCheckIn(userUid, checkInKeys, completedIds);
      setCheckInKeys(res.dateKeys);
      setSyncNoticeAr(
        res.syncState === 'queued'
          ? 'تم تسجيل حضورك محلياً وسيُزامن فور عودة الإنترنت'
          : 'تم تسجيل حضور اليوم بنجاح!'
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section
      aria-label="سلسلة الحضور اليومي والمهام"
      data-testid="daily-streak-missions-card"
      className="relative rounded-[24px] hud-glass-panel nn-surface-smoked p-4 space-y-3.5 overflow-hidden"
    >
      <span aria-hidden="true" className="nn-hairline-top-gold" />

      {/* Top Row: Streak Counter + Check-in Button */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-amber-500/14 border border-amber-500/35 flex items-center justify-center text-amber-600 dark:text-amber-300 shrink-0">
            <Flame className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="daily-streak-count"
                className="text-lg font-black text-slate-900 dark:text-[#F6F8FC] tabular-nums"
              >
                {streak.currentStreak}
              </span>
              <span className="text-xs font-extrabold text-slate-700 dark:text-[#D5DCE8]">
                {streak.currentStreak === 1 ? 'يوم متتالي' : 'أيام متتالية'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-[#9AA3B5] tabular-nums truncate">
              أطول سلسلة: {streak.longestStreak} · مهام اليوم: {missionsState.completedCount}/
              {missionsState.totalCount}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={streak.checkedInToday || isSaving}
          data-testid="daily-checkin-btn"
          onClick={() => void handleCheckInToday()}
          className={`min-h-[42px] px-3.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 shrink-0 transition-all cursor-pointer disabled:cursor-default ${
            streak.checkedInToday
              ? 'bg-emerald-500/14 border border-emerald-500/35 text-emerald-700 dark:text-[#2FE3A7]'
              : 'nn-btn-primary'
          }`}
        >
          {isSaving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          )}
          <span>{streak.checkedInToday ? 'تم تسجيل اليوم' : 'سجّل حضور اليوم'}</span>
        </button>
      </div>

      {/* 7-Day Rhythm Strip */}
      <div
        data-testid="daily-streak-7days"
        className="grid grid-cols-7 gap-1.5 pt-0.5"
      >
        {streak.last7Days.map((day) => (
          <div
            key={day.dateKey}
            className={`rounded-xl py-1.5 px-1 flex flex-col items-center justify-center gap-1 border text-center ${
              day.checked
                ? 'bg-amber-500/14 border-amber-500/40 text-amber-800 dark:text-amber-200'
                : day.isToday
                  ? 'nn-surface-midnight border-[#C084FC]/45 text-purple-700 dark:text-[#C084FC]'
                  : 'nn-surface-midnight border-slate-200/50 dark:border-white/[0.06] text-slate-500 dark:text-[#7E8799]'
            }`}
          >
            <span className="text-[9.5px] font-bold leading-none truncate">
              {day.dayLabelAr}
            </span>
            {day.checked ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" />
            ) : (
              <Circle className="w-3.5 h-3.5 opacity-45" />
            )}
          </div>
        ))}
      </div>

      {/* Compact Daily Missions List */}
      <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-white/[0.07]">
        {missionsState.missions.map((mission) => (
          <div
            key={mission.id}
            data-testid={`daily-mission-${mission.id}`}
            data-completed={mission.completed ? 'true' : 'false'}
            className="flex items-center justify-between gap-2 text-xs py-0.5"
          >
            <div className="flex items-center gap-2 min-w-0">
              {mission.completed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#2FE3A7] shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-slate-400 dark:text-[#64748B] shrink-0" />
              )}
              <span
                className={`font-bold truncate ${
                  mission.completed
                    ? 'text-slate-900 dark:text-[#F6F8FC]'
                    : 'text-slate-600 dark:text-[#9AA3B5]'
                }`}
              >
                {mission.titleAr}
              </span>
            </div>
            <span
              className={`text-[10.5px] font-bold shrink-0 ${
                mission.completed
                  ? 'text-emerald-700 dark:text-[#2FE3A7]'
                  : 'text-slate-500 dark:text-[#7E8799]'
              }`}
            >
              {mission.completed ? 'مكتمل' : 'متاح'}
            </span>
          </div>
        ))}
      </div>

      {syncNoticeAr && (
        <p className="text-[11px] font-bold text-emerald-700 dark:text-[#2FE3A7]">
          {syncNoticeAr}
        </p>
      )}

      {onOpenPointsHistory && (
        <button
          type="button"
          data-testid="daily-streak-open-ledger-btn"
          onClick={() => {
            AndroidBridge.haptic('light');
            onOpenPointsHistory();
          }}
          className="w-full min-h-[38px] rounded-xl nn-header-chip text-[11px] font-extrabold text-purple-700 dark:text-[#C084FC] cursor-pointer transition-colors"
        >
          عرض سجل النقاط والحضور الموحّد
        </button>
      )}
    </section>
  );
}
