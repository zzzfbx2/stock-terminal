/**
 * Gann Square of 9 — Math + Signal Engine
 *
 * Formulas:
 *   Degree levels:      (√price ± (degrees/360) × step)²
 *   Multiplier levels:  (√price ± multiplier)²
 *   Retracements:       high − (high − low) × percentage
 */

// ─── Types ──────────────────────────────────────────────────────

export interface GannLevel {
  price: number;
  label: string;       // "720° R", "+1.00", "50% ret"
  type: 'degree' | 'multiplier' | 'retracement';
  side: 'resistance' | 'support';
  color: string;
}

export interface GannSignal {
  zone: 'near_support' | 'near_resistance' | 'between_levels' | 'at_confluence';
  strength: number;       // 0–100, how close to a key level
  label: string;          // Human-readable signal text
  action: string;         // "Watch for bounce" / "Watch for rejection" etc
  nearestSupport: GannLevel | null;
  nearestResistance: GannLevel | null;
  confluenceLevels: GannLevel[];  // Multiple levels clustered near price
}

export interface PriceLine {
  price: number;
  color: string;
  lineWidth: number;
  lineStyle: number;
  title: string;
}

// ─── Constants ──────────────────────────────────────────────────

const DEGREE_VALUES = [360, 720, 1080]; // Key cardinal degrees only
const MULTIPLIER_VALUES = [0.5, 1.0, 1.5];
const PERCENTAGE_VALUES = [25, 37.5, 50, 62.5, 75];

const COLORS = {
  degreeR: '#d946ef',
  degreeS: '#00e5ff',
  multUp: '#00e5a0',
  multDown: '#ff3b5c',
  retrace: '#ffb347',
};

// ─── Core Calculations ──────────────────────────────────────────

export function calcAllLevels(
  price: number,
  step: number,
  high: number,
  low: number,
): GannLevel[] {
  if (price <= 0) return [];
  const levels: GannLevel[] = [];
  const sqrtP = Math.sqrt(price);

  // Degree levels
  for (const deg of DEGREE_VALUES) {
    const offset = (deg / 360) * step;
    levels.push({
      price: Math.pow(sqrtP + offset, 2),
      label: `${deg}°`,
      type: 'degree',
      side: 'resistance',
      color: COLORS.degreeR,
    });
    const supPrice = Math.pow(Math.max(0, sqrtP - offset), 2);
    if (supPrice > 0) {
      levels.push({
        price: supPrice,
        label: `${deg}°`,
        type: 'degree',
        side: 'support',
        color: COLORS.degreeS,
      });
    }
  }

  // Multiplier levels
  for (const mult of MULTIPLIER_VALUES) {
    levels.push({
      price: Math.pow(sqrtP + mult, 2),
      label: `+${mult.toFixed(1)}x`,
      type: 'multiplier',
      side: 'resistance',
      color: COLORS.multUp,
    });
    const lPrice = Math.pow(Math.max(0, sqrtP - mult), 2);
    if (lPrice > 0) {
      levels.push({
        price: lPrice,
        label: `-${mult.toFixed(1)}x`,
        type: 'multiplier',
        side: 'support',
        color: COLORS.multDown,
      });
    }
  }

  // Percentage retracements
  if (high > low && high > 0 && low >= 0) {
    const range = high - low;
    for (const pct of PERCENTAGE_VALUES) {
      const lvl = high - range * (pct / 100);
      levels.push({
        price: lvl,
        label: `${pct}%`,
        type: 'retracement',
        side: lvl > price ? 'resistance' : 'support',
        color: COLORS.retrace,
      });
    }
  }

  return levels.sort((a, b) => a.price - b.price);
}

// ─── Signal Engine ──────────────────────────────────────────────

