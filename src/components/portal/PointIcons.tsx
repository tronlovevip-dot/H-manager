import { useState } from 'react';
import { Crown, Sparkles, Trophy } from 'lucide-react';

export type PointIconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export const NITRO_POINT_ICON_SRC = '/assets/aistudio/___________71761a3e.png';
export const PREDICTION_POINT_ICON_SRC = '/assets/aistudio/_____________3fca53dc.png';
export const LEADERBOARD_POINT_ICON_SRC = '/assets/aistudio/1798089850644_3886b4a0.png';

const SIZE_CLASSES: Record<PointIconSize, string> = {
  xs: 'w-4 h-4',
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-8 h-8',
  xl: 'w-11 h-11',
};

const FALLBACK_ICON_CLASSES: Record<PointIconSize, string> = {
  xs: 'w-2.5 h-2.5',
  sm: 'w-3 h-3',
  md: 'w-3.5 h-3.5',
  lg: 'w-4 h-4',
  xl: 'w-5 h-5',
};

interface PointIconProps {
  size?: PointIconSize;
  className?: string;
  alt?: string;
}

export function NitroPointIcon({
  size = 'sm',
  className = '',
  alt = 'نقاط نيترو',
}: PointIconProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-hidden={alt === ''}
        className={`inline-flex items-center justify-center rounded-full bg-purple-500/20 border border-purple-400/50 text-purple-400 shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      >
        <Sparkles className={FALLBACK_ICON_CLASSES[size]} />
      </span>
    );
  }

  return (
    <img
      src={NITRO_POINT_ICON_SRC}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      data-testid="nitro-point-icon"
      className={`rounded-full object-cover shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}

export function PredictionPointIcon({
  size = 'sm',
  className = '',
  alt = 'نقاط التوقعات',
}: PointIconProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-hidden={alt === ''}
        className={`inline-flex items-center justify-center rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-400 shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      >
        <Trophy className={FALLBACK_ICON_CLASSES[size]} />
      </span>
    );
  }

  return (
    <img
      src={PREDICTION_POINT_ICON_SRC}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      data-testid="prediction-point-icon"
      className={`rounded-full object-cover shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}

export function LeaderboardPointIcon({
  size = 'sm',
  className = '',
  alt = 'نقاط الصدارة',
}: PointIconProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-hidden={alt === ''}
        className={`inline-flex items-center justify-center rounded-md bg-[#D4B274]/18 border border-[#D4B274]/50 text-[#E8C98F] shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      >
        <Crown className={FALLBACK_ICON_CLASSES[size]} />
      </span>
    );
  }

  return (
    <img
      src={LEADERBOARD_POINT_ICON_SRC}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      data-testid="leaderboard-point-icon"
      className={`object-contain shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
