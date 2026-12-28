import type { EmotionLabel, EmotionScores } from '../types/telemetry';

interface EmotionRadarProps {
  dominant: EmotionLabel;
  scores: EmotionScores;
}

const AXES: EmotionLabel[] = ['Happy', 'Sad', 'Angry', 'Neutral', 'Calm'];

export function EmotionRadar({ dominant, scores }: EmotionRadarProps) {
  const size = 232;
  const cx = size / 2;
  const cy = size / 2 + 4;
  const maxR = 76;

  const peakVal = Math.max(40, ...AXES.map((a) => scores[a] ?? 0));
  const scaleMax = Math.ceil(peakVal / 20) * 20;

  const pointFor = (index: number, value: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / AXES.length;
    const r = (Math.max(0, value) / scaleMax) * maxR;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const rings = [0.25, 0.5, 0.75, 1];
  const polygonPoints = AXES.map((axis, idx) => {
    const pt = pointFor(idx, scores[axis] ?? 0);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[232px_1fr] gap-4 items-center pt-2">
      <div className="flex justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="overflow-visible"
          role="img"
          aria-label={`Emotion radar chart showing dominant emotion ${dominant}`}
        >
          {rings.map((ratio) => {
            const pts = AXES.map((_, i) => {
              const p = pointFor(i, scaleMax * ratio);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            }).join(' ');
            return (
              <polygon
                key={ratio}
                points={pts}
                fill="none"
                stroke="rgba(251, 191, 36, 0.2)"
                strokeWidth="1"
              />
            );
          })}

          {AXES.map((axis, idx) => {
            const outer = pointFor(idx, scaleMax);
            const labelPos = pointFor(idx, scaleMax * 1.24);
            const isDom = axis === dominant;
            return (
              <g key={axis}>
                <line
                  x1={cx}
                  y1={cy}
                  x2={outer.x}
                  y2={outer.y}
                  stroke="rgba(251, 191, 36, 0.2)"
                  strokeWidth="1"
                />
                <text
                  x={labelPos.x}
                  y={labelPos.y + 4}
                  textAnchor="middle"
                  className="font-mono text-[10px]"
                  fill={isDom ? '#FBBF24' : '#94A3B8'}
                  fontWeight={isDom ? 700 : 400}
                >
                  {axis.toUpperCase()}
                </text>
              </g>
            );
          })}

          <polygon
            points={polygonPoints}
            fill="rgba(251, 191, 36, 0.22)"
            stroke="#FBBF24"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {AXES.map((axis, idx) => {
            const pt = pointFor(idx, scores[axis] ?? 0);
            return (
              <circle
                key={axis}
                cx={pt.x}
                cy={pt.y}
                r={axis === dominant ? 4 : 2.5}
                fill={axis === dominant ? '#FDE68A' : '#FBBF24'}
              />
            );
          })}
        </svg>
      </div>

      <div className="space-y-2.5 font-mono text-xs">
        {AXES.map((axis) => {
          const val = scores[axis] ?? 0;
          const isDom = axis === dominant;
          return (
            <div key={axis} className="space-y-1">
              <div className="flex items-center justify-between">
                <span className={isDom ? 'text-[#FBBF24] font-semibold' : 'text-[#94A3B8]'}>
                  {axis}
                </span>
                <span className={`tabular-nums ${isDom ? 'text-[#FBBF24] font-semibold' : 'text-[#F1F5F9]'}`}>
                  {val.toFixed(1)}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-sm bg-[#232D42] overflow-hidden">
                <div
                  className="h-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, val)}%`,
                    backgroundColor: isDom ? '#FBBF24' : 'rgba(251, 191, 36, 0.45)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
