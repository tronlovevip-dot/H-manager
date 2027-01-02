export type PortalBottomTab =
  | 'home'
  | 'usage-analytics'
  | 'app-usage'
  | 'games'
  | 'rewards'
  | 'chat'
  | 'more'
  | 'settings'
  | 'profile';

export type AdminTabSection =
  | 'notifications'
  | 'customers'
  | 'device-locations'
  | 'top-consumers'
  | 'general-consumption'
  | 'wheel-winners'
  | 'wheel-control'
  | 'prize-inventory'
  | 'inbox'
  | 'ads-control'
  | 'dropdown-content'
  | 'speed-control'
  | 'database-control';

export type PortalSubRoute =
  | PortalBottomTab
  | 'voucher-vault'
  | 'voucher-protection'
  | 'admin';

export type UsagePeriodFilter = 'daily' | 'weekly' | 'monthly';

export interface DailyUsagePoint {
  date: string; // yyyy-MM-dd
  voucherCode: string;
  bytesUsed: number;
  secondsUsed: number;
  rxBytes?: number;
  txBytes?: number;
}

export type UsedVoucherStatus = 'ACTIVE' | 'ENDED' | 'EXHAUSTED';
export type UsedVoucherSortMode = 'newest' | 'highest-usage';
export type UsageComparisonMode =
  | 'day-vs-day'
  | 'week-vs-week'
  | 'month-vs-month'
  | 'custom';

export interface UsedVoucherRecord {
  id: string;
  voucherCode: string;
  maskedCode: string;
  packageName: string;
  speedProfile: string;
  status: UsedVoucherStatus;
  firstLoginAtMillis: number;
  lastUsedAtMillis: number;
  totalBytesUsed: number;
  downloadBytesUsed: number;
  uploadBytesUsed: number;
  remainBytes: number;
  initialTotalBytes?: number;
  hasDataQuota?: boolean;
  sessionsCount: number;
}

export interface UsedVoucherSessionRecord {
  sessionId: string;
  voucherCode: string;
  speedProfile: string;
  loginAtMillis: number;
  endedAtMillis: number | null;
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  durationSeconds: number;
}

export type VaultVoucherSource = 'CONNECTED' | 'GIFT_WIN' | 'MANUAL';
export type VaultVoucherStatus = 'ACTIVE' | 'SAVED' | 'EXHAUSTED';
export type VaultStatusQuickFilter =
  | 'ALL'
  | 'ACTIVE'
  | 'SAVED'
  | 'GIFT_WIN'
  | 'EXHAUSTED';

export interface VaultVoucher {
  id: string;
  voucherCode: string;
  source: VaultVoucherSource;
  status: VaultVoucherStatus;
  isGiftWin: boolean;
  speedProfile: string;
  remainBytes: number;
  timeLeft: string;
  notes: string;
  savedAtMillis: number;
  accountName?: string;
  accountPhone?: string;
}

export type AppUsagePeriod =
  | 'today'
  | 'week'
  | 'month'
  | 'current-session'
  | 'custom';

export interface CustomDateRange {
  startMillis: number;
  endMillis: number;
}

export type AppControlStatus =
  | 'allowed'
  | 'vpn-blocked'
  | 'background-restricted-system';

export interface AppNetworkStatsRecord {
  uid: number;
  packageName: string;
  appName: string;
  iconBase64?: string | null;
  wifiRxBytes: number;
  wifiTxBytes: number;
  mobileRxBytes: number;
  mobileTxBytes: number;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  previousPeriodBytes: number;
  growthPercent: number | null;
  percentOfTotal: number;
  isBlocked: boolean;
  isBackgroundRestricted: boolean;
  lastUpdatedMillis: number;
}

export interface AppIntelligenceSnapshot {
  supported: boolean;
  permissionGranted: boolean;
  period: AppUsagePeriod;
  periodStartMillis: number;
  periodEndMillis: number;
  lastUpdatedMillis: number;
  isSystemEstimate: boolean;
  estimateNoticeAr: string;
  totalWifiBytes: number;
  totalMobileBytes: number;
  totalBytes: number;
  apps: AppNetworkStatsRecord[];
  errorMessage?: string | null;
}

export interface UsageSessionAppDelta {
  packageName: string;
  appName: string;
  bytesDelta: number;
  wifiBytesDelta: number;
  mobileBytesDelta: number;
}

export interface UsageSessionRecord {
  sessionId: string;
  voucherCode: string;
  speedProfile: string;
  startMillis: number;
  endMillis: number | null;
  isActive: boolean;
  totalBytesDelta: number;
  wifiBytesDelta: number;
  mobileBytesDelta: number;
  topApps: UsageSessionAppDelta[];
}

export type SmartAlertSeverity =
  | 'normal'
  | 'high'
  | 'rapid-drain'
  | 'quota-low';

export type SmartAlertSensitivity = 'low' | 'medium' | 'high';

export interface SmartAlertSettings {
  enabled: boolean;
  minThresholdMb: number;
  windowMinutes: number;
  sensitivity: SmartAlertSensitivity;
  foregroundMonitorEnabled: boolean;
  cooldownMinutes: number;
  monitoredPackages: string[];
  excludedPackages: string[];
  quotaAlertEnabled?: boolean;
  quotaWarningPercent?: number;
  timeAlertEnabled?: boolean;
  timeWarningMinutes?: number;
  soundAlertsEnabled?: boolean;
}

