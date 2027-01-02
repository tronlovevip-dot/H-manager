import { useCallback, type Dispatch, type SetStateAction } from 'react';
import type { User } from 'firebase/auth';
import type {
  AdminSupportThread,
  ChatMessage,
  UserProfile,
} from '../types/nitroFeatures';
import {
  loadPendingSyncQueue,
  saveLocalSupportMessage,
  setLocalThreadHiddenState,
  updateLocalThreadReadStatus,
} from '../services/localNitroDb';
import {
  MAX_SUPPORT_CLOUD_MEDIA_CHARS,
  markCloudSupportThreadReadByAdmin,
  mirrorSupportMessageToCloudChatDetailed,
  pushPendingOutboxToRelay,
  recordLocalAdminThreadReadMillis,
  setCloudSupportThreadHidden,
} from '../services/relaySyncService';
import { AndroidBridge } from '../utils/androidBridge';
import {
  buildSupportMessagePreviewText,
  type SupportMediaAttachment,
} from '../utils/supportMediaLogic';
import { normalizeSupportAdminDisplayName } from '../utils/supportProfileLogic';

interface UsePortalSupportActionsParams {
  firebaseUser: User | null;
  isCloudAdmin: boolean;
  isVerifiedSession: boolean;
  localActorUid: string;
  resolvedAccountName: string;
  adminDisplayName?: string;
  userProfile: UserProfile | null;
  setAdminThreads: Dispatch<SetStateAction<AdminSupportThread[]>>;
  setPendingSyncCount: Dispatch<SetStateAction<number>>;
  setIsChatSending: Dispatch<SetStateAction<boolean>>;
  showBriefNotice: (msg: string) => void;
}