export function generateSignal(
  currentPrice: number,
  levels: GannLevel[],
): GannSignal {
  if (!levels.length || currentPrice <= 0) {
    return {
      zone: 'between_levels',
      strength: 0,
      label: 'Insufficient data',
      action: 'Wait for data',
      nearestSupport: null,
      nearestResistance: null,
      confluenceLevels: [],
    };
  }

  // Find nearest support (below price) and resistance (above price)
  const supports = levels.filter((l) => l.price < currentPrice).sort((a, b) => b.price - a.price);
  const resistances = levels.filter((l) => l.price >= currentPrice).sort((a, b) => a.price - b.price);
  const nearestSup = supports[0] || null;
  const nearestRes = resistances[0] || null;

  // Find confluence: levels within 1.5% of each other near price
  const proximityThreshold = currentPrice * 0.015;
  const nearbyLevels = levels.filter(
    (l) => Math.abs(l.price - currentPrice) < currentPrice * 0.05,
  );
  const confluenceLevels: GannLevel[] = [];
  for (const level of nearbyLevels) {
    const clustered = nearbyLevels.filter(
      (other) => other !== level && Math.abs(other.price - level.price) < proximityThreshold,
    );
    if (clustered.length >= 1) {
      if (!confluenceLevels.find((c) => Math.abs(c.price - level.price) < proximityThreshold)) {
        confluenceLevels.push(level);
      }
    }
  }

  // Calculate proximity strength
  const supDist = nearestSup ? ((currentPrice - nearestSup.price) / currentPrice) * 100 : 100;
  const resDist = nearestRes ? ((nearestRes.price - currentPrice) / currentPrice) * 100 : 100;
  const closestDist = Math.min(supDist, resDist);
  const strength = Math.max(0, Math.min(100, Math.round((1 - closestDist / 5) * 100)));

  // Determine zone and action
  let zone: GannSignal['zone'];
  let label: string;
  let action: string;

  if (confluenceLevels.length >= 2 && closestDist < 2) {
    zone = 'at_confluence';
    const avgConf = confluenceLevels.reduce((s, l) => s + l.price, 0) / confluenceLevels.length;
    const confLabels = confluenceLevels.map((l) => l.label).join(' + ');
    if (avgConf > currentPrice) {
      label = `Confluence resistance at $${avgConf.toFixed(2)} (${confLabels})`;
      action = 'Strong resistance zone — watch for rejection or breakout';
    } else {
      label = `Confluence support at $${avgConf.toFixed(2)} (${confLabels})`;
      action = 'Strong support zone — watch for bounce or breakdown';
    }
  } else if (supDist < 1.5 && nearestSup) {
    zone = 'near_support';
    label = `Near ${nearestSup.label} support at $${nearestSup.price.toFixed(2)}`;
    action = supDist < 0.5
      ? 'Testing support — high-probability bounce zone'
      : 'Approaching support — watch price action for entry';
  } else if (resDist < 1.5 && nearestRes) {
    zone = 'near_resistance';
    label = `Near ${nearestRes.label} resistance at $${nearestRes.price.toFixed(2)}`;
    action = resDist < 0.5
      ? 'Testing resistance — watch for breakout or rejection'
      : 'Approaching resistance — tighten stops / reduce size';
  } else {
    zone = 'between_levels';
    const supLabel = nearestSup ? `${nearestSup.label} $${nearestSup.price.toFixed(2)}` : '—';
    const resLabel = nearestRes ? `${nearestRes.label} $${nearestRes.price.toFixed(2)}` : '—';
    label = `Between ${supLabel} and ${resLabel}`;
    action = 'No immediate level — let price come to you';
  }

  return { zone, strength, label, action, nearestSupport: nearestSup, nearestResistance: nearestRes, confluenceLevels };
}

// ─── Chart Price Lines (only nearest levels) ────────────────────

export function levelsToChartLines(
  levels: GannLevel[],
): PriceLine[] {
  // All levels as clean magenta lines — no labels, no clutter
  return levels.map((l) => ({
    price: l.price,
    color: '#d946ef',
    lineWidth: 1,
    lineStyle: 0, // Solid
    title: '',
  }));
}
