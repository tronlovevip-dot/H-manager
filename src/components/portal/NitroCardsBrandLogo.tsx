import { memo } from 'react';
import nitroCardsLogoImg from '../../assets/nitro-cards-logo.webp';

export const NITRO_CARDS_LOGO_SRC = nitroCardsLogoImg;

export type NitroCardsBrandLogoSize = 'hero' | 'card' | 'modal';

const SIZE_CLASSES: Record<NitroCardsBrandLogoSize, string> = {
  hero: 'w-[164px] h-[50px] sm:w-[208px] sm:h-[63px]',
  card: 'w-[58px] h-[18px] sm:w-[70px] sm:h-[21px]',
  modal: 'w-[92px] h-[28px] sm:w-[106px] sm:h-[32px]',
};

export interface NitroCardsBrandLogoProps {
  size?: NitroCardsBrandLogoSize;
  className?: string;
  testId?: string;
}

export const NitroCardsBrandLogo = memo(function NitroCardsBrandLogo({
  size = 'hero',
  className = '',
  testId,
}: NitroCardsBrandLogoProps) {
  return (
    <span
      dir="ltr"
      data-testid={testId}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src={NITRO_CARDS_LOGO_SRC}
        alt="NITRO"
        draggable={false}
        decoding="async"
        className="w-full h-full object-contain pointer-events-none select-none"
      />
    </span>
  );
});
