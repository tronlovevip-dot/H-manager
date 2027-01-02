import React, { useId } from 'react';

interface NitroCeramicLogoProps {
  className?: string;
  size?: number | string;
  showWordmark?: boolean;
  theme?: 'light' | 'dark';
}

const CIRCUITS = [
  // المسار 1: الخط العمودي السفلي الأيسر
  'M 58 114 L 58 166',
  // المسار 2: الساق اليسرى الداخلية + القطر السفلي + الإطار الأيمن + الساق اليمنى الداخلية
  'M 94 114 L 94 166 L 76 166 L 76 72 L 170 166 L 188 166 L 188 22 L 152 22 L 152 70',
  // المسار 3: أعلى اليسار + القطر الأوسط
  'M 58 78 L 58 28 L 170 140',
  // المسار 4: القطر العلوي الأيسر العائم
  'M 72 16 L 100 44',
  // المسار 5: القطر الأوسط الأيمن + الخط العمودي داخل الساق اليمنى
  'M 122 66 L 170 114 L 170 40',
];

const DOTS: Array<[number, number]> = [
  [58, 166],
  [58, 114],
  [58, 78],
  [94, 114],
  [72, 16],
  [100, 44],
  [122, 66],
  [152, 70],
  [170, 40],
  [170, 140],
];

const WORDMARK_PATHS = [
  // N
  'M 37 216 L 37 194 L 53 216 L 53 194',
  // I
  'M 79 194 L 79 216',
  // T
  'M 105 194 L 121 194 M 113 194 L 113 216',
  // R
  'M 147 216 L 147 194 L 156 194 C 163 194 163 205 156 205 L 147 205 M 155 205 L 162 216',
  // O
  'M 198 194 A 10 11 0 1 0 198 216 A 10 11 0 1 0 198 194 Z',
];

export const NitroCeramicLogo: React.FC<NitroCeramicLogoProps> = ({
  className = '',
  size = 120,
  showWordmark = true,
  theme = 'light',
}) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `nitro-grad-${uid}`;
  const shadowFilterId = `nitro-ceramic-shadow-${uid}`;
  const letterFilterId = `nitro-letter-shadow-${uid}`;

  const isLight = theme === 'light';
  const ceramicBody = isLight ? '#EEF1F6' : '#1E1D26';
  const ceramicHighlight = isLight ? '#FFFFFF' : '#3C3950';
  const ceramicShade = isLight ? '#8EA1BD' : '#050508';
  const grooveShade = isLight ? '#64748B' : '#000000';
  const grooveShadeOpacity = isLight ? 0.36 : 0.65;
  const wordmarkFill = isLight ? '#ECEFF5' : '#262433';
  const viewBox = showWordmark ? '0 0 246 232' : '24 0 198 182';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={viewBox}
      width={size}
      role="img"
      aria-label="NITRO Logo"
      className={`overflow-visible h-auto block ${className}`.trim()}
    >
      <defs>
        {/* تدرّج الشعار الأصلي: سماوي -> أزرق -> بنفسجي -> وردي */}
        <linearGradient
          id={gradId}
          x1="48"
          y1="16"
          x2="192"
          y2="166"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#00E5FF" />
          <stop offset="32%" stopColor="#3B82F6" />
          <stop offset="68%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>

        {/* فلتر البروز السيراميكي المزدوج (إضاءة أعلى اليسار + ظل أسفل اليمين) */}
        <filter
          id={shadowFilterId}
          x="-22%"
          y="-22%"
          width="144%"
          height="144%"
        >
          <feDropShadow
            dx="-2.2"
            dy="-2.4"
            stdDeviation="2.2"
            floodColor={ceramicHighlight}
            floodOpacity={isLight ? 0.95 : 0.35}
            result="light"
          />
          <feDropShadow
            dx="2.8"
            dy="3.4"
            stdDeviation="3"
            floodColor={ceramicShade}
            floodOpacity={isLight ? 0.48 : 0.85}
            result="shade"
          />
        </filter>

        <filter
          id={letterFilterId}
          x="-18%"
          y="-35%"
          width="136%"
          height="170%"
        >
          <feDropShadow
            dx="-1.4"
            dy="-1.4"
            stdDeviation="1.4"
            floodColor={ceramicHighlight}
            floodOpacity={isLight ? 0.95 : 0.3}
          />
          <feDropShadow
            dx="1.8"
            dy="2.2"
            stdDeviation="2"
            floodColor={ceramicShade}
            floodOpacity={isLight ? 0.5 : 0.85}
          />
        </filter>
      </defs>

      {/* 1. الهيكل السيراميكي البارز لحرف N */}
      <g
        filter={`url(#${shadowFilterId})`}
        fill="none"
        stroke={ceramicBody}
        strokeWidth={11.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {CIRCUITS.map((d, i) => (
          <path key={`body-${i}`} d={d} />
        ))}
        {DOTS.map(([cx, cy], i) => (
          <circle
            key={`body-dot-${i}`}
            cx={cx}
            cy={cy}
            r={8}
            fill={ceramicBody}
            stroke="none"
          />
        ))}
      </g>

      {/* 2. ظل الحفر الغائر داخل القناة (أعلى اليسار) */}
      <g
        transform="translate(-0.6, -0.7)"
        fill="none"
        stroke={grooveShade}
        strokeOpacity={grooveShadeOpacity}
        strokeWidth={5.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {CIRCUITS.map((d, i) => (
          <path key={`inshadow-${i}`} d={d} />
        ))}
        {DOTS.map(([cx, cy], i) => (
          <circle
            key={`inshadow-dot-${i}`}
            cx={cx}
            cy={cy}
            r={4.9}
            fill={grooveShade}
            fillOpacity={grooveShadeOpacity}
            stroke="none"
          />
        ))}
      </g>

      {/* 3. المسارات اللونية الغائرة (تدرّج الشعار الأصلي) */}
      <g
        fill="none"
        stroke={`url(#${gradId})`}
        strokeWidth={4.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {CIRCUITS.map((d, i) => (
          <path key={`grad-${i}`} d={d} />
        ))}
        {DOTS.map(([cx, cy], i) => (
          <circle
            key={`grad-dot-${i}`}
            cx={cx}
            cy={cy}
            r={4.5}
            fill={`url(#${gradId})`}
            stroke="none"
          />
        ))}
      </g>

      {/* 4. لمعة الحافة السفلية اليمنى للسيراميك (Specular Rim) */}
      <g
        transform="translate(0.7, 0.8)"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity={isLight ? 0.5 : 0.16}
        strokeWidth={1.1}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {CIRCUITS.map((d, i) => (
          <path key={`rim-${i}`} d={d} />
        ))}
      </g>

      {/* 5. حروف NITRO السيراميكية البارزة */}
      {showWordmark && (
        <g
          filter={`url(#${letterFilterId})`}
          fill="none"
          stroke={wordmarkFill}
          strokeWidth={4.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {WORDMARK_PATHS.map((d, i) => (
            <path key={`word-${i}`} d={d} />
          ))}
        </g>
      )}
    </svg>
  );
};
