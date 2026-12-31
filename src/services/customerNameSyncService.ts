import type { Dispatch, SetStateAction } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type {
  AdminLocalCustomerAppUsageRecord,
  AdminSupportThread,
  CustomerVoucherUsageRecord,
  GameWinnerRecord,
  NitroPrizeBackorderRecord,
  PrizeVoucherRecord,
  WeeklyTopConsumerArchiveRecord,
  WeeklyWinnerShowcaseConfig,
} from '../types/nitroFeatures';
import {
  applyAuditedCustomerRenameToWeeklyArchive,
  applyCanonicalCustomerNamesToDeviceLocations,
  applyCanonicalCustomerNamesToPrizes,
  applyCanonicalCustomerNamesToThreads,
  applyCanonicalCustomerNamesToVoucherUsages,
  applyCanonicalCustomerNamesToWeeklyArchives,
  applyCanonicalCustomerNamesToWinners,
  doesWeeklyShowcaseNeedNameSync,
  renameCustomerInLeaderboardEntries,
  replaceWinnerNameInShowcase,
  resolveCanonicalWeeklyShowcase,
} from '../utils/customerNameSyncLogic';
import {
  getAllFromStore,
  getOneFromStore,
  hasIndexedDb,
  putManyInStore,
  putOneInStore,
} from './db/dbCore';
import { loadLocalSupportThreads } from './db/supportStore';
import {
  loadLocalPrizeInventory,
  loadLocalWinners,
} from './db/adminVaultStore';
import {
  loadLocalCustomerVoucherUsages,
  loadLocalWeeklyTopConsumerArchives,
} from './db/usageStore';
import {
  loadAdminWifiDevicesIndex,
  saveAdminWifiDevicesIndex,
} from './deviceLocationsService';
import {
  fetchRemoteWeeklyTopConsumerArchivesOnce,
  persistWeeklyArchiveToCloud,
} from './weeklyTopConsumersService';
import {
  fetchRemoteWeeklyWinnerShowcaseStatus,
  loadLocalWeeklyWinnerShowcase,
  persistLocalWeeklyWinnerShowcase,
  saveWeeklyWinnerShowcase,
  saveWeeklyWinnerShowcaseDirect,
} from './weeklyWinnerRewardsService';
import { db } from './firebaseClient';

const CACHED_USER_PROFILE_PREFIX = 'nitro_cached_user_profile_v1:';

export interface LocalCustomerNamePropagationResult {
  threads: AdminSupportThread[];
  winners: GameWinnerRecord[];
  prizes: PrizeVoucherRecord[];
  customerVoucherUsages: CustomerVoucherUsageRecord[];
  weeklyArchives: WeeklyTopConsumerArchiveRecord[];
}

/**
 * Updates the cached subscriber profile in `localStorage` immediately so reloads
 * never flash a stale name before the next Firestore snapshot arrives.
 */