export function usePortalSupportActions({
  firebaseUser,
  isCloudAdmin,
  isVerifiedSession,
  localActorUid,
  resolvedAccountName,
  adminDisplayName,
  userProfile,
  setAdminThreads,
  setPendingSyncCount,
  setIsChatSending,
  showBriefNotice,
}: UsePortalSupportActionsParams) {
  const effectiveAdminName = normalizeSupportAdminDisplayName(
    adminDisplayName || (isCloudAdmin ? resolvedAccountName : undefined)
  );
  const handleSelectAdminThread = useCallback(
    (uid: string) => {
      const cleanUid = (uid || '').trim();
      if (!cleanUid) return;
      setAdminThreads((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          if (t.uid === cleanUid && t.unreadByAdmin > 0) {
            changed = true;
            return { ...t, unreadByAdmin: 0 };
          }
          return t;
        });
        return changed ? next : prev;
      });
      recordLocalAdminThreadReadMillis(cleanUid, Date.now());
      void updateLocalThreadReadStatus(cleanUid).then(setAdminThreads);
      if (firebaseUser && isCloudAdmin) {
        void markCloudSupportThreadReadByAdmin(cleanUid);
      }
      AndroidBridge.clearSupportNotifications();
    },
    [firebaseUser, isCloudAdmin, setAdminThreads]
  );

  const handleUpdateThreadStatus = useCallback(
    async (uid: string, status: 'OPEN' | 'RESOLVED' | 'PENDING_SYNC') => {
      setAdminThreads(await updateLocalThreadReadStatus(uid, status));
      if (firebaseUser && isCloudAdmin) {
        void markCloudSupportThreadReadByAdmin(uid);
      }
    },
    [firebaseUser, isCloudAdmin, setAdminThreads]
  );

  const handleSetSupportThreadHidden = useCallback(
    async (params: {
      uid: string;
      isHidden: boolean;
      userName?: string;
      userPhone?: string;
    }) => {
      const nextThreads = await setLocalThreadHiddenState({
        threadUid: params.uid,
        isHidden: params.isHidden,
        userName: params.userName,
        userPhone: params.userPhone,
      });
      setAdminThreads(nextThreads);
      showBriefNotice(
        params.isHidden
          ? 'تم إخفاء المحادثة ونقلها إلى قائمة المحادثات المخفية.'
          : 'تم إظهار المحادثة وإعادتها إلى صندوق الدعم.'
      );
      if (firebaseUser && isCloudAdmin) {
        void setCloudSupportThreadHidden({
          threadUid: params.uid,
          isHidden: params.isHidden,
          userName: params.userName,
          userPhone: params.userPhone,
        });
      }
    },
    [firebaseUser, isCloudAdmin, setAdminThreads, showBriefNotice]
  );

  const handleSendAdminReply = useCallback(
    async (params: {
      customerUid: string;
      customerName: string;
      customerPhone: string;
      text: string;
      media?: SupportMediaAttachment | null;
    }) => {
      const cleanText = buildSupportMessagePreviewText({
        text: params.text,
        mediaType: params.media?.mediaType,
        mediaDurationSeconds: params.media?.mediaDurationSeconds,
      });
      if (!cleanText) return;
      if (
        params.media?.mediaDataUrl &&
        params.media.mediaDataUrl.length > MAX_SUPPORT_CLOUD_MEDIA_CHARS
      ) {
        showBriefNotice(
          'حجم المرفق يتجاوز الحد المسموح به (350 كيلوبايت). يرجى اختيار صورة أصغر أو تقصير التسجيل الصوتي.'
        );
        return;
      }
      const replyMsg: ChatMessage = {
        id: `admin-reply-${Date.now()}`,
        senderId: firebaseUser?.uid || 'mt-admin',
        isAdmin: true,
        text: cleanText,
        timestampMillis: Date.now(),
        deliveryStatus: 'PENDING_SEND',
        syncState: 'LOCAL',
        ...(params.media
          ? {
              mediaType: params.media.mediaType,
              mediaDataUrl: params.media.mediaDataUrl,
              mediaMimeType: params.media.mediaMimeType,
              ...(typeof params.media.mediaDurationSeconds === 'number'
                ? { mediaDurationSeconds: params.media.mediaDurationSeconds }
                : {}),
              ...(params.media.mediaFileName
                ? { mediaFileName: params.media.mediaFileName }
                : {}),
            }
          : {}),
      };
      const nextThreads = await saveLocalSupportMessage({
        threadUid: params.customerUid,
        userName: params.customerName,
        userPhone: params.customerPhone,
        message: replyMsg,
        incrementUnreadForAdmin: false,
        queueForSync: !params.media,
      });
      recordLocalAdminThreadReadMillis(params.customerUid, Date.now());
      setAdminThreads(nextThreads);
      AndroidBridge.clearSupportNotifications();
      if (firebaseUser) {
        const [mirrorRes] = await Promise.all([
          mirrorSupportMessageToCloudChatDetailed({
            threadUid: params.customerUid,
            userName: params.customerName,
            userPhone: params.customerPhone,
            message: replyMsg,
            isAdminSender: true,
          }),
          params.media
            ? Promise.resolve(null)
            : pushPendingOutboxToRelay({
                senderUid: firebaseUser.uid,
                isAdmin: true,
              }).catch(() => null),
        ]);
        if (mirrorRes.ok) {
          const deliveredThreads = await saveLocalSupportMessage({
            threadUid: params.customerUid,
            userName: params.customerName,
            userPhone: params.customerPhone,
            message: {
              ...replyMsg,
              deliveryStatus: 'DELIVERED',
              syncState: 'SYNCED',
            },
            incrementUnreadForAdmin: false,
            queueForSync: false,
          });
          setAdminThreads(deliveredThreads);
          showBriefNotice(`تم إرسال رد ${effectiveAdminName} إلى ${params.customerName}`);
        } else {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('nitro:support-pending'));
          }
          showBriefNotice(
            mirrorRes.messageAr ||
              `تم حفظ رد ${effectiveAdminName} محلياً لـ ${params.customerName} وسيتم رفعه تلقائياً عند توفر الاتصال.`
          );
        }
        setPendingSyncCount((await loadPendingSyncQueue()).length);
      } else {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('nitro:support-pending'));
        }
        showBriefNotice(
          `تم حفظ رد ${effectiveAdminName} محلياً لـ ${params.customerName} وسيتم رفعه تلقائياً عند تسجيل الدخول والاتصال.`
        );
      }
    },
    [effectiveAdminName, firebaseUser, setAdminThreads, setPendingSyncCount, showBriefNotice]
  );

  const handleSendSupportMessage = useCallback(
    async (text: string, media?: SupportMediaAttachment | null) => {
      const cleanText = buildSupportMessagePreviewText({
        text,
        mediaType: media?.mediaType,
        mediaDurationSeconds: media?.mediaDurationSeconds,
      });
      if (!cleanText) return;
      if (
        media?.mediaDataUrl &&
        media.mediaDataUrl.length > MAX_SUPPORT_CLOUD_MEDIA_CHARS
      ) {
        showBriefNotice(
          'حجم المرفق يتجاوز الحد المسموح به (350 كيلوبايت). يرجى اختيار صورة أصغر أو تقصير التسجيل الصوتي.'
        );
        return;
      }
      setIsChatSending(true);
      try {
        const msg: ChatMessage = {
          id: `msg-${Date.now()}`,
          senderId: localActorUid,
          isAdmin: false,
          text: cleanText,
          timestampMillis: Date.now(),
          deliveryStatus: 'PENDING_SEND',
          syncState: 'LOCAL',
          ...(media
            ? {
                mediaType: media.mediaType,
                mediaDataUrl: media.mediaDataUrl,
                mediaMimeType: media.mediaMimeType,
                ...(typeof media.mediaDurationSeconds === 'number'
                  ? { mediaDurationSeconds: media.mediaDurationSeconds }
                  : {}),
                ...(media.mediaFileName
                  ? { mediaFileName: media.mediaFileName }
                  : {}),
              }
            : {}),
        };
        const senderName = resolvedAccountName || 'مشترك نيترو';
        const senderPhone = userProfile?.phone || '—';
        const nextThreads = await saveLocalSupportMessage({
          threadUid: localActorUid,
          userName: senderName,
          userPhone: senderPhone,
          message: msg,
          incrementUnreadForAdmin: true,
          queueForSync: !media,
        });
        setAdminThreads(nextThreads);
        setPendingSyncCount((await loadPendingSyncQueue()).length);

        if (firebaseUser && isVerifiedSession) {
          const [mirrorRes, pushRes] = await Promise.all([
            mirrorSupportMessageToCloudChatDetailed({
              threadUid: localActorUid,
              userName: senderName,
              userPhone: senderPhone,
              message: msg,
              isAdminSender: false,
            }),
            media
              ? Promise.resolve({ sentCount: 0, failedCount: 0, lastError: null })
              : pushPendingOutboxToRelay({
                  senderUid: firebaseUser.uid,
                  isAdmin: isCloudAdmin,
                }).catch(() => ({ sentCount: 0, failedCount: 1, lastError: null })),
          ]);
          if (mirrorRes.ok || (!media && pushRes.sentCount > 0)) {
            const deliveredThreads = await saveLocalSupportMessage({
              threadUid: localActorUid,
              userName: senderName,
              userPhone: senderPhone,
              message: {
                ...msg,
                deliveryStatus: 'DELIVERED',
                syncState: 'SYNCED',
              },
              incrementUnreadForAdmin: false,
              queueForSync: false,
            });
            setAdminThreads(deliveredThreads);
          } else {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('nitro:support-pending'));
            }
            if (mirrorRes.messageAr) {
              showBriefNotice(mirrorRes.messageAr);
            }
          }
          setPendingSyncCount((await loadPendingSyncQueue()).length);
        } else if (media) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('nitro:support-pending'));
          }
          showBriefNotice(
            'تم حفظ المرفق محلياً وسيتم إرساله تلقائياً إلى الدعم عند توفر الاتصال وتأكيد الحساب.'
          );
        }
      } finally {
        setIsChatSending(false);
      }
    },
    [
      firebaseUser,
      isCloudAdmin,
      isVerifiedSession,
      localActorUid,
      resolvedAccountName,
      setAdminThreads,
      setIsChatSending,
      setPendingSyncCount,
      showBriefNotice,
      userProfile?.phone,
    ]
  );

  const handleRetrySupportMessage = useCallback(
    async (pendingMsg: ChatMessage) => {
      if (!firebaseUser || !isVerifiedSession) {
        showBriefNotice('لا يوجد اتصال مؤكد الآن. ستُرسل الرسالة تلقائياً فور عودة الاتصال.');
        return;
      }
      const senderName = resolvedAccountName || 'مشترك نيترو';
      const senderPhone = userProfile?.phone || '—';
      setIsChatSending(true);
      try {
        const mirrorRes = await mirrorSupportMessageToCloudChatDetailed({
          threadUid: localActorUid,
          userName: senderName,
          userPhone: senderPhone,
          message: pendingMsg,
          isAdminSender: false,
        });
        if (mirrorRes.ok) {
          const deliveredThreads = await saveLocalSupportMessage({
            threadUid: localActorUid,
            userName: senderName,
            userPhone: senderPhone,
            message: {
              ...pendingMsg,
              deliveryStatus: 'DELIVERED',
              syncState: 'SYNCED',
            },
            incrementUnreadForAdmin: false,
            queueForSync: false,
          });
          setAdminThreads(deliveredThreads);
          setPendingSyncCount((await loadPendingSyncQueue()).length);
          showBriefNotice('تم إرسال الرسالة بنجاح إلى فريق الدعم.');
        } else {
          showBriefNotice(
            mirrorRes.messageAr || 'تعذرت إعادة الإرسال حالياً — تحقق من الاتصال وحاول مجدداً.'
          );
        }
      } finally {
        setIsChatSending(false);
      }
    },
    [
      firebaseUser,
      isVerifiedSession,
      localActorUid,
      resolvedAccountName,
      setAdminThreads,
      setIsChatSending,
      setPendingSyncCount,
      showBriefNotice,
      userProfile?.phone,
    ]
  );

  return {
    handleSelectAdminThread,
    handleUpdateThreadStatus,
    handleSetSupportThreadHidden,
    handleSendAdminReply,
    handleSendSupportMessage,
    handleRetrySupportMessage,
  };
}
