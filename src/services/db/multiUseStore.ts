import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  SupportInboxNotificationRecord,
  VoucherGuardBlockRecord,
} from '../../types/nitroFeatures';
import {
  broadcastSyncNotification,
  deleteOneFromStore,
  getAllFromStore,
  putOneInStore,
} from './dbCore';

export async function loadLocalRejectedVoucherNotices(): Promise<
  RejectedVoucherAnalysisReport[]
> {
  const rows = await getAllFromStore<RejectedVoucherAnalysisReport>(
    'rejected_voucher_notices'
  );
  return rows.sort((a, b) => b.analyzedAtMillis - a.analyzedAtMillis);
}

export async function saveLocalRejectedVoucherNotice(
  report: RejectedVoucherAnalysisReport
): Promise<RejectedVoucherAnalysisReport[]> {
  await putOneInStore('rejected_voucher_notices', report);
  broadcastSyncNotification('rejected_voucher_notices');
  return loadLocalRejectedVoucherNotices();
}

export async function deleteLocalRejectedVoucherNotice(
  id: string
): Promise<RejectedVoucherAnalysisReport[]> {
  await deleteOneFromStore('rejected_voucher_notices', id);
  broadcastSyncNotification('rejected_voucher_notices');
  return loadLocalRejectedVoucherNotices();
}

export async function loadLocalMultiUseIncidents(): Promise<
  MultiUseIncidentRecord[]
> {
  const rows = await getAllFromStore<MultiUseIncidentRecord>(
    'multi_use_incidents'
  );
  return rows.sort((a, b) => b.detectedAtMillis - a.detectedAtMillis);
}

export async function saveLocalMultiUseIncident(
  incident: MultiUseIncidentRecord
): Promise<MultiUseIncidentRecord[]> {
  await putOneInStore('multi_use_incidents', incident);
  broadcastSyncNotification('multi_use_incidents');
  return loadLocalMultiUseIncidents();
}

export async function deleteLocalMultiUseIncident(
  id: string
): Promise<MultiUseIncidentRecord[]> {
  await deleteOneFromStore('multi_use_incidents', id);
  broadcastSyncNotification('multi_use_incidents');
  return loadLocalMultiUseIncidents();
}

export async function loadLocalMultiUseBlocks(): Promise<
  VoucherGuardBlockRecord[]
> {
  const rows = await getAllFromStore<VoucherGuardBlockRecord>(
    'multi_use_blocks'
  );
  return rows.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

export async function saveLocalMultiUseBlock(
  block: VoucherGuardBlockRecord
): Promise<VoucherGuardBlockRecord[]> {
  await putOneInStore('multi_use_blocks', block);
  broadcastSyncNotification('multi_use_blocks');
  return loadLocalMultiUseBlocks();
}

export async function deleteLocalMultiUseBlock(
  id: string
): Promise<VoucherGuardBlockRecord[]> {
  await deleteOneFromStore('multi_use_blocks', id);
  broadcastSyncNotification('multi_use_blocks');
  return loadLocalMultiUseBlocks();
}

export async function loadLocalSupportInboxNotices(): Promise<
  SupportInboxNotificationRecord[]
> {
  const rows = await getAllFromStore<SupportInboxNotificationRecord>(
    'support_inbox_notices'
  );
  return rows.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
}

export async function saveLocalSupportInboxNotice(
  notice: SupportInboxNotificationRecord
): Promise<SupportInboxNotificationRecord[]> {
  await putOneInStore('support_inbox_notices', notice);
  broadcastSyncNotification('support_inbox_notices');
  return loadLocalSupportInboxNotices();
}

export async function deleteLocalSupportInboxNotice(
  id: string
): Promise<SupportInboxNotificationRecord[]> {
  await deleteOneFromStore('support_inbox_notices', id);
  broadcastSyncNotification('support_inbox_notices');
  return loadLocalSupportInboxNotices();
}
