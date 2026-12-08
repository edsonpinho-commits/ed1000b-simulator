import React from 'react';

interface AnalogMeterProps {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  ticks: number[];
  dangerFrom?: number;
}

export const AnalogMeter: React.FC<AnalogMeterProps> = ({
  x,
  y,
  width,
  height,
  title,
  unit,
  min,
  max,
  value,
  ticks,
  dangerFrom,
}) => {
  const clamped = Math.max(min, Math.min(max, value));
  const ratio = (clamped - min) / (max - min);
  // Needle sweeps from -48 deg (left) to +48 deg (right)
  const angleDeg = -48 + ratio * 96;
  const pivotX = width / 2;
  const pivotY = height - 8;
  const radius = height - 18;

  const polarToXY = (deg: number, r: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: pivotX + Math.cos(rad) * r,
      y: pivotY + Math.sin(rad) * r,
    };
  };

  const arcStart = polarToXY(-48, radius - 8);
  const arcEnd = polarToXY(48, radius - 8);
  const clipId = `meter-clip-${title.toLowerCase().replace(/[^a-z0-9]/g, '')}`;

  return (
    <g transform={`translate(${x}, ${y})`}>
      <defs>
        <clipPath id={clipId}>
          <rect x={6} y={6} width={width - 12} height={height - 12} rx={3} />
        </clipPath>
      </defs>
      {/* Outer plastic bezel */}
      <rect
        x={0}
        y={0}
        width={width}
        height={height}
        rx={5}
        fill="#d9dde0"
        stroke="#4b5258"
        strokeWidth={2}
      />
      {/* Recessed glass face */}
      <rect
        x={6}
        y={6}
        width={width - 12}
        height={height - 12}
        rx={3}
        fill="url(#meter-face)"
        stroke="#8d949a"
        strokeWidth={1}
      />

      {/* Scale arc */}
      <path
        d={`M ${arcStart.x} ${arcStart.y} A ${radius - 8} ${radius - 8} 0 0 1 ${arcEnd.x} ${arcEnd.y}`}
        fill="none"
        stroke="#222"
        strokeWidth={1.2}
      />

      {/* Danger red arc if configured */}
      {dangerFrom !== undefined && (() => {
        const dRatio = (dangerFrom - min) / (max - min);
        const dStart = polarToXY(-48 + dRatio * 96, radius - 8);
        return (
          <path
            d={`M ${dStart.x} ${dStart.y} A ${radius - 8} ${radius - 8} 0 0 1 ${arcEnd.x} ${arcEnd.y}`}
            fill="none"
            stroke="#dc2626"
            strokeWidth={2.4}
          />
        );
      })()}

      {/* Ticks and numbers */}
      {ticks.map((t, i) => {
        const tRatio = (t - min) / (max - min);
        const deg = -48 + tRatio * 96;
        const p1 = polarToXY(deg, radius - 14);
        const p2 = polarToXY(deg, radius - 6);
        const pLbl = polarToXY(deg, radius - 22);
        return (
          <g key={i}>
            <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#1f2937" strokeWidth={1.3} />
            <text
              x={pLbl.x}
              y={pLbl.y + 3}
              textAnchor="middle"
              fontSize={8}
              fontFamily="JetBrains Mono, monospace"
              fontWeight={600}
              fill="#1f2937"
            >
              {t}
            </text>
          </g>
        );
      })}

      {/* Title & Unit */}
      <text
        x={width / 2}
        y={height - 42}
        textAnchor="middle"
        fontSize={8.5}
        fontFamily="Inter, sans-serif"
        fontWeight={700}
        fill="#1e293b"
      >
        {title}
      </text>
      <text
        x={width / 2}
        y={height - 31}
        textAnchor="middle"
        fontSize={7.8}
        fontFamily="JetBrains Mono, monospace"
        fontWeight={700}
        fill="#475569"
      >
        {unit}
      </text>

      {/* Animated needle clipped neatly inside glass face */}
      <g clipPath={`url(#${clipId})`}>
        <g
          style={{
            transformOrigin: `${pivotX}px ${pivotY}px`,
            transform: `rotate(${angleDeg}deg)`,
            transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          <line
            x1={pivotX}
            y1={pivotY}
            x2={pivotX}
            y2={14}
            stroke="#b91c1c"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>

        {/* Bottom pivot cover */}
        <path
          d={`M ${pivotX - 18} ${height - 6} A 18 18 0 0 1 ${pivotX + 18} ${height - 6} Z`}
          fill="#27272a"
        />
        <circle cx={pivotX} cy={height - 8} r={4} fill="#52525b" />
      </g>

      {/* Subtle glass reflection */}
      <polygon
        points={`8,8 ${width - 14},8 ${width - 36},${height - 10} 8,${height - 10}`}
        fill="rgba(255,255,255,0.16)"
        pointerEvents="none"
      />
    </g>
  );
};