export interface SmartAlertEvent {
  id: string;
  packageName: string;
  appName: string;
  severity: SmartAlertSeverity;
  consumedBytesInWindow: number;
  rateBytesPerMinute: number;
  quotaPercentRemaining: number | null;
  titleAr: string;
  messageAr: string;
  triggeredAtMillis: number;
}

export interface FirewallStateSnapshot {
  supported: boolean;
  vpnPermissionGranted: boolean;
  vpnActive: boolean;
  anotherVpnActive: boolean;
  blockedPackages: string[];
  blockedCount: number;
  lastUpdatedMillis: number;
  osBackgroundRestrictionSupported: boolean;
  restrictBackgroundStatus?: number;
  consentCancelled?: boolean;
}

export type LuckGameType = 'WHEEL' | 'ARROW' | 'NITRO_CARDS';

export interface WheelSliceSpec {
  index: number;
  label: string;
  isWinSlice: boolean;
}

export interface LuckGameStatusResponse {
  eligible: boolean;
  profile: string;
  totalAttempts: number;
  remainingAttempts: number;
  message: string;
}

export interface LuckGamePlayResponse {
  isWinner: boolean;
  freeVoucher: string;
  prizeProfile: string;
  remainingAttempts: number;
  message: string;
}

export type PrizeVoucherStatus =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'ASSIGNED'
  | 'DELIVERED'
  | 'REDEEMED';

export type PrizePoolCategory =
  | 'GAME_PRIZE'
  | 'NEW_USER_WELCOME'
  | 'PREDICTION_PRIZE';

export interface PrizeVoucherRecord {
  id: string;
  encryptedCode: string;
  codeHash: string;
  maskedCode: string;
  prizeProfile: string;
  prizeCategory?: PrizePoolCategory;
  status: PrizeVoucherStatus;
  createdAtMillis: number;
  assignedAtMillis?: number | null;
  assignedToUid?: string | null;
  assignedToName?: string | null;
  deliveredAtMillis?: number | null;
  redeemedAtMillis?: number | null;
  winRecordId?: string | null;
}

export type DeviceRegistryStatus = 'ACTIVE' | 'RELEASED';

export interface DeviceRegistryRecord {
  deviceHash: string;
  activeUid: string | null;
  status: DeviceRegistryStatus;
  welcomeGiftClaimed: boolean;
  lastDeletedUid?: string | null;
  updatedAtMillis: number;
}

export type WelcomePrizePoolStatus = 'AVAILABLE' | 'DELIVERED' | 'DISABLED';

export interface WelcomePrizePoolRecord {
  id: string;
  code: string;
  maskedCode: string;
  codeHash: string;
  prizeProfile: string;
  status: WelcomePrizePoolStatus;
  assignedToUid?: string | null;
  assignedToName?: string | null;
  createdAtMillis: number;
  deliveredAtMillis?: number | null;
}

export type WheelDeliveryStatus =
  | 'ASSIGNED'
  | 'DELIVERED'
  | 'REDEEMED'
  | 'OUT_OF_STOCK'
  | 'PENDING_ASSIGNMENT';

export type WheelWinnerStatusFilter = 'ALL' | WheelDeliveryStatus;

export interface WheelWinnerStatusCounts {
  ALL: number;
  ASSIGNED: number;
  DELIVERED: number;
  REDEEMED: number;
  OUT_OF_STOCK: number;
  PENDING_ASSIGNMENT: number;
}

export interface GameWinnerRecord {
  id: string;
  uid?: string;
  userName?: string;
  userPhone?: string;
  sourceVoucher: string;
  sourceProfile: string;
  freeVoucher: string;
  prizeProfile: string;
  gameType: LuckGameType;
  wonAtMillis: number;
  deliveryStatus?: WheelDeliveryStatus;
  prizeVoucherId?: string | null;
  maskedPrizeCode?: string;
}

export interface PublicWinnerEntry {
  id: string;
  uid?: string;
  accountName: string;
  gameType: LuckGameType;
  prizeProfile: string;
  wonAtMillis: number;
}

export type SupportMessageDeliveryStatus =
  | 'PENDING_SEND'
  | 'SENT'
  | 'DELIVERED'
  | 'READ';

export type SupportMessageMediaType = 'IMAGE' | 'AUDIO';

export interface ChatMessage {
  id: string;
  senderId: string;
  isAdmin: boolean;
  text: string;
  timestampMillis: number;
  deliveryStatus?: SupportMessageDeliveryStatus;
  syncState?: 'LOCAL' | 'SYNCED';
  senderLabel?: string;
  category?: string;
  actorName?: string;
  voucherHash?: string;
  mediaType?: SupportMessageMediaType;
  mediaDataUrl?: string;
  mediaMimeType?: string;
  mediaDurationSeconds?: number;
  mediaFileName?: string;
}

export type AuthSessionState =
  | 'loading'
  | 'unauthenticated'
  | 'unverified'
  | 'verified';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'user' | 'admin';
  isDeleted: boolean;
  remainingGameAttempts?: number;
  avatarData?: string;
  deviceHash?: string | null;
}

export type CustomerSyncStatus = 'SYNCED' | 'PENDING_SYNC' | 'LOCAL_ONLY';
export type AdminCustomerFilter =
  | 'ALL'
  | 'ONLINE'
  | 'OFFLINE'
  | 'NEW'
  | 'ACTIVE'
  | 'INACTIVE_7D'
  | 'TOP_CONSUMERS'
  | 'UNSYNCED'
  | 'DISABLED'
  | 'MULTI_USE';

