import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Archive,
  ArchiveRestore,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  Megaphone,
  Plus,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type {
  AdCampaign,
  AdCampaignInput,
  AdDailyStatRecord,
  AdRequirementMode,
  AdType,
} from '../../../types/nitroFeatures';
import type { NitroAppItem } from '../../../types/hotspot';
import {
  DEFAULT_PORTAL_MEDIA_CONFIG,
  isCloudDownloadUrl,
  isCloudImageUrl,
  type PortalMediaConfig,
  type PortalSliderImage,
} from '../../../utils/portalMediaLogic';
import { fetchCachedAdMedia } from '../../../services/adSystemService';
import {
  clampAdDurationSeconds,
  clampMaxDailyClaims,
  clampRewardAttempts,
  formatAdBytes,
  formatAdSaveErrorMessage,
  MAX_AD_MEDIA_BYTES,
  resolveAdMediaMimeType,
} from '../../../utils/adSystemLogic';

interface AdminAdsControlSectionProps {
  ads: AdCampaign[];
  adStats: AdDailyStatRecord[];
  onSaveAd: (
    input: AdCampaignInput,
    existingAd: AdCampaign | null,
    onUploadProgress?: (percent: number) => void
  ) => Promise<void>;
  onToggleAdEnabled: (ad: AdCampaign, isEnabled: boolean) => Promise<void>;
  onArchiveAd: (ad: AdCampaign, isArchived: boolean) => Promise<void>;
  onDeleteAd: (ad: AdCampaign) => Promise<void>;
  portalMedia?: PortalMediaConfig;
  defaultAppsMeta?: NitroAppItem[];
  onSavePortalMedia?: (next: PortalMediaConfig) => Promise<void>;
  onUploadPortalMediaFile?: (
    file: File,
    kind: 'slider' | 'apk',
    onProgress?: (percent: number) => void
  ) => Promise<string>;
}

const AD_TYPE_META: Record<
  AdType,
  { label: string; Icon: typeof Type; badgeClass: string }
> = {
  TEXT: {
    label: 'نص كتابي',
    Icon: Type,
    badgeClass:
      'bg-sky-500/15 dark:bg-sky-500/20 border-sky-500/40 dark:border-sky-400/40 text-sky-700 dark:text-sky-200',
  },
  IMAGE: {
    label: 'صورة',
    Icon: ImageIcon,
    badgeClass:
      'bg-emerald-500/15 dark:bg-emerald-500/20 border-emerald-500/40 dark:border-emerald-400/40 text-emerald-700 dark:text-emerald-200',
  },
  VIDEO: {
    label: 'فيديو',
    Icon: Film,
    badgeClass:
      'bg-fuchsia-500/15 dark:bg-fuchsia-500/20 border-fuchsia-500/40 dark:border-fuchsia-400/40 text-fuchsia-700 dark:text-fuchsia-200',
  },
};

