import { Suspense } from 'react';
import type { HotspotConfig } from '../../types/hotspot';
import type {
  MultiUseIncidentRecord,
  RejectedVoucherAnalysisReport,
  UserMyPrizeRecord,
} from '../../types/nitroFeatures';
import type { ThemeMode } from '../../utils/themeMode';
import type { BottomSheetKind } from './InfoBottomSheets';
import { UtilitySideDrawer } from './UtilitySideDrawer';
import { RejectedVoucherNoticeModal } from './RejectedVoucherNoticeModal';
import { MultiUseAlertModal } from './MultiUseAlertModal';
import {
  GiftBoxModal,
  InfoBottomSheets,
  OnboardingGuideModal,
  QRScannerModal,
} from './PortalLazyComponents';

interface PortalOverlaysHostProps {
  config: HotspotConfig;
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
  localActorUid: string;
  adminEmail: string;
  themeMode?: ThemeMode;
  onToggleThemeMode?: () => void;
  qrModalOpen: boolean;
  onCloseQrModal: () => void;
  onQrVoucherDetected: (voucherCode: string) => void;
  sideDrawerOpen: boolean;
  onCloseSideDrawer: () => void;
  onOpenSheet: (sheet: BottomSheetKind) => void;
  onOpenUsageRoute: () => void;
  onOpenProfile: () => void;
  onOpenOnboardingGuide: () => void;
  onLogout: () => Promise<void>;
  onboardingGuideOpen: boolean;
  onboardingIsFirstTime: boolean;
  onboardingUserName: string;
  onCloseOnboardingGuide: () => void;
  activeSheet: BottomSheetKind;
  onCloseSheet: () => void;
  giftBoxModalOpen: boolean;
  onCloseGiftBox: () => void;
  customerMyPrizes: UserMyPrizeRecord[];
  onSoftDeleteGift: (prizeId: string) => Promise<void>;
  onRefreshGiftBox: () => Promise<void>;
  onUseGiftCode: (rawCode: string) => void;
  isRefreshingGiftBox: boolean;
  rejectedVoucherNotice: RejectedVoucherAnalysisReport | null;
  onDismissRejectedNotice: (report: RejectedVoucherAnalysisReport) => void;
  activeMultiUseAlert: MultiUseIncidentRecord | null;
  isMultiUseBusy: boolean;
  onMultiUseAction: (
    action: 'DISMISSED' | 'ALLOWED' | 'KICKED' | 'BLOCKED'
  ) => Promise<void> | void;
}

export function PortalOverlaysHost({
  config,
  isVerifiedSession,
  isCloudAdmin,
  localActorUid,
  adminEmail,
  themeMode,
  onToggleThemeMode,
  qrModalOpen,
  onCloseQrModal,
  onQrVoucherDetected,
  sideDrawerOpen,
  onCloseSideDrawer,
  onOpenSheet,
  onOpenUsageRoute,
  onOpenProfile,
  onOpenOnboardingGuide,
  onLogout,
  onboardingGuideOpen,
  onboardingIsFirstTime,
  onboardingUserName,
  onCloseOnboardingGuide,
  activeSheet,
  onCloseSheet,
  giftBoxModalOpen,
  onCloseGiftBox,
  customerMyPrizes,
  onSoftDeleteGift,
  onRefreshGiftBox,
  onUseGiftCode,
  isRefreshingGiftBox,
  rejectedVoucherNotice,
  onDismissRejectedNotice,
  activeMultiUseAlert,
  isMultiUseBusy,
  onMultiUseAction,
}: PortalOverlaysHostProps) {
  return (
    <>
      {qrModalOpen && (
        <Suspense fallback={null}>
          <QRScannerModal
            open={qrModalOpen}
            onClose={onCloseQrModal}
            onVoucherDetected={onQrVoucherDetected}
          />
        </Suspense>
      )}

      {isVerifiedSession && (
        <UtilitySideDrawer
          open={sideDrawerOpen}
          onClose={onCloseSideDrawer}
          config={config}
          whatsappNumber={config.whatsappNumber}
          phoneNumber={config.phoneNumber}
          developerName={config.developerName}
          onOpenSheet={onOpenSheet}
          onOpenUsageRoute={onOpenUsageRoute}
          onOpenProfile={onOpenProfile}
          onOpenOnboardingGuide={isCloudAdmin ? undefined : onOpenOnboardingGuide}
          onLogout={onLogout}
          adminEmail={adminEmail}
          isAdmin={isCloudAdmin}
          themeMode={themeMode}
          onToggleThemeMode={onToggleThemeMode}
        />
      )}

      {onboardingGuideOpen && (
        <Suspense fallback={null}>
          <OnboardingGuideModal
            open={onboardingGuideOpen}
            onClose={onCloseOnboardingGuide}
            isFirstTimeWelcome={onboardingIsFirstTime}
            userName={onboardingUserName}
          />
        </Suspense>
      )}

      {activeSheet && (
        <Suspense fallback={null}>
          <InfoBottomSheets
            activeSheet={activeSheet}
            config={config}
            onClose={onCloseSheet}
          />
        </Suspense>
      )}

      {isVerifiedSession && !isCloudAdmin && giftBoxModalOpen && (
        <Suspense fallback={null}>
          <GiftBoxModal
            isOpen={giftBoxModalOpen}
            onClose={onCloseGiftBox}
            uid={localActorUid}
            prizes={customerMyPrizes}
            onSoftDeleteGift={onSoftDeleteGift}
            onRefresh={onRefreshGiftBox}
            onUseGiftCode={onUseGiftCode}
            isRefreshing={isRefreshingGiftBox}
          />
        </Suspense>
      )}

      <RejectedVoucherNoticeModal
        report={rejectedVoucherNotice}
        onDismiss={onDismissRejectedNotice}
      />

      <MultiUseAlertModal
        incident={activeMultiUseAlert}
        isBusy={isMultiUseBusy}
        onAction={onMultiUseAction}
      />
    </>
  );
}
