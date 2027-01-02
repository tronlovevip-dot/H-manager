import {
  Crown,
  Cpu,
  Flame,
  Rocket,
  Shield,
  User,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  extractNameInitials,
  getGradientSpec,
  MAX_AVATAR_DATA_LENGTH,
  parseAvatarData,
  type AvatarIconId,
} from '../../utils/profileAvatarLogic';

interface AccountAvatarBadgeProps {
  avatarData?: string | null;
  fullName?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

function renderStudioIcon(iconId: AvatarIconId, className: string) {
  switch (iconId) {
    case 'shield':
      return <Shield className={className} strokeWidth={2.2} />;
    case 'zap':
      return <Zap className={className} strokeWidth={2.2} />;
    case 'wifi':
      return <Wifi className={className} strokeWidth={2.2} />;
    case 'cpu':
      return <Cpu className={className} strokeWidth={2.2} />;
    case 'rocket':
      return <Rocket className={className} strokeWidth={2.2} />;
    case 'crown':
      return <Crown className={className} strokeWidth={2.2} />;
    case 'flame':
      return <Flame className={className} strokeWidth={2.2} />;
    case 'initials':
    default:
      return null;
  }
}

export function AccountAvatarBadge({
  avatarData,
  fullName = '',
  size = 'md',
  className = '',
}: AccountAvatarBadgeProps) {
  const parsed = parseAvatarData(avatarData);
  const dims =
    size === 'lg'
      ? 'w-16 h-16 rounded-[20px]'
      : size === 'sm'
      ? 'w-10 h-10 rounded-xl'
      : 'w-13 h-13 rounded-2xl';
  const iconDims =
    size === 'lg' ? 'w-7 h-7' : size === 'sm' ? 'w-4 h-4' : 'w-6 h-6';
  const textSize =
    size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-xs' : 'text-base';

  if (parsed.kind === 'image') {
    return (
      <div
        className={`${dims} relative shrink-0 overflow-hidden border border-purple-500/45 dark:border-[#C084FC]/55 shadow-[0_6px_18px_-6px_rgba(109,40,217,0.28)] dark:shadow-[0_0_20px_-6px_rgba(192,132,252,0.45)] bg-slate-100 dark:bg-[#0A1020] ${className}`}
      >
        <img
          src={parsed.dataUrl}
          alt={fullName ? `صورة حساب ${fullName}` : 'صورة الحساب'}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  if (parsed.kind === 'studio') {
    const grad = getGradientSpec(parsed.preset.gradientId);
    const initials = parsed.preset.initials || extractNameInitials(fullName);
    const iconNode = renderStudioIcon(parsed.preset.iconId, `${iconDims} text-white drop-shadow`);

    const ringClass =
      parsed.preset.frameStyle === 'double-halo'
        ? 'ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#070A12] ring-purple-500/70 dark:ring-[#C084FC]/70'
        : parsed.preset.frameStyle === 'neon-ring'
        ? 'ring-2 ring-indigo-500/20 dark:ring-white/25'
        : 'border border-indigo-500/20 dark:border-white/20';

    return (
      <div
        className={`${dims} ${ringClass} relative shrink-0 flex items-center justify-center overflow-hidden ${className}`}
        style={{
          backgroundImage: `linear-gradient(135deg, ${grad.fromHex} 0%, ${grad.toHex} 100%)`,
          boxShadow:
            parsed.preset.frameStyle !== 'subtle-border'
              ? `0 10px 24px -8px ${grad.ringHex}88`
              : undefined,
        }}
      >
        {iconNode ?? (
          <span
            className={`${textSize} font-black tracking-wider text-white select-none drop-shadow`}
          >
            {initials}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className={`${dims} relative shrink-0 bg-purple-500/12 dark:bg-[#C084FC]/14 border border-purple-500/35 dark:border-[#C084FC]/40 flex items-center justify-center text-purple-700 dark:text-[#D8B4FE] ${className}`}
    >
      {fullName.trim() ? (
        <span className={`${textSize} font-black tracking-wide`}>
          {extractNameInitials(fullName)}
        </span>
      ) : (
        <User className={iconDims} />
      )}
    </div>
  );
}

/**
 * Crops center square and compresses user-selected avatar image cleanly into JPEG data URL
 * guaranteed within Firestore's compact size guard (< 12,000 chars).
 */
export async function compressAvatarFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG / PNG / WebP).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة ملف الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('الصورة غير مدعومة أو تالفة.'));
    el.src = rawDataUrl;
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم ضغط الصور حالياً.');
  }

  const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const sx = Math.max(0, ((img.naturalWidth || img.width) - side) / 2);
  const sy = Math.max(0, ((img.naturalHeight || img.height) - side) / 2);

  for (const targetSize of [160, 128, 96]) {
    canvas.width = targetSize;
    canvas.height = targetSize;
    ctx.clearRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    for (const quality of [0.76, 0.62, 0.48, 0.36]) {
      const candidate = canvas.toDataURL('image/jpeg', quality);
      if (candidate.length <= MAX_AVATAR_DATA_LENGTH - 200) {
        return candidate;
      }
    }
  }

  throw new Error('تعذر ضغط الصورة للحد المسموح، جرّب صورة أبسط.');
}