export function AdminAdsControlSection({
  ads,
  adStats,
  onSaveAd,
  onToggleAdEnabled,
  onArchiveAd,
  onDeleteAd,
  portalMedia = DEFAULT_PORTAL_MEDIA_CONFIG,
  defaultAppsMeta = [],
  onSavePortalMedia,
  onUploadPortalMediaFile,
}: AdminAdsControlSectionProps) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAd, setEditingAd] = useState<AdCampaign | null>(null);
  const [previewAd, setPreviewAd] = useState<AdCampaign | null>(null);
  const [showArchivedFilter, setShowArchivedFilter] = useState<
    'ALL' | 'ACTIVE' | 'ARCHIVED'
  >('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [adType, setAdType] = useState<AdType>('TEXT');
  const [textContent, setTextContent] = useState('');
  const [requirementMode, setRequirementMode] =
    useState<AdRequirementMode>('OPTIONAL');
  const [rewardAttempts, setRewardAttempts] = useState(1);
  const [maxDailyClaimsPerUser, setMaxDailyClaimsPerUser] = useState(1);
  const [showInWheel, setShowInWheel] = useState(true);
  const [showInOverlay, setShowInOverlay] = useState(true);
  const [wheelDurationSeconds, setWheelDurationSeconds] = useState(10);
  const [overlayDurationSeconds, setOverlayDurationSeconds] = useState(15);
  const [priorityOrder, setPriorityOrder] = useState(1);
  const [isEnabled, setIsEnabled] = useState(true);
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [pickedPreviewUrl, setPickedPreviewUrl] = useState('');
  const [directMediaUrl, setDirectMediaUrl] = useState('');
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState('');
  const [uploadPercent, setUploadPercent] = useState(0);
  const [isSaving, setIsSaving] = useState(false);
  const [showDraftPreview, setShowDraftPreview] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cloud Portal Slider & App Downloads State
  const [mediaSliderVisible, setMediaSliderVisible] = useState(
    portalMedia.sliderVisible
  );
  const [mediaSlides, setMediaSlides] = useState<PortalSliderImage[]>(
    portalMedia.sliderImages
  );
  const [mediaApps, setMediaApps] = useState<NitroAppItem[]>(() =>
    portalMedia.apps.length > 0 ? portalMedia.apps : defaultAppsMeta
  );
  const [newSlideUrl, setNewSlideUrl] = useState('');
  const [newSlideTitle, setNewSlideTitle] = useState('');
  const [mediaUploadPct, setMediaUploadPct] = useState(0);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setMediaSliderVisible(portalMedia.sliderVisible);
    setMediaSlides(portalMedia.sliderImages);
    if (portalMedia.apps.length > 0) {
      setMediaApps(portalMedia.apps);
    } else if (defaultAppsMeta.length > 0) {
      setMediaApps(defaultAppsMeta);
    }
  }, [portalMedia, defaultAppsMeta]);

  useEffect(() => {
    if (!pickedFile) {
      setPickedPreviewUrl('');
      return;
    }
    const url = URL.createObjectURL(pickedFile);
    setPickedPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [pickedFile]);

  useEffect(() => {
    if (!previewAd || previewAd.adType === 'TEXT' || !previewAd.mediaUrl) {
      setResolvedPreviewUrl('');
      return;
    }
    if (!previewAd.mediaUrl.startsWith('firestore-chunks://')) {
      setResolvedPreviewUrl(previewAd.mediaUrl);
      return;
    }
    let cancelled = false;
    let revokeUrl: string | null = null;
    setResolvedPreviewUrl('');
    void fetchCachedAdMedia(previewAd.mediaUrl, previewAd.fileSizeBytes)
      .then((res) => {
        if (cancelled) {
          if (res.revokeAfterUse && res.playableUrl) {
            URL.revokeObjectURL(res.playableUrl);
          }
          return;
        }
        if (res.revokeAfterUse) revokeUrl = res.playableUrl;
        setResolvedPreviewUrl(res.playableUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedPreviewUrl('');
      });
    return () => {
      cancelled = true;
      if (revokeUrl) URL.revokeObjectURL(revokeUrl);
    };
  }, [previewAd]);

  const completedViewsByAdId = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of adStats) {
      map.set(s.adId, (map.get(s.adId) ?? 0) + Math.max(0, s.completedViews));
    }
    return map;
  }, [adStats]);

  const filteredAds = useMemo(() => {
    return ads.filter((ad) => {
      if (showArchivedFilter === 'ACTIVE') return !ad.isArchived;
      if (showArchivedFilter === 'ARCHIVED') return ad.isArchived;
      return true;
    });
  }, [ads, showArchivedFilter]);

  const enabledCount = ads.filter((a) => a.isEnabled && !a.isArchived).length;
  const archivedCount = ads.filter((a) => a.isArchived).length;

  function openCreateDialog() {
    setEditingAd(null);
    setTitle('');
    setAdType('TEXT');
    setTextContent('');
    setRequirementMode('OPTIONAL');
    setRewardAttempts(1);
    setMaxDailyClaimsPerUser(1);
    setShowInWheel(true);
    setShowInOverlay(true);
    setWheelDurationSeconds(10);
    setOverlayDurationSeconds(15);
    setPriorityOrder(ads.length + 1);
    setIsEnabled(true);
    setPickedFile(null);
    setDirectMediaUrl('');
    setUploadPercent(0);
    setShowDraftPreview(false);
    setFeedback(null);
    setEditorOpen(true);
  }

  function openEditDialog(ad: AdCampaign) {
    setEditingAd(ad);
    setTitle(ad.title);
    setAdType(ad.adType);
    setTextContent(ad.textContent);
    setRequirementMode(ad.requirementMode);
    setRewardAttempts(ad.requirementMode === 'MANDATORY' ? 1 : 0);
    setMaxDailyClaimsPerUser(
      clampMaxDailyClaims(ad.maxDailyClaimsPerUser || 1, true)
    );
    setShowInWheel(ad.showInWheel);
    setShowInOverlay(ad.showInOverlay);
    setWheelDurationSeconds(ad.wheelDurationSeconds);
    setOverlayDurationSeconds(ad.overlayDurationSeconds);
    setPriorityOrder(ad.priorityOrder);
    setIsEnabled(ad.isEnabled);
    setPickedFile(null);
    setDirectMediaUrl(
      ad.storagePath.startsWith('external_https/') ? ad.mediaUrl : ''
    );
    setUploadPercent(0);
    setShowDraftPreview(false);
    setFeedback(null);
    setEditorOpen(true);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_AD_MEDIA_BYTES) {
      setFeedback({
        type: 'err',
        text: 'حجم الملف يتجاوز 150 ميجابايت. اختر ملفاً أصغر.',
      });
      return;
    }
    const resolvedMime = resolveAdMediaMimeType(file.name, file.type, adType);
    if (adType === 'IMAGE' && !resolvedMime) {
      setFeedback({ type: 'err', text: 'يرجى اختيار ملف صورة صالح (PNG / JPG / WEBP).' });
      return;
    }
    if (adType === 'VIDEO' && !resolvedMime) {
      setFeedback({ type: 'err', text: 'يرجى اختيار ملف فيديو صالح (MP4 / WEBM).' });
      return;
    }
    setFeedback(null);
    setPickedFile(file);
  }

  async function handleSubmit() {
    setFeedback(null);
    if (!showInWheel && !showInOverlay) {
      setFeedback({
        type: 'err',
        text: 'اختر مكان عرض واحد على الأقل (قسم الهدايا لربح نقاط نيترو أو النافذة المنبثقة).',
      });
      return;
    }
    setIsSaving(true);
    setUploadPercent(0);
    try {
      const trimmedDirectUrl = directMediaUrl.trim();
      await onSaveAd(
        {
          id: editingAd?.id,
          title,
          adType,
          textContent,
          mediaUrl:
            !pickedFile && trimmedDirectUrl
              ? trimmedDirectUrl
              : editingAd?.mediaUrl,
          storagePath: editingAd?.storagePath,
          mimeType: editingAd?.mimeType,
          fileSizeBytes: pickedFile ? pickedFile.size : editingAd?.fileSizeBytes,
          isEnabled,
          isArchived: editingAd?.isArchived ?? false,
          requirementMode,
          rewardAttempts:
            requirementMode === 'MANDATORY'
              ? clampRewardAttempts(1)
              : 0,
          maxDailyClaimsPerUser:
            requirementMode === 'MANDATORY'
              ? clampMaxDailyClaims(maxDailyClaimsPerUser, true)
              : 0,
          showInWheel,
          showInOverlay,
          wheelDurationSeconds: clampAdDurationSeconds(wheelDurationSeconds),
          overlayDurationSeconds: clampAdDurationSeconds(overlayDurationSeconds),
          priorityOrder,
          mediaFile: pickedFile,
        },
        editingAd,
        (pct) => setUploadPercent(pct)
      );
      setEditorOpen(false);
      setFeedback({
        type: 'ok',
        text: editingAd
          ? 'تم تحديث الإعلان ومزامنته بنجاح.'
          : 'تم حفظ الإعلان وإضافته للقائمة بنجاح.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: formatAdSaveErrorMessage(err),
      });
    } finally {
      setIsSaving(false);
    }
  }

  const effectiveDraftMediaUrl =
    pickedPreviewUrl ||
    directMediaUrl.trim() ||
    (editingAd?.mediaUrl && !editingAd.mediaUrl.startsWith('firestore-chunks://')
      ? editingAd.mediaUrl
      : '');

  async function persistPortalMedia(
    nextSlides: PortalSliderImage[],
    nextApps: NitroAppItem[],
    nextVisible: boolean
  ) {
    if (!onSavePortalMedia) return;
    setMediaBusy(true);
    setMediaNotice(null);
    try {
      await onSavePortalMedia({
        apps: nextApps,
        sliderImages: nextSlides,
        sliderVisible: nextVisible,
        updatedAtMillis: Date.now(),
      });
      setMediaNotice({
        type: 'ok',
        text: 'تم حفظ إعدادات السلايدر وروابط التطبيقات في السحابة بنجاح.',
      });
    } catch (err) {
      setMediaNotice({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'تعذر حفظ وسائط النظام في السحابة.',
      });
    } finally {
      setMediaBusy(false);
    }
  }

  async function handleSliderImageFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadPortalMediaFile) return;
    setMediaBusy(true);
    setMediaNotice(null);
    setMediaUploadPct(5);
    try {
      const url = await onUploadPortalMediaFile(file, 'slider', setMediaUploadPct);
      const nextSlides = [
        ...mediaSlides,
        {
          id: `slide_${Date.now()}`,
          imageUrl: url,
          title: newSlideTitle.trim().slice(0, 120),
        },
      ];
      setMediaSlides(nextSlides);
      setNewSlideTitle('');
      await persistPortalMedia(nextSlides, mediaApps, mediaSliderVisible);
    } catch (err) {
      setMediaNotice({
        type: 'err',
        text:
          err instanceof Error ? err.message : 'تعذر رفع صورة السلايدر.',
      });
    } finally {
      setMediaBusy(false);
      setMediaUploadPct(0);
    }
  }

  async function handleAddSlideByUrl() {
    if (!isCloudImageUrl(newSlideUrl)) {
      setMediaNotice({
        type: 'err',
        text: 'أدخل رابط صورة HTTPS صالحاً من السحابة.',
      });
      return;
    }
    const nextSlides = [
      ...mediaSlides,
      {
        id: `slide_${Date.now()}`,
        imageUrl: newSlideUrl.trim(),
        title: newSlideTitle.trim().slice(0, 120),
      },
    ];
    setMediaSlides(nextSlides);
    setNewSlideUrl('');
    setNewSlideTitle('');
    await persistPortalMedia(nextSlides, mediaApps, mediaSliderVisible);
  }

  async function handleAppApkPicked(appId: string, file: File) {
    if (!onUploadPortalMediaFile) return;
    setMediaBusy(true);
    setMediaNotice(null);
    setMediaUploadPct(5);
    try {
      const url = await onUploadPortalMediaFile(file, 'apk', setMediaUploadPct);
      const nextApps = mediaApps.map((app) =>
        app.id === appId ? { ...app, apkFile: url } : app
      );
      setMediaApps(nextApps);
      await persistPortalMedia(mediaSlides, nextApps, mediaSliderVisible);
    } catch (err) {
      setMediaNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'تعذر رفع ملف APK.',
      });
    } finally {
      setMediaBusy(false);
      setMediaUploadPct(0);
    }
  }

  return (
    <div className="space-y-4" data-testid="admin-ads-control-section">
      {/* Header & CTA */}
      <div className="rounded-[22px] hud-glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500/15 to-violet-500/20 dark:from-[#00E5FF]/20 dark:to-[#8B5CF6]/30 border border-sky-500/40 dark:border-[#00E5FF]/45 flex items-center justify-center text-sky-600 dark:text-[#00E5FF]">
            <Megaphone className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white">التحكم بالإعلانات</h3>
            <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
              المفعّلة للعملاء: <span className="text-emerald-700 dark:text-emerald-300 font-black">{enabledCount}</span>
              {' · '}
              المؤرشفة: <span className="text-amber-700 dark:text-amber-300 font-black">{archivedCount}</span>
              {' · '}
              الإجمالي: <span className="text-slate-900 dark:text-white font-black">{ads.length}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateDialog}
          data-testid="add-new-ad-btn"
          className="min-h-[42px] px-4 py-2 rounded-xl hud-cta-primary text-xs font-black inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة إعلان جديد</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'ALL', label: `الكل (${ads.length})` },
              { id: 'ACTIVE', label: `غير المؤرشفة (${ads.length - archivedCount})` },
              { id: 'ARCHIVED', label: `المؤرشفة (${archivedCount})` },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setShowArchivedFilter(f.id)}
              className={`h-8 px-3 rounded-xl text-[11px] font-bold cursor-pointer transition-all ${
                showArchivedFilter === f.id
                  ? 'hud-tab-active'
                  : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <p className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
          * الإعلانات المحددة بعلامة صح فقط تُعرض للعملاء داخل التطبيق.
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl px-3.5 py-2.5 text-xs font-bold border flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/40 dark:border-emerald-400/45 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/40 dark:border-rose-400/45 text-rose-800 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Create / Edit Ad Panel */}
      {editorOpen && (
        <div
          data-testid="ad-editor-panel"
          className="rounded-[22px] hud-glass-panel border-sky-500/35 dark:border-[#00E5FF]/40 p-4 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-white/[0.08] pb-3">
            <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-600 dark:text-[#00E5FF]" />
              <span>{editingAd ? 'تعديل الإعلان' : 'إنشاء إعلان جديد'}</span>
            </h4>
            <button
              type="button"
              onClick={() => setEditorOpen(false)}
              className="w-8 h-8 rounded-lg hud-action-tile flex items-center justify-center text-slate-600 dark:text-[#9CA8C7] hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="إغلاق نموذج الإعلان"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                اسم الإعلان
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: باقة NITRO الشهرية السريعة"
                data-testid="ad-title-input"
                className="w-full min-h-[40px] rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                نوع الإعلان
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['TEXT', 'IMAGE', 'VIDEO'] as const).map((t) => {
                  const meta = AD_TYPE_META[t];
                  const Icon = meta.Icon;
                  const active = adType === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setAdType(t);
                        setPickedFile(null);
                      }}
                      data-testid={`ad-type-${t.toLowerCase()}`}
                      className={`min-h-[40px] px-2 rounded-xl text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer ${
                        active
                          ? 'hud-tab-active'
                          : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {adType === 'TEXT' ? (
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                محتوى الإعلان النصي
              </label>
              <textarea
                rows={4}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="اكتب نص الإعلان أو العرض الترويجي الذي سيظهر للعميل..."
                data-testid="ad-text-content-input"
                className="w-full rounded-xl hud-input-chassis p-3 text-xs text-slate-900 dark:text-white focus:outline-none resize-y"
              />
            </div>
          ) : (
            <div className="space-y-2 rounded-2xl hud-subpanel p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {adType === 'IMAGE'
                    ? 'رفع صورة الإعلان (PNG / JPG / WEBP)'
                    : 'رفع فيديو الإعلان (MP4 / WEBM)'}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={
                    adType === 'IMAGE'
                      ? 'image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.heic,.heif'
                      : 'video/*,.mp4,.webm,.mov,.m4v,.3gp'
                  }
                  className="hidden"
                  onChange={handleFileChange}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="ad-media-pick-btn"
                  className="h-9 px-3 rounded-xl hud-action-tile text-xs font-black text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {pickedFile
                      ? pickedFile.name
                      : editingAd?.mediaUrl
                      ? 'استبدال الملف الحالي'
                      : 'اختيار ملف للرفع'}
                  </span>
                </button>
              </div>
              <div className="text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                {pickedFile
                  ? `ملف محدد: ${pickedFile.name} (${formatAdBytes(pickedFile.size)})`
                  : editingAd?.mediaUrl
                  ? `الملف الحالي محفوظ على السحابة (${formatAdBytes(editingAd.fileSizeBytes)})`
                  : adType === 'VIDEO'
                  ? 'يُحفظ الفيديو تلقائياً في السحابة حتى 12 ميجابايت، أو الصق رابط HTTPS مباشر للفيديوهات الأكبر.'
                  : 'الحد الأقصى لحجم الملف: 150 ميجابايت، مع حفظ احتياطي تلقائي في قاعدة البيانات.'}
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                  {adType === 'VIDEO'
                    ? 'أو الصق رابط فيديو HTTPS مباشر (اختياري)'
                    : 'أو الصق رابط صورة HTTPS مباشر (اختياري)'}
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={directMediaUrl}
                  onChange={(e) => {
                    setDirectMediaUrl(e.target.value);
                    if (e.target.value.trim()) setPickedFile(null);
                  }}
                  placeholder={
                    adType === 'VIDEO'
                      ? 'https://example.com/promo.mp4'
                      : 'https://example.com/banner.jpg'
                  }
                  data-testid="ad-direct-media-url-input"
                  className="w-full h-9 rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
              {isSaving && pickedFile && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] font-mono text-sky-700 dark:text-[#00E5FF]">
                    <span>جاري رفع وحفظ ملف الإعلان...</span>
                    <span>{uploadPercent}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-black/40 overflow-hidden">
                    <div
                      style={{ width: `${uploadPercent}%` }}
                      className="h-full bg-gradient-to-r from-[#00E5FF] to-[#8B5CF6] transition-all"
                    />
                  </div>
                </div>
              )}
              <div className="space-y-1 pt-1">
                <label className="block text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                  وصف نصي مرافق (اختياري)
                </label>
                <input
                  type="text"
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  placeholder="عنوان قصير أسفل الصورة أو الفيديو"
                  className="w-full h-9 rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Placements & Independent Durations */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-2xl hud-subpanel p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInWheel}
                  onChange={(e) => setShowInWheel(e.target.checked)}
                  data-testid="ad-placement-wheel-checkbox"
                />
                <span>تفعيل الإعلان لربح نقاط نيترو (قسم الهدايا)</span>
              </label>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                  مدة العرض في قسم الهدايا (ثانية):
                </span>
                <input
                  type="number"
                  min={3}
                  max={300}
                  dir="ltr"
                  disabled={!showInWheel}
                  value={wheelDurationSeconds}
                  onChange={(e) =>
                    setWheelDurationSeconds(Number(e.target.value) || 10)
                  }
                  data-testid="ad-wheel-duration-input"
                  className="w-20 h-8 rounded-lg hud-input-chassis px-2 text-xs font-mono text-slate-900 dark:text-white disabled:opacity-40"
                />
              </div>
            </div>

            <div className="rounded-2xl hud-subpanel p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-black text-slate-900 dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={showInOverlay}
                  onChange={(e) => setShowInOverlay(e.target.checked)}
                  data-testid="ad-placement-overlay-checkbox"
                />
                <span>نافذة منبثقة متحركة داخل التطبيق</span>
              </label>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                  مدة العرض في المنبثقة (ثانية):
                </span>
                <input
                  type="number"
                  min={3}
                  max={300}
                  dir="ltr"
                  disabled={!showInOverlay}
                  value={overlayDurationSeconds}
                  onChange={(e) =>
                    setOverlayDurationSeconds(Number(e.target.value) || 15)
                  }
                  data-testid="ad-overlay-duration-input"
                  className="w-20 h-8 rounded-lg hud-input-chassis px-2 text-xs font-mono text-slate-900 dark:text-white disabled:opacity-40"
                />
              </div>
            </div>
          </div>

          {/* Mode, Reward Attempts, Daily Cap, Priority */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl hud-subpanel p-3 space-y-1.5">
              <span className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                طبيعة الإعلان
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRequirementMode('OPTIONAL')}
                  data-testid="ad-mode-optional"
                  className={`h-9 rounded-xl text-[11px] font-bold cursor-pointer ${
                    requirementMode === 'OPTIONAL'
                      ? 'hud-tab-active'
                      : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7]'
                  }`}
                >
                  اختياري
                </button>
                <button
                  type="button"
                  onClick={() => setRequirementMode('MANDATORY')}
                  data-testid="ad-mode-mandatory"
                  className={`h-9 rounded-xl text-[11px] font-bold cursor-pointer ${
                    requirementMode === 'MANDATORY'
                      ? 'hud-tab-active'
                      : 'hud-action-tile text-slate-600 dark:text-[#9CA8C7]'
                  }`}
                >
                  إجباري بمكافأة
                </button>
              </div>
            </div>

            <div className="rounded-2xl hud-subpanel p-3 space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                مكافأة نقاط نيترو
              </label>
              <input
                type="number"
                min={1}
                max={1}
                dir="ltr"
                readOnly
                disabled={requirementMode !== 'MANDATORY'}
                value={requirementMode === 'MANDATORY' ? 1 : 0}
                onChange={() => setRewardAttempts(1)}
                data-testid="ad-reward-attempts-input"
                className="w-full h-9 rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white disabled:opacity-40"
              />
              <span className="block text-[10px] text-slate-500 dark:text-[#9CA8C7]/80">
                الإعلان الإجباري يمنح نقطة نيترو واحدة لكل مشاهدة مكتملة.
              </span>
            </div>

            <div className="rounded-2xl hud-subpanel p-3 space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                الحد الأقصى للإعلانات لكل كرت يومياً
              </label>
              <input
                type="number"
                min={1}
                max={50}
                dir="ltr"
                disabled={requirementMode !== 'MANDATORY'}
                value={
                  requirementMode === 'MANDATORY' ? maxDailyClaimsPerUser : 0
                }
                onChange={(e) =>
                  setMaxDailyClaimsPerUser(
                    clampMaxDailyClaims(Number(e.target.value) || 1, true)
                  )
                }
                data-testid="ad-max-daily-claims-input"
                className="w-full h-9 rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white disabled:opacity-40"
              />
              <span className="block text-[10px] text-slate-500 dark:text-[#9CA8C7]/80">
                يُحتسب لكل كرت على حدة ويعاد ضبطه يومياً بتوقيت عدن (Asia/Aden).
              </span>
            </div>

            <div className="rounded-2xl hud-subpanel p-3 space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-600 dark:text-[#9CA8C7]">
                أولوية العرض (الأصغر أولاً)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                dir="ltr"
                value={priorityOrder}
                onChange={(e) => setPriorityOrder(Number(e.target.value) || 1)}
                data-testid="ad-priority-input"
                className="w-full h-9 rounded-xl hud-input-chassis px-3 text-xs font-mono text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white cursor-pointer">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              data-testid="ad-enabled-checkbox"
            />
            <span>تحديد هذا الإعلان كمؤهل للعرض فوراً داخل التطبيق</span>
          </label>

          {/* Draft Live Preview before saving */}
          {showDraftPreview && (
            <div className="rounded-2xl border border-sky-500/35 dark:border-[#00E5FF]/40 bg-white/95 dark:bg-[#0A1026]/90 p-4 space-y-2">
              <div className="text-[11px] font-black text-sky-700 dark:text-[#00E5FF]">
                معاينة مباشرة للإعلان قبل الحفظ:
              </div>
              <div className="text-sm font-black text-slate-900 dark:text-white">
                {title || 'بدون عنوان'}
              </div>
              {adType === 'TEXT' && (
                <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {textContent || 'لا يوجد نص مدخل بعد.'}
                </p>
              )}
              {adType === 'IMAGE' && effectiveDraftMediaUrl && (
                <img
                  src={effectiveDraftMediaUrl}
                  alt={title || 'معاينة الصورة'}
                  className="max-h-56 w-full object-contain rounded-xl bg-slate-900/90 dark:bg-black/40"
                />
              )}
              {adType === 'VIDEO' && effectiveDraftMediaUrl && (
                <video
                  src={effectiveDraftMediaUrl}
                  controls
                  muted
                  className="max-h-56 w-full rounded-xl bg-slate-950/90 dark:bg-black/60"
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowDraftPreview((v) => !v)}
              data-testid="ad-draft-preview-btn"
              className="min-h-[40px] px-4 rounded-xl hud-action-tile text-xs font-bold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span>{showDraftPreview ? 'إخفاء المعاينة' : 'معاينة قبل الحفظ'}</span>
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void handleSubmit()}
              data-testid="ad-save-submit-btn"
              className="min-h-[40px] px-5 rounded-xl hud-cta-primary text-xs font-black cursor-pointer disabled:opacity-50"
            >
              {isSaving
                ? 'جاري الحفظ...'
                : editingAd
                ? 'حفظ التعديلات'
                : 'نشر وحفظ الإعلان'}
            </button>
          </div>
        </div>
      )}

      {/* Existing Ad Cards List */}
      {filteredAds.length === 0 ? (
        <div className="rounded-[22px] hud-glass-panel p-8 text-center space-y-2">
          <Megaphone className="w-8 h-8 mx-auto text-slate-400 dark:text-[#9CA8C7]/60" />
          <div className="text-sm font-black text-slate-900 dark:text-white">لا توجد إعلانات هنا بعد</div>
          <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">
            اضغط على زر «إضافة إعلان جديد» لإنشاء إعلان نصي أو صورة أو فيديو وتحديد أماكن ظهوره.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredAds.map((ad) => {
            const typeMeta = AD_TYPE_META[ad.adType];
            const TypeIcon = typeMeta.Icon;
            const completedCount = completedViewsByAdId.get(ad.id) ?? 0;

            return (
              <div
                key={ad.id}
                data-testid={`ad-card-${ad.id}`}
                className={`rounded-[20px] hud-glass-panel p-3.5 space-y-3 border ${
                  ad.isArchived
                    ? 'border-amber-500/35 dark:border-amber-400/25 opacity-85'
                    : ad.isEnabled
                    ? 'border-sky-500/35 dark:border-[#00E5FF]/35'
                    : 'border-slate-200/80 dark:border-white/[0.08]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  {/* Selection Checkbox + Name */}
                  <div className="flex items-start gap-2.5 min-w-0">
                    <label
                      className="mt-0.5 flex items-center cursor-pointer shrink-0"
                      title="تفعيل أو إيقاف ظهور الإعلان للعملاء"
                    >
                      <input
                        type="checkbox"
                        checked={ad.isEnabled && !ad.isArchived}
                        disabled={ad.isArchived}
                        onChange={(e) =>
                          void onToggleAdEnabled(ad, e.target.checked)
                        }
                        data-testid={`ad-enable-checkbox-${ad.id}`}
                        className="w-4 h-4 accent-sky-600 dark:accent-[#00E5FF] cursor-pointer"
                      />
                    </label>

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-black text-slate-900 dark:text-white">
                          {ad.title}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${typeMeta.badgeClass}`}
                        >
                          <TypeIcon className="w-3 h-3" />
                          <span>{typeMeta.label}</span>
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            ad.isArchived
                              ? 'bg-amber-500/15 dark:bg-amber-500/20 text-amber-800 dark:text-amber-200'
                              : ad.isEnabled
                              ? 'bg-emerald-500/15 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                              : 'bg-slate-200 dark:bg-slate-600/30 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {ad.isArchived
                            ? 'مؤرشف'
                            : ad.isEnabled
                            ? 'مفعل للعرض'
                            : 'متوقف'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            ad.requirementMode === 'MANDATORY'
                              ? 'bg-purple-500/15 dark:bg-purple-500/25 text-purple-800 dark:text-purple-200'
                              : 'bg-slate-200 dark:bg-slate-700/40 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {ad.requirementMode === 'MANDATORY'
                            ? `إجباري (+${ad.rewardAttempts} ${ad.rewardAttempts === 1 ? 'نقطة نيترو' : 'نقاط نيترو'} · حتى ${clampMaxDailyClaims(ad.maxDailyClaimsPerUser || 1, true)}/كرت يومياً)`
                            : 'اختياري'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-600 dark:text-[#9CA8C7]">
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3 h-3 text-sky-600 dark:text-[#00E5FF]" />
                          أماكن العرض:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {[
                              ad.showInWheel
                                ? `قسم الهدايا (${ad.wheelDurationSeconds}ث)`
                                : null,
                              ad.showInOverlay
                                ? `المنبثقة (${ad.overlayDurationSeconds}ث)`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' + ') || 'غير محدد'}
                          </strong>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-emerald-600 dark:text-emerald-300" />
                          أولوية: <strong className="text-slate-900 dark:text-white">#{ad.priorityOrder}</strong>
                        </span>
                        <span>
                          المشاهدات المكتملة:{' '}
                          <strong className="text-sky-700 dark:text-[#00E5FF] font-mono">
                            {completedCount}
                          </strong>
                        </span>
                        <span>
                          حجم الملف:{' '}
                          <strong dir="ltr" className="text-slate-900 dark:text-white font-mono">
                            {formatAdBytes(ad.fileSizeBytes)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewAd(ad)}
                      className="h-8 px-2.5 rounded-lg hud-action-tile text-[10.5px] font-bold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditDialog(ad)}
                      data-testid={`ad-edit-btn-${ad.id}`}
                      className="h-8 px-2.5 rounded-lg hud-action-tile text-[10.5px] font-bold text-slate-800 dark:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onArchiveAd(ad, !ad.isArchived)}
                      data-testid={`ad-archive-btn-${ad.id}`}
                      className="h-8 px-2.5 rounded-lg hud-action-tile text-[10.5px] font-bold text-amber-700 dark:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {ad.isArchived ? (
                        <>
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          <span>استرجاع</span>
                        </>
                      ) : (
                        <>
                          <Archive className="w-3.5 h-3.5" />
                          <span>أرشفة</span>
                        </>
                      )}
                    </button>
                    {confirmDeleteId === ad.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteAd(ad);
                        }}
                        data-testid={`ad-confirm-delete-btn-${ad.id}`}
                        className="h-8 px-2.5 rounded-lg bg-rose-600 text-white text-[10.5px] font-black cursor-pointer"
                      >
                        تأكيد الحذف
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ad.id)}
                        data-testid={`ad-delete-btn-${ad.id}`}
                        className="h-8 px-2.5 rounded-lg bg-rose-500/12 dark:bg-rose-500/15 border border-rose-500/35 dark:border-rose-400/35 text-[10.5px] font-bold text-rose-700 dark:text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Quick Preview Modal for Existing Ad */}
      {previewAd && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center nitro-safe-modal"
          onClick={() => setPreviewAd(null)}
        >
          <div
            className="max-w-md w-full rounded-[24px] hud-glass-panel border-sky-500/45 dark:border-[#00E5FF]/50 p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="font-black text-sm text-slate-900 dark:text-white">{previewAd.title}</div>
              <button
                type="button"
                onClick={() => setPreviewAd(null)}
                className="w-8 h-8 rounded-lg hud-action-tile flex items-center justify-center text-slate-700 dark:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewAd.adType === 'TEXT' && (
              <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                {previewAd.textContent}
              </p>
            )}
            {previewAd.adType === 'IMAGE' && (resolvedPreviewUrl || previewAd.mediaUrl) && (
              <img
                src={resolvedPreviewUrl || previewAd.mediaUrl}
                alt={previewAd.title}
                className="max-h-64 w-full object-contain rounded-xl bg-slate-900/90 dark:bg-black/40"
              />
            )}
            {previewAd.adType === 'VIDEO' && previewAd.mediaUrl && (
              resolvedPreviewUrl ? (
                <video
                  src={resolvedPreviewUrl}
                  controls
                  muted
                  className="max-h-64 w-full rounded-xl bg-slate-950/90 dark:bg-black/60"
                />
              ) : (
                <div className="h-44 rounded-xl bg-slate-950/80 flex items-center justify-center text-xs text-[#9CA8C7]">
                  جاري تجهيز معاينة الفيديو...
                </div>
              )
            )}
            {previewAd.adType !== 'TEXT' && previewAd.textContent && (
              <p className="text-xs text-slate-600 dark:text-[#9CA8C7]">{previewAd.textContent}</p>
            )}
          </div>
        </div>
      )}

      {/* Cloud Slider Images & App Downloads Section */}
      {onSavePortalMedia && (
        <section
          data-testid="admin-portal-media-section"
          className="rounded-[22px] hud-glass-panel p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white">
                صور السلايدر وروابط التطبيقات السحابية
              </h4>
              <p className="text-[11px] text-slate-600 dark:text-[#9CA8C7]">
                تُخفى الأزرار والسلايدر تلقائياً عند المشتركين إذا لم يُرفع ملف أو رابط سحابي.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white cursor-pointer">
              <input
                type="checkbox"
                checked={mediaSliderVisible}
                onChange={(e) => {
                  const nextVis = e.target.checked;
                  setMediaSliderVisible(nextVis);
                  void persistPortalMedia(mediaSlides, mediaApps, nextVis);
                }}
              />
              <span>إظهار السلايدر عند توفر صور</span>
            </label>
          </div>

          {mediaNotice && (
            <div
              role="status"
              className={`rounded-xl px-3 py-2 text-xs font-bold border ${
                mediaNotice.type === 'ok'
                  ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300'
              }`}
            >
              {mediaNotice.text}
            </div>
          )}

          {mediaBusy && mediaUploadPct > 0 && (
            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
              <div
                style={{ width: `${mediaUploadPct}%` }}
                className="h-full bg-gradient-to-r from-[#00E5FF] to-[#8B5CF6] transition-all"
              />
            </div>
          )}

          {/* Slider Images Manager */}
          <div className="rounded-2xl hud-subpanel p-3.5 space-y-3">
            <div className="text-xs font-black text-slate-900 dark:text-white">
              صور السلايدر ({mediaSlides.length})
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newSlideTitle}
                onChange={(e) => setNewSlideTitle(e.target.value)}
                placeholder="عنوان اختياري للصورة"
                className="h-9 rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
              />
              <div className="flex items-center gap-2">
                <input
                  type="url"
                  dir="ltr"
                  value={newSlideUrl}
                  onChange={(e) => setNewSlideUrl(e.target.value)}
                  placeholder="https://... رابط صورة سحابية"
                  className="flex-1 min-w-0 h-9 rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
                <button
                  type="button"
                  disabled={mediaBusy}
                  onClick={() => void handleAddSlideByUrl()}
                  className="h-9 px-3 rounded-xl hud-action-tile text-xs font-bold text-sky-700 dark:text-[#00E5FF] cursor-pointer shrink-0"
                >
                  إضافة
                </button>
              </div>
            </div>

            {onUploadPortalMediaFile && (
              <label className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl hud-action-tile text-xs font-black text-violet-700 dark:text-[#E9D5FF] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>رفع صورة جديدة للسلايدر</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => void handleSliderImageFilePicked(e)}
                />
              </label>
            )}

            {mediaSlides.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {mediaSlides.map((slide) => (
                  <div
                    key={slide.id}
                    className="rounded-xl bg-white/75 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] p-2 flex items-center gap-2.5"
                  >
                    <img
                      src={slide.imageUrl}
                      alt={slide.title || 'صورة السلايدر'}
                      className="w-14 h-10 object-cover rounded-lg shrink-0"
                    />
                    <div className="flex-1 min-w-0 text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
                      {slide.title || 'صورة دعائية'}
                    </div>
                    <button
                      type="button"
                      disabled={mediaBusy}
                      onClick={() => {
                        const nextSlides = mediaSlides.filter((s) => s.id !== slide.id);
                        setMediaSlides(nextSlides);
                        void persistPortalMedia(nextSlides, mediaApps, mediaSliderVisible);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer shrink-0"
                    >
                      حذف
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cloud Apps Download Links */}
          <div className="rounded-2xl hud-subpanel p-3.5 space-y-2.5">
            <div className="text-xs font-black text-slate-900 dark:text-white">
              روابط تحميل التطبيقات (HTTPS من التخزين السحابي)
            </div>
            {mediaApps.map((app) => {
              const hasValidUrl = isCloudDownloadUrl(app.apkFile);
              return (
                <div
                  key={app.id}
                  className="rounded-xl bg-white/75 dark:bg-white/[0.04] border border-slate-200 dark:border-white/[0.08] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900 dark:text-white">
                      {app.name}
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        hasValidUrl
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-500 dark:text-[#9CA8C7]'
                      }`}
                    >
                      {hasValidUrl ? 'مفعّل للمشتركين' : 'مخفي (لا يوجد رابط)'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="url"
                      dir="ltr"
                      value={app.apkFile}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMediaApps((prev) =>
                          prev.map((item) =>
                            item.id === app.id ? { ...item, apkFile: val } : item
                          )
                        );
                      }}
                      placeholder="https://... رابط ملف APK السحابي"
                      className="flex-1 min-w-[180px] h-9 rounded-xl hud-input-chassis px-3 text-xs text-slate-900 dark:text-white focus:outline-none"
                    />
                    {onUploadPortalMediaFile && (
                      <label className="h-9 px-3 rounded-xl hud-action-tile text-[11px] font-bold text-sky-700 dark:text-[#00E5FF] inline-flex items-center gap-1 cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>رفع APK</span>
                        <input
                          type="file"
                          accept=".apk,application/vnd.android.package-archive"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleAppApkPicked(app.id, f);
                          }}
                        />
                      </label>
                    )}
                    {app.apkFile && (
                      <button
                        type="button"
                        disabled={mediaBusy}
                        onClick={() => {
                          const nextApps = mediaApps.map((item) =>
                            item.id === app.id ? { ...item, apkFile: '' } : item
                          );
                          setMediaApps(nextApps);
                          void persistPortalMedia(
                            mediaSlides,
                            nextApps,
                            mediaSliderVisible
                          );
                        }}
                        className="h-9 px-2.5 rounded-xl bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer shrink-0"
                      >
                        مسح
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={mediaBusy}
                onClick={() =>
                  void persistPortalMedia(
                    mediaSlides,
                    mediaApps,
                    mediaSliderVisible
                  )
                }
                className="min-h-[40px] px-4 rounded-xl hud-cta-primary text-xs font-black cursor-pointer disabled:opacity-50"
              >
                {mediaBusy ? 'جاري الحفظ...' : 'حفظ روابط التطبيقات والوسائط'}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