export interface CustomerVoucherUsageRecord {
  id: string; // `${uid}__${normalizedVoucherCode}`
  uid: string;
  customerName?: string;
  voucherCode: string;
  maskedCode: string;
  packageName: string;
  speedProfile: string;
  status: UsedVoucherStatus;
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  secondsUsed: number;
  remainBytes: number;
  hasDataQuota?: boolean;
  sessionsCount: number;
  firstLoginAtMillis: number;
  lastUsedAtMillis: number;
  dailyBreakdown?: Record<
    string,
    { bytesUsed: number; secondsUsed: number; dl?: number; ul?: number }
  >;
}

export interface MultiUseVoucherParticipant {
  uid: string;
  customerName: string;
  phone: string;
  bytesUsed: number;
  secondsUsed: number;
  bytesPercent: number;
  secondsPercent: number;
  sessionsCount: number;
  lastUsedAtMillis: number;
}

export interface MultiUseVoucherGroup {
  voucherCode: string;
  maskedCode: string;
  packageName: string;
  totalBytesUsed: number;
  totalSecondsUsed: number;
  participantsCount: number;
  participants: MultiUseVoucherParticipant[];
}

export interface PrizeDeleteSummary {
  total: number;
  availableOrReserved: number;
  distributed: number;
  ids: string[];
}

export interface AdminCustomerRecord {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'user' | 'admin';
  isDeleted: boolean;
  isDisabled?: boolean;
  remainingAttempts: number;
  totalAttempts: number;
  activeVoucher: string;
  bytesUsedTotal: number;
  remainBytesTotal: number;
  sessionTimeLeft: string;
  dailyRecords: DailyUsagePoint[];
  createdAtMillis: number;
  lastConnectedAtMillis?: number | null;
  lastSyncedAtMillis?: number | null;
  usedVouchersCount?: number;
  sessionsCount?: number;
  syncStatus?: CustomerSyncStatus;
  wheelWinsCount?: number;
  supportMessagesCount?: number;
  deviceHash?: string | null;
  avatarData?: string;
}

export interface TombstoneEvent {
  uid: string;
  action: 'DELETE_PERMANENT' | 'DISABLE';
  timestampMillis: number;
  actorUid: string;
}

export type WinnerCloudDeleteStatus = 'PENDING' | 'DONE' | 'FAILED';

export interface WinnerTombstoneRecord {
  winId: string;
  deletedAtMillis: number;
  deletedByUid: string;
  cloudDeleteStatus: WinnerCloudDeleteStatus;
  attempts: number;
  lastAttemptMillis: number | null;
  lastError: string | null;
}

export type WinnerDualDeleteOutcome =
  | 'BOTH_CONFIRMED'
  | 'LOCAL_DONE_CLOUD_PENDING'
  | 'CLOUD_DONE_LOCAL_FAILED'
  | 'FAILED';

export interface WinnerDualDeleteResult {
  outcome: WinnerDualDeleteOutcome;
  requestedCount: number;
  localDeletedCount: number;
  cloudConfirmedIdsCount: number;
  cloudPendingIdsCount: number;
  cloudFailedIdsCount: number;
  messageAr: string;
}

export type ThreadStatusFilter = 'ALL' | 'UNREAD' | 'PENDING' | 'RESOLVED';

export interface AdminSupportThread {
  uid: string;
  userName: string;
  userPhone: string;
  lastMessage: string;
  updatedAtMillis: number;
  unreadByAdmin: number;
  status?: 'OPEN' | 'RESOLVED' | 'PENDING_SYNC';
  isHidden?: boolean;
  messages: ChatMessage[];
}

export interface AdminDashboardKpis {
  totalCustomers: number;
  syncedCustomers: number;
  pendingSyncCustomers: number;
  availablePrizes: number;
  distributedPrizes: number;
  wheelWinnersCount: number;
  unreadMessagesCount: number;
}

// ====================== PROMPT 4: HYBRID REAL-TIME SYNC & DB CONTROL ======================

export type SyncRelayLifecycleStatus =
  | 'LOCAL_SAVED'
  | 'SENDING'
  | 'SENT_TO_FIRESTORE'
  | 'RECEIVED_BY_TARGET'
  | 'SAVED_LOCALLY_AT_TARGET'
  | 'SYNCED'
  | 'FAILED';

export type SyncRelayEventType =
  | 'CUSTOMER_UPSERT'
  | 'VOUCHER_LOGIN_RECORDED'
  | 'DAILY_USAGE_DELTA'
  | 'WHEEL_WIN'
  | 'NITRO_CARD_WIN'
  | 'PRIZE_ASSIGNMENT'
  | 'MY_PRIZE_DELIVERED'
  | 'PRIZE_STOCK_OUT_ALERT'
  | 'SUPPORT_MESSAGE'
  | 'SUPPORT_READ_RECEIPT'
  | 'TOMBSTONE'
  | 'WINNER_TOMBSTONE'
  | 'ATTEMPTS_ADJUSTED'
  | 'SYNC_RESET_EPOCH';

export type SyncRelayDeliveryStatus =
  | 'SENT_TO_RELAY'
  | 'RECEIVED_BY_TARGET'
  | 'ACK_SAVED';

