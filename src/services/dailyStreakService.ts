import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from './firebaseClient';
import {
  computeDailyStreakSummary,
  getAdenDateKey,
  loadLocalDailyCheckIns,
  normalizeCheckInDateKeys,
  saveLocalDailyCheckIns,
} from '../utils/dailyStreakLogic';
import {
  enqueueOfflineAction,
  registerOfflineOutboxHandler,
} from './offlineOutboxService';

async function writeDailyCheckInDirect(
  uid: string,
  dateKey: string,
  streakCount: number,
  missionsCompleted: string[]
): Promise<void> {
  const ref = doc(db, 'users', uid, 'daily_checkins', dateKey);
  const existing = await getDoc(ref);
  if (existing.exists()) {
    return; // Immutable per day
  }
  await setDoc(ref, {
    uid,
    date_key: dateKey,
    streak_count: Math.max(1, Math.min(3650, Math.floor(streakCount))),
    missions_completed: missionsCompleted.slice(0, 8),
    created_at: serverTimestamp(),
  });
}

registerOfflineOutboxHandler('daily_checkin_sync', async (item) => {
  const dateKey = String(item.payload.dateKey ?? '');
  const streakCount = Number(item.payload.streakCount ?? 1);
  const missions = Array.isArray(item.payload.missionsCompleted)
    ? item.payload.missionsCompleted.map((v) => String(v))
    : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
  await writeDailyCheckInDirect(item.uid, dateKey, streakCount, missions);
});

export async function fetchUserDailyCheckInKeys(uid: string): Promise<string[]> {
  const cleanUid = String(uid || '').trim();
  const local = loadLocalDailyCheckIns(cleanUid);
  if (!cleanUid) return local;

  try {
    const q = query(
      collection(db, 'users', cleanUid, 'daily_checkins'),
      orderBy('date_key', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    const cloudKeys: string[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const key = String(data.date_key ?? docSnap.id);
      if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
        cloudKeys.push(key);
      }
    });
    const merged = normalizeCheckInDateKeys([...local, ...cloudKeys]);
    saveLocalDailyCheckIns(cleanUid, merged);
    return merged;
  } catch {
    return local;
  }
}

export async function recordTodayDailyCheckIn(
  uid: string,
  existingKeys: ReadonlyArray<string>,
  missionsCompleted: string[] = ['daily_checkin']
): Promise<{
  dateKeys: string[];
  syncState: 'synced' | 'queued';
}> {
  const todayKey = getAdenDateKey();
  const merged = normalizeCheckInDateKeys([...existingKeys, todayKey]);
  saveLocalDailyCheckIns(uid, merged);

  const summary = computeDailyStreakSummary(merged, todayKey);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOfflineAction({
      kind: 'daily_checkin_sync',
      dedupeKey: `checkin_${uid}_${todayKey}`,
      uid,
      payload: {
        dateKey: todayKey,
        streakCount: Math.max(1, summary.currentStreak),
        missionsCompleted,
      },
    });
    return { dateKeys: merged, syncState: 'queued' };
  }

  try {
    await writeDailyCheckInDirect(
      uid,
      todayKey,
      Math.max(1, summary.currentStreak),
      missionsCompleted
    );
    return { dateKeys: merged, syncState: 'synced' };
  } catch {
    enqueueOfflineAction({
      kind: 'daily_checkin_sync',
      dedupeKey: `checkin_${uid}_${todayKey}`,
      uid,
      payload: {
        dateKey: todayKey,
        streakCount: Math.max(1, summary.currentStreak),
        missionsCompleted,
      },
    });
    return { dateKeys: merged, syncState: 'queued' };
  }
}
