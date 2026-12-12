export type AvatarGradientId =
  | 'cyan-violet'
  | 'emerald-cyan'
  | 'violet-rose'
  | 'gold-amber'
  | 'ocean-indigo';

export type AvatarIconId =
  | 'initials'
  | 'shield'
  | 'zap'
  | 'cpu'
  | 'rocket'
  | 'crown'
  | 'wifi'
  | 'flame';

export type AvatarFrameStyle = 'neon-ring' | 'subtle-border' | 'double-halo';

export interface AvatarStudioPreset {
  gradientId: AvatarGradientId;
  iconId: AvatarIconId;
  frameStyle: AvatarFrameStyle;
  initials: string;
}

export interface AvatarGradientSpec {
  id: AvatarGradientId;
  labelAr: string;
  fromHex: string;
  toHex: string;
  ringHex: string;
}

export const AVATAR_GRADIENTS: AvatarGradientSpec[] = [
  {
    id: 'cyan-violet',
    labelAr: 'نيترو سماوي',
    fromHex: '#00E5FF',
    toHex: '#8B5CF6',
    ringHex: '#00E5FF',
  },
  {
    id: 'emerald-cyan',
    labelAr: 'زمردي رقمي',
    fromHex: '#10B981',
    toHex: '#00E5FF',
    ringHex: '#34D399',
  },
  {
    id: 'violet-rose',
    labelAr: 'بنفسجي ملكي',
    fromHex: '#8B5CF6',
    toHex: '#EC4899',
    ringHex: '#C084FC',
  },
  {
    id: 'gold-amber',
    labelAr: 'ذهبي فائق',
    fromHex: '#F59E0B',
    toHex: '#F43F5E',
    ringHex: '#FBBF24',
  },
  {
    id: 'ocean-indigo',
    labelAr: 'أزرق عميق',
    fromHex: '#3B82F6',
    toHex: '#6366F1',
    ringHex: '#60A5FA',
  },
];

export const AVATAR_ICON_OPTIONS: Array<{ id: AvatarIconId; labelAr: string }> = [
  { id: 'initials', labelAr: 'أحرف الاسم' },
  { id: 'shield', labelAr: 'درع الحماية' },
  { id: 'zap', labelAr: 'شرارة نيترو' },
  { id: 'wifi', labelAr: 'إشارة 5G' },
  { id: 'cpu', labelAr: 'معالج ذكي' },
  { id: 'rocket', labelAr: 'انطلاقة' },
  { id: 'crown', labelAr: 'تاج VIP' },
  { id: 'flame', labelAr: 'تيربو' },
];

export const MAX_AVATAR_DATA_LENGTH = 12000;
const STUDIO_PREFIX = 'nitro-avatar:';
const IMAGE_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function extractNameInitials(fullName: string): string {
  const clean = fullName.trim().replace(/\s+/g, ' ');
  if (!clean) return 'NT';
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function serializeAvatarStudioPreset(preset: AvatarStudioPreset): string {
  const cleanInitials = (preset.initials || 'NT').trim().slice(0, 4);
  const compact = {
    g: preset.gradientId,
    i: preset.iconId,
    f: preset.frameStyle,
    t: cleanInitials,
  };
  return `${STUDIO_PREFIX}${JSON.stringify(compact)}`;
}

export type ParsedAvatarData =
  | { kind: 'empty' }
  | { kind: 'image'; dataUrl: string }
  | { kind: 'studio'; preset: AvatarStudioPreset };

export function parseAvatarData(raw?: string | null): ParsedAvatarData {
  const value = (raw ?? '').trim();
  if (!value) return { kind: 'empty' };

  if (IMAGE_DATA_URL_REGEX.test(value) && value.length <= MAX_AVATAR_DATA_LENGTH) {
    return { kind: 'image', dataUrl: value };
  }

  if (value.startsWith(STUDIO_PREFIX)) {
    try {
      const parsed = JSON.parse(value.slice(STUDIO_PREFIX.length)) as {
        g?: AvatarGradientId;
        i?: AvatarIconId;
        f?: AvatarFrameStyle;
        t?: string;
      };
      const gradientOk = AVATAR_GRADIENTS.some((g) => g.id === parsed.g)
        ? (parsed.g as AvatarGradientId)
        : 'cyan-violet';
      const iconOk = AVATAR_ICON_OPTIONS.some((ic) => ic.id === parsed.i)
        ? (parsed.i as AvatarIconId)
        : 'initials';
      const frameOk: AvatarFrameStyle =
        parsed.f === 'subtle-border' || parsed.f === 'double-halo'
          ? parsed.f
          : 'neon-ring';
      return {
        kind: 'studio',
        preset: {
          gradientId: gradientOk,
          iconId: iconOk,
          frameStyle: frameOk,
          initials: (parsed.t ?? 'NT').slice(0, 4),
        },
      };
    } catch {
      return { kind: 'empty' };
    }
  }

  return { kind: 'empty' };
}

export function validateAvatarDataString(raw?: string | null): {
  valid: boolean;
  normalized: string;
  error: string | null;
} {
  const normalized = (raw ?? '').trim();
  if (!normalized) {
    return { valid: true, normalized: '', error: null };
  }
  if (normalized.length > MAX_AVATAR_DATA_LENGTH) {
    return {
      valid: false,
      normalized,
      error: 'حجم الصورة المضغوطة كبير جداً، يرجى اختيار صورة أصغر أو استخدام الاستوديو.',
    };
  }
  if (
    normalized.startsWith(STUDIO_PREFIX) &&
    parseAvatarData(normalized).kind === 'studio'
  ) {
    return { valid: true, normalized, error: null };
  }
  if (IMAGE_DATA_URL_REGEX.test(normalized)) {
    return { valid: true, normalized, error: null };
  }
  return {
    valid: false,
    normalized,
    error: 'صيغة صورة الحساب غير صالحة.',
  };
}

export function getGradientSpec(id: AvatarGradientId): AvatarGradientSpec {
  return AVATAR_GRADIENTS.find((g) => g.id === id) ?? AVATAR_GRADIENTS[0];
}