export interface SyncRelayEnvelope {
  eventId: string;
  senderUid: string;
  senderDeviceId: string;
  recipientUid: string;
  recipientDeviceId: string;
  eventType: SyncRelayEventType;
  entityId: string;
  schemaVersion: number;
  sequenceNumber: number;
  resetEpoch: number;
  payload: string;
  createdAtMillis: number;
  expiresAtMillis: number;
  deliveryStatus: SyncRelayDeliveryStatus;
  acknowledgedAtMillis: number | null;
  acknowledgedByUid: string | null;
}

export interface ClientSyncReport {
  lastSyncedAtMillis: number | null;
  sentCount: number;
  receivedCount: number;
  failedCount: number;
  pendingCount: number;
  connectionState: 'online' | 'offline';
  latestStatus: SyncRelayLifecycleStatus;
  lastError: string | null;
}

export type DbOperationType =
  | 'auto_cleanup'
  | 'manual_cleanup'
  | 'backup'
  | 'restore'
  | 'delete_data'
  | 'database_reset'
  | 'relay_cleanup'
  | 'legacy_migration';

export interface DbOperationLogEntry {
  id: string;
  operationType: DbOperationType;
  reason: string;
  sizeBeforeBytes: number;
  sizeAfterBytes: number;
  freedBytes: number;
  deletedRecordsCount: number;
  executedAtMillis: number;
  details: string;
}

export interface DbSizeHistoryPoint {
  id: string;
  recordedAtMillis: number;
  localDbBytes: number;
  relayEstimatedBytes: number;
}

export interface StoreSizeBreakdownItem {
  storeName: string;
  labelAr: string;
  recordsCount: number;
  estimatedBytes: number;
  cleanupEligible: boolean;
}

export interface LocalDbSizeSummary {
  totalBytes: number;
  maxBytes: number;
  percentUsed: number;
  nearLimit: boolean;
  overLimit: boolean;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  estimatedByApp: boolean;
  stores: StoreSizeBreakdownItem[];
}

export interface RelayMonitorSummary {
  docCount: number;
  estimatedBytes: number;
  pendingCount: number;
  ackedCount: number;
  failedCount: number;
  expiredCount: number;
  lastCleanupAtMillis: number | null;
  ttlHours: number;
  estimatedNoticeAr: string;
}

export interface LegacyMigrationCounts {
  users: number;
  dailyUsage: number;
  vouchers: number;
  gameWinners: number;
  chatThreads: number;
  chatMessages: number;
}

export interface LegacyMigrationSummary {
  executedAtMillis: number;
  preCounts: LegacyMigrationCounts;
  postLocalCounts: LegacyMigrationCounts;
  matched: boolean;
  errors: string[];
  legacyCleanupExecuted: boolean;
}

export interface AggregatedHistoricalUsageSummary {
  id: string;
  periodLabel: string;
  totalBytes: number;
  totalSeconds: number;
  vouchersCount: number;
  prunedAtMillis: number;
}

// ====================== ADVERTISING & REWARDED ATTEMPTS SYSTEM ======================

export type AdType = 'TEXT' | 'IMAGE' | 'VIDEO';
export type AdRequirementMode = 'MANDATORY' | 'OPTIONAL';
export type AdPlacement = 'WHEEL' | 'OVERLAY';
export type AdAnalyticsPeriod = 'today' | '7d' | '30d' | 'month' | 'all';