export function updateCachedUserProfileLocalStorage(params: {
  uid: string;
  fullName: string;
  phone?: string;
  avatarData?: string;
}): void {
  const uid = params.uid.trim();
  const fullName = params.fullName.trim();
  if (!uid || !fullName || typeof window === 'undefined') return;
  try {
    const key = `${CACHED_USER_PROFILE_PREFIX}${uid}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.uid !== uid) return;
    const updated = {
      ...parsed,
      fullName,
      ...(typeof params.phone === 'string' && params.phone.trim()
        ? { phone: params.phone.trim() }
        : {}),
      ...(typeof params.avatarData === 'string'
        ? { avatarData: params.avatarData }
        : {}),
    };
    window.localStorage.setItem(key, JSON.stringify(updated));
  } catch {
    // Non-fatal in private browsing or storage quota environments
  }
}

/**
 * Propagates a customer's renamed `fullName` (and optional `phone`) across every
 * local IndexedDB store and `localStorage` cache on the device.
 */
export async function propagateCustomerNameLocally(params: {
  uid: string;
  fullName: string;
  phone?: string;
  avatarData?: string;
}): Promise<LocalCustomerNamePropagationResult | null> {
  const uid = params.uid.trim();
  const fullName = params.fullName.trim().replace(/\s+/g, ' ').slice(0, 120);
  const phone = typeof params.phone === 'string' ? params.phone.trim() : undefined;
  if (!uid || !fullName) return null;

  updateCachedUserProfileLocalStorage({
    uid,
    fullName,
    phone,
    avatarData: params.avatarData,
  });

  if (!hasIndexedDb()) return null;

  const nameMap = new Map<string, string>([[uid, fullName]]);

  // 1. Support thread metadata
  try {
    const existingThread = await getOneFromStore<AdminSupportThread>(
      'support_threads',
      uid
    );
    if (
      existingThread &&
      (existingThread.userName !== fullName ||
        (phone && existingThread.userPhone !== phone))
    ) {
      await putOneInStore<AdminSupportThread>('support_threads', {
        ...existingThread,
        userName: fullName,
        ...(phone ? { userPhone: phone } : {}),
      });
    }
  } catch {
    // Best-effort store sync
  }

  // 2. Wheel / Nitro Cards winners
  try {
    const rawWinners = await getAllFromStore<GameWinnerRecord>('wheel_winners');
    const changedWinners: GameWinnerRecord[] = [];
    for (const w of rawWinners) {
      if (w.uid !== uid) continue;
      if (w.userName === fullName && (!phone || w.userPhone === phone)) continue;
      changedWinners.push({
        ...w,
        userName: fullName,
        ...(phone ? { userPhone: phone } : {}),
      });
    }
    if (changedWinners.length > 0) {
      await putManyInStore('wheel_winners', changedWinners);
    }
  } catch {
    // Best-effort store sync
  }

  // 3. Encrypted prize inventory assignments
  try {
    const rawPrizes = await getAllFromStore<PrizeVoucherRecord>(
      'prize_vouchers_encrypted'
    );
    const updatedPrizes = applyCanonicalCustomerNamesToPrizes(rawPrizes, nameMap);
    const changedPrizes = updatedPrizes.filter((p, idx) => p !== rawPrizes[idx]);
    if (changedPrizes.length > 0) {
      await putManyInStore('prize_vouchers_encrypted', changedPrizes);
    }
  } catch {
    // Best-effort store sync
  }

  // 4. Per-customer voucher usage attribution
  try {
    const rawUsages = await getAllFromStore<CustomerVoucherUsageRecord>(
      'customer_voucher_usages'
    );
    const updatedUsages = applyCanonicalCustomerNamesToVoucherUsages(
      rawUsages,
      nameMap
    );
    const changedUsages = updatedUsages.filter((u, idx) => u !== rawUsages[idx]);
    if (changedUsages.length > 0) {
      await putManyInStore('customer_voucher_usages', changedUsages);
    }
  } catch {
    // Best-effort store sync
  }

  // 5. Finalized weekly top consumers archives
  try {
    const rawArchives = await getAllFromStore<WeeklyTopConsumerArchiveRecord>(
      'weekly_top_consumers'
    );
    const updatedArchives = applyCanonicalCustomerNamesToWeeklyArchives(
      rawArchives,
      nameMap
    );
    const changedArchives = updatedArchives.filter(
      (a, idx) => a !== rawArchives[idx]
    );
    if (changedArchives.length > 0) {
      await putManyInStore('weekly_top_consumers', changedArchives);
    }
  } catch {
    // Best-effort store sync
  }

  // 6. Local admin app usage snapshot
  try {
    const appUsage = await getOneFromStore<AdminLocalCustomerAppUsageRecord>(
      'admin_customer_app_usage',
      uid
    );
    if (
      appUsage &&
      (appUsage.customerName !== fullName ||
        (phone && appUsage.customerPhone !== phone))
    ) {
      await putOneInStore<AdminLocalCustomerAppUsageRecord>(
        'admin_customer_app_usage',
        {
          ...appUsage,
          customerName: fullName,
          ...(phone ? { customerPhone: phone } : {}),
        }
      );
    }
  } catch {
    // Best-effort store sync
  }

  // 7. Pending prize backorders
  try {
    const backorders = await getAllFromStore<NitroPrizeBackorderRecord>(
      'prize_backorders'
    );
    const changedBackorders = backorders
      .filter(
        (b) =>
          b.uid === uid &&
          (b.userName !== fullName || (phone && b.userPhone !== phone))
      )
      .map((b) => ({
        ...b,
        userName: fullName,
        ...(phone ? { userPhone: phone } : {}),
      }));
    if (changedBackorders.length > 0) {
      await putManyInStore('prize_backorders', changedBackorders);
    }
  } catch {
    // Best-effort store sync
  }

  const [threads, winners, prizes, customerVoucherUsages, weeklyArchives] =
    await Promise.all([
      loadLocalSupportThreads().then((rows) =>
        applyCanonicalCustomerNamesToThreads(rows, nameMap)
      ),
      loadLocalWinners().then((rows) =>
        applyCanonicalCustomerNamesToWinners(rows, nameMap)
      ),
      loadLocalPrizeInventory().then((rows) =>
        applyCanonicalCustomerNamesToPrizes(rows, nameMap)
      ),
      loadLocalCustomerVoucherUsages().then((rows) =>
        applyCanonicalCustomerNamesToVoucherUsages(rows, nameMap)
      ),
      loadLocalWeeklyTopConsumerArchives().then((rows) =>
        applyCanonicalCustomerNamesToWeeklyArchives(rows, nameMap)
      ),
    ]);

  return {
    threads,
    winners,
    prizes,
    customerVoucherUsages,
    weeklyArchives,
  };
}

export async function syncPortalStateAfterCustomerRename(params: {
  uid: string;
  fullName: string;
  prevName?: string;
  phone?: string;
  avatarData?: string;
  setAdminThreads: Dispatch<SetStateAction<AdminSupportThread[]>>;
  setGameWinners: Dispatch<SetStateAction<GameWinnerRecord[]>>;
  setPrizeInventory: Dispatch<SetStateAction<PrizeVoucherRecord[]>>;
  setCustomerVoucherUsages: Dispatch<
    SetStateAction<CustomerVoucherUsageRecord[]>
  >;
  setWeeklyTopConsumerArchives: Dispatch<
    SetStateAction<WeeklyTopConsumerArchiveRecord[]>
  >;
  setWeeklyWinnerShowcase: Dispatch<SetStateAction<WeeklyWinnerShowcaseConfig>>;
  skipLocalShowcaseUpdate?: boolean;
}): Promise<void> {
  const propagated = await propagateCustomerNameLocally({
    uid: params.uid,
    fullName: params.fullName,
    phone: params.phone,
    avatarData: params.avatarData,
  });
  if (propagated) {
    params.setAdminThreads(propagated.threads);
    params.setGameWinners(propagated.winners);
    params.setPrizeInventory(propagated.prizes);
    params.setCustomerVoucherUsages(propagated.customerVoucherUsages);
    params.setWeeklyTopConsumerArchives(propagated.weeklyArchives);
    if (!params.skipLocalShowcaseUpdate) {
      params.setWeeklyWinnerShowcase((prev) => {
        const next = resolveCanonicalWeeklyShowcase(prev, propagated.weeklyArchives, {
          prevName: params.prevName,
          nextName: params.fullName,
        });
        if (next !== prev) persistLocalWeeklyWinnerShowcase(next);
        return next;
      });
    }
  } else if (!params.skipLocalShowcaseUpdate) {
    params.setWeeklyWinnerShowcase((prev) => {
      const next = resolveCanonicalWeeklyShowcase(prev, [], {
        prevName: params.prevName,
        nextName: params.fullName,
      });
      if (next !== prev) persistLocalWeeklyWinnerShowcase(next);
      return next;
    });
  }
}

/**
 * Best-effort, permission-safe, bounded Firestore propagation for a renamed customer.
 * Each secondary collection is isolated so primary `users/{uid}` updates never fail
 * if a secondary document does not exist or is offline.
 */
export interface CloudCustomerNamePropagationResult {
  showcaseUpdated: boolean;
  showcaseError: boolean;
  archiveSyncError: boolean;
  updatedShowcase: WeeklyWinnerShowcaseConfig | null;
}

export async function propagateCustomerNameToCloud(params: {
  uid: string;
  fullName: string;
  prevName?: string;
  phone?: string;
  isAdminActor: boolean;
  adminActorUid?: string;
}): Promise<CloudCustomerNamePropagationResult> {
  const result: CloudCustomerNamePropagationResult = {
    showcaseUpdated: false,
    showcaseError: false,
    archiveSyncError: false,
    updatedShowcase: null,
  };
  const uid = params.uid.trim();
  const fullName = params.fullName.trim().replace(/\s+/g, ' ').slice(0, 120);
  const phone = typeof params.phone === 'string' ? params.phone.trim().slice(0, 20) : '';
  if (!uid || !fullName) return result;

  const tasks: Array<Promise<unknown>> = [];

  // 1. Support chat thread header (`chats/{uid}`)
  tasks.push(
    (async () => {
      const chatRef = doc(db, 'chats', uid);
      const snap = await getDoc(chatRef);
      if (!snap.exists()) return;
      const d = snap.data() as Record<string, unknown>;
      const curName = typeof d.user_name === 'string' ? d.user_name : '';
      const curPhone = typeof d.user_phone === 'string' ? d.user_phone : '';
      if (curName === fullName && (!phone || curPhone === phone)) return;
      await updateDoc(chatRef, {
        user_name: fullName,
        ...(phone ? { user_phone: phone } : {}),
        updated_at: serverTimestamp(),
      });
    })().catch(() => undefined)
  );

  // 2. Football profile (`football_profiles/{uid}`)
  tasks.push(
    (async () => {
      const profileRef = doc(db, 'football_profiles', uid);
      const snap = await getDoc(profileRef);
      if (!snap.exists()) return;
      const d = snap.data() as Record<string, unknown>;
      const safeLeaderboardName = fullName.slice(0, 80);
      if (d.displayName === safeLeaderboardName) return;
      await updateDoc(profileRef, {
        displayName: safeLeaderboardName,
        updatedAt: serverTimestamp(),
      });
    })().catch(() => undefined)
  );

  // 3. Game winners (`game_winners`, bounded to 25 most recent docs for uid)
  tasks.push(
    (async () => {
      const snap = await getDocs(
        query(collection(db, 'game_winners'), where('uid', '==', uid), limit(25))
      );
      await Promise.all(
        snap.docs.map(async (wDoc) => {
          const d = wDoc.data() as Record<string, unknown>;
          const curName = typeof d.user_name === 'string' ? d.user_name : '';
          const curPhone = typeof d.user_phone === 'string' ? d.user_phone : '';
          if (curName === fullName && (!phone || curPhone === phone)) return;
          await updateDoc(wDoc.ref, {
            user_name: fullName,
            ...(phone ? { user_phone: phone } : {}),
          });
        })
      );
    })().catch(() => undefined)
  );

  // 4. Public winners ticker (`public_winners`, bounded to 10 docs for uid)
  tasks.push(
    (async () => {
      const snap = await getDocs(
        query(collection(db, 'public_winners'), where('uid', '==', uid), limit(10))
      );
      await Promise.all(
        snap.docs.map(async (pDoc) => {
          const d = pDoc.data() as Record<string, unknown>;
          if (d.account_name === fullName) return;
          await updateDoc(pDoc.ref, {
            account_name: fullName,
          });
        })
      );
    })().catch(() => undefined)
  );

  if (params.isAdminActor) {
    const nameMap = new Map<string, string>([[uid, fullName]]);

    // 5. Football cached leaderboard (`football_cache/leaderboard_top50`)
    tasks.push(
      (async () => {
        const lbRef = doc(db, 'football_cache', 'leaderboard_top50');
        const snap = await getDoc(lbRef);
        if (!snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        if (!Array.isArray(d.entries)) return;
        const renamed = renameCustomerInLeaderboardEntries(
          d.entries as Array<Record<string, unknown>>,
          uid,
          fullName
        );
        if (!renamed.changed) return;
        await updateDoc(lbRef, {
          entries: renamed.entries,
          updatedAtMillis: Date.now(),
          updatedAt: serverTimestamp(),
        });
      })().catch(() => undefined)
    );

    // 6. Weekly winner deliveries (`weekly_winner_deliveries`)
    tasks.push(
      (async () => {
        const snap = await getDocs(
          query(
            collection(db, 'weekly_winner_deliveries'),
            where('winner_uid', '==', uid),
            limit(25)
          )
        );
        await Promise.all(
          snap.docs.map(async (dDoc) => {
            const d = dDoc.data() as Record<string, unknown>;
            const safeWinnerName = fullName.slice(0, 80);
            if (d.winner_name === safeWinnerName) return;
            await updateDoc(dDoc.ref, {
              winner_name: safeWinnerName,
              updated_at: serverTimestamp(),
            });
          })
        );
      })().catch(() => undefined)
    );

    // 7. Weekly prize codes assigned to customer (`weekly_prize_codes`)
    tasks.push(
      (async () => {
        const snap = await getDocs(
          query(
            collection(db, 'weekly_prize_codes'),
            where('assigned_winner_uid', '==', uid),
            limit(25)
          )
        );
        await Promise.all(
          snap.docs.map(async (cDoc) => {
            const d = cDoc.data() as Record<string, unknown>;
            const safeWinnerName = fullName.slice(0, 80);
            if (d.assigned_winner_name === safeWinnerName) return;
            await updateDoc(cDoc.ref, {
              assigned_winner_name: safeWinnerName,
              updated_at: serverTimestamp(),
            });
          })
        );
      })().catch(() => undefined)
    );

    // 8. Finalized weekly top consumers archives & public home winner showcase
    tasks.push(
      (async () => {
        const actorUid = params.adminActorUid || 'mt-admin';
        const nowMillis = Date.now();
        // Read authoritative remote archives & showcase directly to avoid stale local-before-cloud merge races
        const [remoteArchives, remoteShowcaseRes] = await Promise.all([
          fetchRemoteWeeklyTopConsumerArchivesOnce().catch(() => {
            result.archiveSyncError = true;
            return [] as WeeklyTopConsumerArchiveRecord[];
          }),
          fetchRemoteWeeklyWinnerShowcaseStatus(),
        ]);
        const effectiveArchives =
          remoteArchives.length > 0
            ? remoteArchives
            : await loadLocalWeeklyTopConsumerArchives().catch(
                () => [] as WeeklyTopConsumerArchiveRecord[]
              );
        const updatedArchives = effectiveArchives.map((arch) =>
          applyAuditedCustomerRenameToWeeklyArchive(arch, nameMap, actorUid, nowMillis)
        );
        for (let i = 0; i < updatedArchives.length; i++) {
          if (updatedArchives[i] === effectiveArchives[i]) continue;
          const nextArch = updatedArchives[i];
          if (hasIndexedDb()) {
            await putOneInStore('weekly_top_consumers', nextArch).catch(() => undefined);
          }
          // Isolate per-archive write errors so public showcase update is never blocked
          await persistWeeklyArchiveToCloud(nextArch, actorUid).catch(() => {
            result.archiveSyncError = true;
          });
        }

        const newestFinalized =
          [...updatedArchives]
            .filter((a) => a.status === 'FINALIZED' && a.winners.length > 0)
            .sort((a, b) => b.weekId.localeCompare(a.weekId))[0] ?? null;

        if (!remoteShowcaseRes.ok) {
          // Never overwrite remote visibility using stale localStorage when fetch failed transiently
          result.showcaseError = true;
          return;
        }
        const baseShowcase = remoteShowcaseRes.showcase ?? loadLocalWeeklyWinnerShowcase();

        try {
          if (
            newestFinalized &&
            doesWeeklyShowcaseNeedNameSync(baseShowcase, newestFinalized)
          ) {
            const saved = await saveWeeklyWinnerShowcase({
              latestFinalizedArchive: newestFinalized,
              isVisible: baseShowcase.isVisible,
              adminUid: actorUid,
            });
            result.showcaseUpdated = true;
            result.updatedShowcase = saved;
          } else if (params.prevName && baseShowcase.winners.length > 0) {
            const replaced = replaceWinnerNameInShowcase(
              baseShowcase,
              params.prevName,
              fullName
            );
            if (replaced && replaced !== baseShowcase) {
              const saved = await saveWeeklyWinnerShowcaseDirect({
                showcase: replaced,
                adminUid: actorUid,
              });
              result.showcaseUpdated = true;
              result.updatedShowcase = saved;
            }
          }
        } catch {
          result.showcaseError = true;
        }
      })().catch(() => {
        result.showcaseError = true;
      })
    );

    // 9. Admin cached Wi-Fi device locations index (`admin_cache/wifi_devices_index`)
    tasks.push(
      (async () => {
        const { data } = await loadAdminWifiDevicesIndex();
        if (!data) return;
        const updated = applyCanonicalCustomerNamesToDeviceLocations(data, nameMap);
        if (!updated || updated === data) return;
        await saveAdminWifiDevicesIndex(updated);
      })().catch(() => undefined)
    );
  }

  await Promise.allSettled(tasks);
  return result;
}
