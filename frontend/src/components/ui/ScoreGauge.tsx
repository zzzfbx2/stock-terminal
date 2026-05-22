'use client';

export default function ScoreGauge({ score, size = 120 }: { score: number; size?: number }) {
  const clampedScore = Math.max(-100, Math.min(100, score));
  const normalized = (clampedScore + 100) / 200; // 0 to 1
  const angle = -135 + normalized * 270; // -135 to 135 degrees
  const radius = size / 2 - 12;
  const cx = size / 2;
  const cy = size / 2;

  // Color based on score
  const getColor = () => {
    if (clampedScore >= 60) return '#00e5a0';
    if (clampedScore >= 20) return '#00e5a0';
    if (clampedScore > -20) return '#ffb347';
    if (clampedScore > -60) return '#ff3b5c';
    return '#ff3b5c';
  };

  const color = getColor();

  // Arc path for background
  const describeArc = (startAngle: number, endAngle: number) => {
    const startRad = (startAngle * Math.PI) / 180;
    const endRad = (endAngle * Math.PI) / 180;
    const x1 = cx + radius * Math.cos(startRad);
    const y1 = cy + radius * Math.sin(startRad);
    const x2 = cx + radius * Math.cos(endRad);
    const y2 = cy + radius * Math.sin(endRad);
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`;
  };

  // Needle endpoint
  const needleAngle = (angle * Math.PI) / 180;
  const needleLen = radius - 8;
  const nx = cx + needleLen * Math.cos(needleAngle);
  const ny = cy + needleLen * Math.sin(needleAngle);

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.7} viewBox={`0 0 ${size} ${size * 0.7}`}>
        {/* Background arc */}
        <path
          d={describeArc(-135 + (size > 100 ? 0 : 0), 135)}
          fill="none"
          stroke="#1e1e2e"
          strokeWidth="6"
          strokeLinecap="round"
        />
        {/* Active arc */}
        <path
          d={describeArc(-135, Math.min(angle, 135))}
          fill="none"
          stroke={color}
          strokeWidth="6"
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 4px ${color})` }}
        />
        {/* Needle */}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 3px ${color})` }}
        />
        <circle cx={cx} cy={cy} r="3" fill={color} />
      </svg>
      <span
        className="text-2xl font-bold font-mono mt-1"
        style={{ color, textShadow: `0 0 8px ${color}` }}
      >
        {clampedScore > 0 ? '+' : ''}{clampedScore.toFixed(0)}
      </span>
    </div>
  );
}