export interface AdCampaign {
  id: string;
  title: string;
  adType: AdType;
  textContent: string;
  mediaUrl: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  isEnabled: boolean;
  isArchived: boolean;
  requirementMode: AdRequirementMode;
  rewardAttempts: number;
  maxDailyClaimsPerUser: number;
  showInWheel: boolean;
  showInOverlay: boolean;
  wheelDurationSeconds: number;
  overlayDurationSeconds: number;
  priorityOrder: number;
  createdByUid: string;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface AdCampaignInput {
  id?: string;
  title: string;
  adType: AdType;
  textContent: string;
  mediaUrl?: string;
  storagePath?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  isEnabled: boolean;
  isArchived: boolean;
  requirementMode: AdRequirementMode;
  rewardAttempts: number;
  maxDailyClaimsPerUser?: number;
  showInWheel: boolean;
  showInOverlay: boolean;
  wheelDurationSeconds: number;
  overlayDurationSeconds: number;
  priorityOrder: number;
  mediaFile?: File | null;
}

export interface AdDailyCapRecord {
  capId: string;
  uid: string;
  adId: string;
  dateYmd: string;
  voucherHash?: string;
  maskedVoucher?: string;
  claimsCount: number;
  maxDailyClaims: number;
  lastClaimId: string;
  updatedAtMillis: number;
}

export interface AdDailyStatRecord {
  statId: string;
  dateYmd: string;
  adId: string;
  adTitle: string;
  adType: AdType;
  viewsCount: number;
  completedViews: number;
  skippedViews: number;
  actualDownloadCount: number;
  downloadedBytes: number;
  attemptsGranted: number;
  updatedAtMillis: number;
}

export interface PerAdAnalyticsRow {
  adId: string;
  adTitle: string;
  adType: AdType;
  fileSizeBytes: number;
  viewsCount: number;
  downloadedBytes: number;
  actualDownloadCount: number;
  completedViews: number;
  skippedViews: number;
  attemptsGranted: number;
  isEnabled: boolean;
  isArchived: boolean;
}

export interface AdAnalyticsSummary {
  period: AdAnalyticsPeriod;
  storageUsedBytes: number;
  imageStorageBytes: number;
  videoStorageBytes: number;
  downloadedTransferBytes: number;
  totalViews: number;
  activeAdsCount: number;
  archivedAdsCount: number;
  totalCompletedViews: number;
  totalSkippedViews: number;
  totalAttemptsGranted: number;
  perAdRows: PerAdAnalyticsRow[];
  lastUpdatedMillis: number;
  transferTrackingNoteAr: string;
}

export interface AdRewardClaimResult {
  claimed: boolean;
  alreadyClaimed: boolean;
  dailyLimitReached?: boolean;
  grantedAttempts: number;
  nextRemainingAttempts: number;
  remainingTodayForCard?: number;
  messageAr: string;
}

export interface AdWatchSessionStartResponse {
  ok: boolean;
  sessionId?: string;
  requiredSeconds?: number;
  dateYmd?: string;
  voucherHash?: string;
  dailyLimitReached?: boolean;
  remainingTodayForCard?: number;
  messageAr?: string;
}

// ====================== LUCK WHEEL GOVERNANCE & SERVER RNG ======================

export type WheelOddsMode = 'CUSTOM' | 'UNIFIED';

export interface CardTierAttemptsRule {
  tierId: string;
  label: string;
  priceLabel: string;
  sizeLabel: string;
  estimatedBytes: number;
  timeLabel?: string;
  estimatedSeconds?: number;
  enabled: boolean;
  initialAttempts: number;
}

export interface WheelPrizeOddsRule {
  tierId: string;
  prizeProfile: string;
  enabled: boolean;
  probabilityPercent: number;
}

export interface WheelGovernanceConfig {
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
  cardTierRules: CardTierAttemptsRule[];
  oddsMode: WheelOddsMode;
  unifiedRatePercent: number;
  selectedPrizeTierIds: string[];
  prizeOddsRules: WheelPrizeOddsRule[];
  updatedByUid: string;
  updatedAtMillis: number;
}

export interface WheelSpinServerResult {
  ok: boolean;
  spinId?: string;
  isWinner: boolean;
  wonPrizeProfile: string | null;
  nextRemainingAttempts?: number;
  messageAr: string;
}

export interface CardFirstLoginGrantResult {
  ok: boolean;
  alreadyGranted: boolean;
  grantedAttempts: number;
  nextRemainingAttempts: number;
  matchedTierLabel?: string;
  messageAr: string;
}

// ====================== TOP CONSUMERS & WEEKLY WINNER ARCHIVE ======================

export interface WeeklyConsumerVoucherDetail {
  voucherCode: string;
  maskedCode: string;
  packageName: string;
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  hasSeparateDlUl: boolean;
  secondsUsed: number;
  lastUsedAtMillis: number;
}

export interface WeeklyConsumerDailyDetail {
  dateYmd: string;
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  secondsUsed: number;
}

export type WeeklyUsageProvenance =
  | 'DAILY_BREAKDOWN'
  | 'CUSTOMER_DAILY_RECORDS'
  | 'TIMESTAMP_FALLBACK';

export interface WeeklyConsumerRankEntry {
  rank: number;
  uid: string;
  customerName: string;
  avatarData?: string;
  primaryVoucherCode: string;
  primaryMaskedVoucher: string;
  linkedVouchersCount: number;
  vouchers: WeeklyConsumerVoucherDetail[];
  dailyPoints: WeeklyConsumerDailyDetail[];
  totalBytes: number;
  downloadBytes: number;
  uploadBytes: number;
  hasSeparateDlUl: boolean;
  percentOfTotal: number;
  lastActivityAtMillis: number;
  dataProvenance: WeeklyUsageProvenance;
}

export interface WeeklyWinnerEntry {
  uid: string;
  customerName: string;
  avatarData?: string;
  primaryVoucherCode: string;
  primaryMaskedVoucher: string;
  totalBytes: number;
  downloadBytes: number;
  uploadBytes: number;
  hasSeparateDlUl: boolean;
  percentOfTotal: number;
  lastActivityAtMillis: number;
}

export type WeeklyArchiveStatus = 'PROVISIONAL' | 'FINALIZED';

export interface WeeklyArchiveCorrectionEntry {
  id: string;
  correctedAtMillis: number;
  actorUid: string;
  reason: string;
  previousWinnerUids: string[];
  previousWinnerNames: string[];
  previousTopBytes: number;
  newWinnerUids: string[];
  newWinnerNames: string[];
  newTopBytes: number;
  previousTotalWeeklyBytes: number;
  newTotalWeeklyBytes: number;
}

export interface WeeklyTopConsumerArchiveRecord {
  weekId: string; // yyyy-MM-dd (Saturday in Asia/Aden)
  startYmd: string;
  endYmd: string;
  startAtMillis: number;
  endAtMillis: number;
  status: WeeklyArchiveStatus;
  finalizedAtMillis: number | null;
  totalWeeklyBytes: number;
  totalWeeklyDownloadBytes: number;
  totalWeeklyUploadBytes: number;
  hasSeparateDlUl: boolean;
  activeConsumersCount: number;
  winners: WeeklyWinnerEntry[];
  isJointTie: boolean;
  top10: WeeklyConsumerRankEntry[];
  correctionLogs: WeeklyArchiveCorrectionEntry[];
  updatedByUid?: string;
  updatedAtMillis?: number;
}

// ============== WEEKLY WINNER HOME SHOWCASE & AUTO PRIZE CODES ==============

export interface PublicWeeklyWinnerItem {
  customerName: string;
  totalBytes: number;
}

export interface WeeklyWinnerShowcaseConfig {
  isVisible: boolean;
  weekId: string;
  startYmd: string;
  endYmd: string;
  isJointTie: boolean;
  winners: PublicWeeklyWinnerItem[];
  updatedAtMillis: number;
  updatedByUid?: string;
}

export interface WeeklyWinnerRewardConfig {
  autoSendEnabled: boolean;
  giftLabel: string;
  messageTemplate: string;
  updatedAtMillis: number;
  updatedByUid?: string;
}

export interface WeeklyCompetitionBaselineBucket {
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  secondsUsed?: number;
}

export interface WeeklyCompetitionResetState {
  activeWeekId: string; // Week window where this reset baseline applies (yyyy-MM-dd)
  announcedWeekId: string; // Week whose winner announcement triggered this reset
  resetAtMillis: number; // Timestamp of announcement/reset (0 when inactive)
  resetDateYmd: string; // Asia/Aden yyyy-MM-dd on which reset occurred
  baselinesByUid: Record<string, Record<string, WeeklyCompetitionBaselineBucket>>;
  resetRoundNumber: number; // Monotonic count of contestant resets applied
  updatedByUid?: string;
  updatedAtMillis: number;
}

export type WeeklyPrizeCodeStatus = 'AVAILABLE' | 'SENT' | 'DISABLED';

export interface WeeklyPrizeCodeRecord {
  id: string;
  code: string;
  codeHash: string;
  maskedCode: string;
  label: string;
  status: WeeklyPrizeCodeStatus;
  assignedWeekId?: string | null;
  assignedWinnerUid?: string | null;
  assignedWinnerName?: string | null;
  sentAtMillis?: number | null;
  createdAtMillis: number;
  createdByUid?: string;
}

export interface WeeklyWinnerDeliveryRecord {
  deliveryId: string; // deterministic `${weekId}__${winnerUid}`
  weekId: string;
  startYmd: string;
  endYmd: string;
  winnerUid: string;
  winnerName: string;
  prizeCode: string;
  maskedCode: string;
  giftLabel: string;
  sentAtMillis: number;
  sentByUid: string;
  acknowledgedAtMillis: number | null;
}

// ====================== NITRO SCRATCH CARDS («بطائق نيترو») CORE ENGINE TYPES ======================

export type NitroScratchCardStatus = 'HIDDEN' | 'REVEALED';

export type NitroScratchCardOutcome = 'WIN' | 'LOSS' | 'PENDING_STOCK';

export type NitroScratchRoundStatus = 'ACTIVE' | 'COMPLETED';

/**
 * Server-only pre-determined card outcome sealed before cards are shown to the client.
 * NEVER sent to the client while status === 'HIDDEN'.
 */
export interface NitroSealedCardOutcome {
  cardId: string;
  cardIndex: number; // 0..5
  uid: string;
  roundId: string;
  isWinner: boolean;
  prizeProfile: string | null;
  prizeRuleId: string | null;
  rollBasisPoints: number; // 0..9999 from server CSPRNG
  createdAtMillis: number;
}

/**
 * Auditable record persisted for every individual revealed scratch card.
 * Contains all required compliance & audit fields.
 */
export interface NitroScratchCardRecord {
  cardId: string;
  cardIndex: number;
  roundId: string;
  uid: string;
  createdAtMillis: number;
  revealedAtMillis: number;
  outcome: NitroScratchCardOutcome;
  isWinner: boolean;
  prizeId: string | null;
  prizeProfile: string | null;
  prizeCode: string | null; // Plaintext only for the rightful owner after real stock allocation; null if LOSS or PENDING_STOCK
  maskedPrizeCode: string | null;
  attemptConsumed: boolean;
  revealRequestId: string;
  statusMessageAr: string;
}

/**
 * Safe public card projection returned to the client UI.
 * Enforces zero-leakage: HIDDEN cards contain NO outcome, NO isWinner, NO prizeId, NO prizeCode.
 */
export type NitroScratchCardPublicView =
  | {
      cardId: string;
      cardIndex: number;
      status: 'HIDDEN';
    }
  | {
      cardId: string;
      cardIndex: number;
      status: 'REVEALED';
      revealedAtMillis: number;
      outcome: NitroScratchCardOutcome;
      isWinner: boolean;
      prizeId: string | null;
      prizeProfile: string | null;
      prizeCode: string | null;
      maskedPrizeCode: string | null;
      attemptConsumed: boolean;
      statusMessageAr: string;
    };

/**
 * Authoritative 6-card round state returned safely to the client.
 */
export interface NitroScratchRoundPublicState {
  roundId: string;
  uid: string;
  status: NitroScratchRoundStatus;
  createdAtMillis: number;
  completedAtMillis: number | null;
  totalCards: 6;
  revealedCount: number;
  cards: NitroScratchCardPublicView[];
  allSixRevealed: boolean;
  showLoadMoreButton: boolean;
  canLoadMore: boolean;
  outOfAttempts: boolean;
  remainingAttempts: number;
  gameEnabled?: boolean;
  revealThresholdPercent?: number;
}

/**
 * Backorder record created when a customer legitimately wins a scratch card
 * while the prize voucher inventory is empty. Fulfilled automatically (FIFO) on Admin restock.
 */
export type NitroPrizeBackorderStatus = 'PENDING_STOCK' | 'FULFILLED';

export interface NitroPrizeBackorderRecord {
  backorderId: string; // deterministic: cardId
  cardId: string;
  roundId: string;
  uid: string;
  userName: string;
  userPhone: string;
  prizeProfile: string;
  status: NitroPrizeBackorderStatus;
  createdAtMillis: number;
  fulfilledAtMillis: number | null;
  fulfilledPrizeId: string | null;
  fulfilledMaskedCode: string | null;
  customerNotifiedAtMillis: number | null;
}

/**
 * Customer's «صندوق الهدايا» (Gift Box) inbox record.
 */
export type UserMyPrizeStatus = 'DELIVERED' | 'ACKNOWLEDGED' | 'REDEEMED';

export interface UserMyPrizeRecord {
  prizeDeliveryId: string; // deterministic: cardId
  uid: string;
  cardId: string;
  roundId: string;
  prizeId: string;
  prizeProfile: string;
  prizeCode: string;
  maskedCode: string;
  sourceGame: 'NITRO_CARDS' | 'WHEEL' | 'MATCH_PREDICTIONS';
  status: UserMyPrizeStatus;
  awardedAtMillis: number;
  deliveredAtMillis: number;
  acknowledgedAtMillis: number | null;
  fulfilledFromBackorder: boolean;
  hiddenByCustomer?: boolean;
  hiddenAtMillis?: number | null;
  expiresAtMillis?: number | null;
}

export interface NitroGameStatsSummary {
  totalRounds: number;
  totalRevealedCards: number;
  totalWins: number;
  totalLosses: number;
  pendingBackorders: number;
  recentParticipations: NitroScratchCardRecord[];
}

/**
 * Admin stock-out alert generated automatically whenever a customer wins while inventory is empty.
 */
export interface AdminStockAlertRecord {
  alertId: string;
  type: 'PRIZE_STOCK_DEPLETED';
  severity: 'HIGH' | 'CRITICAL';
  triggeredByUid: string;
  triggeredByCardId: string;
  triggeredByRoundId: string;
  pendingBackordersCount: number;
  messageAr: string;
  createdAtMillis: number;
  resolvedAtMillis: number | null;
  resolved: boolean;
}

/**
 * Offline-safe idempotent pending operation for Nitro Scratch Cards.
 * Never fabricates a win offline; synced & reconciled strictly on reconnect.
 */
export type NitroCardPendingOpKind = 'CREATE_ROUND' | 'REVEAL_CARD';

export type NitroCardPendingOpStatus =
  | 'QUEUED_OFFLINE'
  | 'SYNCING'
  | 'CONFIRMED'
  | 'CONFLICT_RESOLVED'
  | 'FAILED';

export interface NitroCardPendingOp {
  requestId: string;
  uid: string;
  kind: NitroCardPendingOpKind;
  roundId?: string;
  cardId?: string;
  createdAtMillis: number;
  status: NitroCardPendingOpStatus;
  attemptsCount: number;
  lastErrorAr?: string | null;
}

export interface NitroCardsProbabilitySegment {
  ruleId: string | null;
  label: string;
  isWinner: boolean;
  probabilityPercent: number;
  basisPoints: number; // integer 0..10000
  startBp: number; // inclusive
  endBp: number; // exclusive
}

export interface NitroCardsProbabilityTable {
  totalBasisPoints: 10000;
  totalWinBasisPoints: number;
  lossBasisPoints: number;
  totalWinPercent: number;
  lossPercent: number;
  segments: NitroCardsProbabilitySegment[];
}

// ====================== CUSTOMER WI-FI & DEVICES HISTORY («الأجهزة») ======================

export interface NativeWifiConnectionSnapshot {
  supported: boolean;
  wifiConnected: boolean;
  ssid: string | null;
  bssid: string | null;
  permissionGranted: boolean;
  timestampMillis: number;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  capturedAt?: string | null;
}

export interface CustomerWifiDeviceRecord {
  id: string;
  storageKey?: string;
  uid: string;
  networkKey: string;
  ssid: string | null;
  bssid: string | null;
  firstConnectedAtMillis: number;
  lastConnectedAtMillis: number;
  connectionCount: number;
  pendingIncrement?: number;
  syncState?: 'SYNCED' | 'PENDING_SYNC';
  updatedAtMillis: number;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  capturedAt?: string | null;
}

// ====================== ADMIN CUSTOMER APP USAGE REPORT (FETCH & PURGE) ======================

export type CustomerAppUsagePeriodKey = 'today' | 'last7Days';

export interface CustomerAppUsageCompactEntry {
  appName: string;
  packageName: string;
  rxBytes: number;
  txBytes: number;
  totalBytes: number;
  sharePercent: number;
}

export interface CustomerAppUsagePeriodSummary {
  totalRxBytes: number;
  totalTxBytes: number;
  totalBytes: number;
  apps: CustomerAppUsageCompactEntry[];
}

export interface CustomerAppUsageSnapshotPayload {
  uid: string;
  schemaVersion: 1;
  capturedAtMillis: number;
  today: CustomerAppUsagePeriodSummary;
  last7Days: CustomerAppUsagePeriodSummary;
}

export interface CustomerAppUsagePullRequest {
  uid: string;
  status: 'PENDING';
  requestedByUid: string;
  requestedAtMillis: number;
}

export interface AdminLocalCustomerAppUsageRecord {
  uid: string;
  customerName: string;
  customerPhone: string;
  capturedAtMillis: number;
  fetchedAtMillis: number;
  cloudDeletedAtMillis: number | null;
  pendingCloudDelete: boolean;
  today: CustomerAppUsagePeriodSummary;
  last7Days: CustomerAppUsagePeriodSummary;
}

// ====================== MULTI-USE VOUCHER PROTECTION & REJECTED VOUCHER ANALYSIS ======================

export type VoucherExpirationReason =
  | 'QUOTA_EXHAUSTED'
  | 'TIME_EXPIRED'
  | 'VALIDITY_EXPIRED'
  | 'UNKNOWN_REJECTED';

export interface VoucherDailyUsageHistoryRow {
  dateYmd: string;
  bytesUsed: number;
  downloadBytes: number;
  uploadBytes: number;
  secondsUsed: number;
  sessionsCount: number;
}

export interface VoucherAccountUsageShare {
  uid: string;
  accountName: string;
  bytesUsed: number;
  secondsUsed: number;
  percentOfTotal: number;
  hasMeasuredUsage: boolean;
  isCurrentUser: boolean;
  lastUsedAtMillis: number;
}

export interface RejectedVoucherAnalysisReport {
  id: string;
  voucherCode: string;
  maskedCode: string;
  voucherHash: string;
  previouslyUsedByCurrentUser: boolean;
  expirationReason: VoucherExpirationReason;
  expirationReasonTitleAr: string;
  expirationReasonDetailAr: string;
  mikrotikRawError: string;
  totalBytesUsed: number;
  remainBytes: number;
  hasDataQuota?: boolean;
  sessionTimeLeft: string;
  firstUsedAtMillis: number;
  lastUsedAtMillis: number;
  sessionsCount: number;
  dailyUsageHistory: VoucherDailyUsageHistoryRow[];
  accountShares: VoucherAccountUsageShare[];
  otherAccountsUsed: boolean;
  totalCombinedBytesAcrossAccounts: number;
  analyzedAtMillis: number;
  archivedToMultiUseAtMillis: number | null;
  source: 'REJECTED_LOGIN' | 'MULTI_USE_ALERT';
}

export type VoucherGuardSessionStatus =
  | 'ACTIVE'
  | 'LOGGED_OUT'
  | 'KICKED_BY_OWNER'
  | 'BLOCKED';

export interface VoucherGuardRecord {
  voucherHash: string;
  maskedCode: string;
  ownerUid: string;
  ownerName: string;
  firstClaimedAtMillis: number;
  updatedAtMillis: number;
  activeSessionId: string;
  activeActorUid: string;
  activeActorName: string;
}

export interface VoucherGuardSessionRecord {
  sessionId: string;
  voucherHash: string;
  actorUid: string;
  actorName: string;
  deviceId: string;
  status: VoucherGuardSessionStatus;
  startedAtMillis: number;
  lastSeenAtMillis: number;
  endedAtMillis: number | null;
  kickedByUid: string | null;
  kickedByName: string | null;
}

export interface VoucherGuardBlockRecord {
  id: string;
  voucherHash: string;
  maskedCode: string;
  blockedActorUid: string;
  blockedActorName: string;
  blockedDeviceId: string;
  blockedByUid: string;
  blockedByName: string;
  isActive: boolean;
  createdAtMillis: number;
  unblockedAtMillis: number | null;
}

export interface VoucherGuardAccountUsageRecord {
  uid: string;
  voucherHash: string;
  accountName: string;
  bytesUsed: number;
  secondsUsed: number;
  remainBytes: number;
  sessionsCount: number;
  lastUsedAtMillis: number;
  updatedAtMillis: number;
}

export type MultiUseIncidentAction =
  | 'PENDING'
  | 'DISMISSED'
  | 'ALLOWED'
  | 'KICKED'
  | 'BLOCKED'
  | 'UNBLOCKED';

export interface MultiUseIncidentRecord {
  id: string;
  voucherHash: string;
  voucherCode: string;
  maskedCode: string;
  ownerUid: string;
  ownerName: string;
  otherActorUid: string;
  otherActorName: string;
  otherDeviceId: string;
  sessionId: string;
  actionTaken: MultiUseIncidentAction;
  statusLabelAr: string;
  detectedAtMillis: number;
  resolvedAtMillis: number | null;
  isRead: boolean;
  ownerBytesUsed: number;
  otherBytesUsed: number;
  ownerPercent: number;
  otherPercent: number;
}

export type SupportInboxNoticeKind =
  | 'MULTI_USE_KICKED'
  | 'MULTI_USE_BLOCKED'
  | 'MULTI_USE_BLOCK_DENIED';

export interface SupportInboxNotificationRecord {
  id: string;
  recipientUid: string;
  kind: SupportInboxNoticeKind;
  titleAr: string;
  bodyAr: string;
  voucherHash: string;
  maskedCode: string;
  ownerUid: string;
  ownerName: string;
  createdAtMillis: number;
  isRead: boolean;
}
