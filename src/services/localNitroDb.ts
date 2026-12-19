export type { LocalSyncBundle, SyncQueueItem } from './db/dbCore';
export {
  backupAndMigrateLegacyStorage,
  broadcastSyncNotification,
  decryptPrizeCodeLocally,
  encryptPrizeCodeLocally,
  hashPrizeCodeSha256,
  hasVerifiedTrustedAdminBinding,
  subscribeLocalSyncChannel,
  verifyOrBindTrustedAdminDevice,
} from './db/dbCore';

export {
  deleteSyncQueueItem,
  deleteSyncQueueItemsBySafeEventId,
  enqueueSyncEvent,
  getActiveResetEpoch,
  getNextSyncSequence,
  getOrCreateLocalDeviceId,
  getRelayTtlHours,
  getSettingValue,
  loadAllSyncQueueItems,
  loadPendingSyncQueue,
  loadProcessedEventIds,
  markAllSyncQueueDelivered,
  markSyncQueueItemFailed,
  markSyncQueueItemSynced,
  recordProcessedEvent,
  setActiveResetEpoch,
  setRelayTtlHours,
  setSettingValue,
  toSafeRelayEventId,
} from './db/syncQueueStore';

export type { StoredDailyUsageRow } from './db/usageStore';
export {
  getLocalWeeklyTopConsumerArchive,
  loadLocalCustomerVoucherUsages,
  loadLocalDailyUsage,
  loadLocalUsedVouchers,
  loadLocalVoucherSessions,
  loadLocalWeeklyTopConsumerArchives,
  putManyLocalWeeklyTopConsumerArchives,
  saveLocalDailyUsagePoint,
  saveLocalUsedVouchers,
  saveLocalVoucherSessions,
  saveLocalWeeklyTopConsumerArchive,
  upsertLocalCustomerVoucherUsage,
} from './db/usageStore';

export {
  ensureLocalSupportThreadForCustomer,
  loadLocalSupportThreads,
  saveLocalSupportMessage,
  updateLocalThreadReadStatus,
} from './db/supportStore';

export type { AutoFulfilledBackorderReceipt } from './db/cardsAndGiftsStore';
export {
  autoFulfillLocalBackordersAfterRestock,
  loadLatestLocalNitroCardRoundForUser,
  loadLocalAdminStockAlerts,
  loadLocalNitroCardPendingOps,
  loadLocalNitroCardRecords,
  loadLocalNitroCardRound,
  loadLocalNitroCardRoundsForUser,
  loadLocalPrizeBackorders,
  loadLocalUserMyPrizes,
  resolveAllOpenAdminStockAlerts,
  saveLocalAdminStockAlert,
  saveLocalNitroCardPendingOp,
  saveLocalNitroCardRecord,
  saveLocalNitroCardRound,
  saveLocalPrizeBackorder,
  saveLocalUserMyPrize,
} from './db/cardsAndGiftsStore';

export {
  addBulkPrizeVouchersEncrypted,
  addBulkPrizeVouchersEncryptedDetailed,
  allocatePrizeForWheelWin,
  appendDbOperationLog,
  applyCustomerTombstone,
  applyIncomingWinnerTombstones,
  checkAndEnforce900MbCap,
  createEncryptedMasterBackup,
  deleteLocalPrizesByIds,
  deleteLocalWheelWinnersByIds,
  executeMasterDatabaseReset,
  exportLocalSyncBundle,
  getLegacySyncCounts,
  importLocalSyncBundle,
  isWinnerTombstoned,
  loadDbOperationLogs,
  loadDbSizeHistory,
  loadLocalCustomers,
  loadLocalPrizeInventory,
  loadLocalTombstones,
  loadLocalWinners,
  loadLocalWinnerTombstones,
  loadPendingWinnerCloudDeleteTombstones,
  measureLocalDbSizeSummary,
  recordDbSizeHistorySnapshot,
  restoreEncryptedMasterBackup,
  runLocalDbCleanup,
  saveLocalWinner,
  updateLocalPrizeStatus,
  updateLocalWinnerDeliveryStatus,
  updateWinnerTombstoneCloudState,
  upsertLocalCustomer,
} from './db/adminVaultStore';

export {
  deleteLocalRejectedVoucherNotice,
  loadLocalMultiUseBlocks,
  loadLocalMultiUseIncidents,
  loadLocalRejectedVoucherNotices,
  loadLocalSupportInboxNotices,
  saveLocalMultiUseBlock,
  saveLocalMultiUseIncident,
  saveLocalRejectedVoucherNotice,
  saveLocalSupportInboxNotice,
} from './db/multiUseStore';

