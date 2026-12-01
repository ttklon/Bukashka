import type { CaseSimulation } from './catalog.ts';

/**
 * Сравнение двух прогонов одного и того же симулятора. RTP у обоих обычно
 * одинаковый (цель 94 %), поэтому решение принимается по ощущению кейса:
 * медиане, доле пустых прокруток, p90 и ширине интервала топ-дропа.
 */
export interface CaseCompareSide {
  name: string;
  rtp: number;
  /** Цель RTP площадки; нужна, чтобы не выбирать «победителя» среди двух плохих наборов. */
  targetRtp?: number;
  warnings?: string[];
  simulation: CaseSimulation;
}

export interface CaseCompareDeltas {
  rtpPp: number;
  median: number;
  p90: number;
  lossPp: number;
  topMarginPp: number;
}

export interface CaseComparison {
  lean: 'left' | 'right' | 'tie';
  title: string;
  verdict: string;
  reasons: string[];
  deltas: CaseCompareDeltas;
}

const round = (value: number, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function compareCaseSimulations(left: CaseCompareSide, right: CaseCompareSide): CaseComparison {
  const a = left.simulation;
  const b = right.simulation;
  const deltas: CaseCompareDeltas = {
    rtpPp: round(left.rtp - right.rtp, 2),
    median: round(a.medianMultiple - b.medianMultiple, 2),
    p90: round(a.p90Multiple - b.p90Multiple, 2),
    lossPp: round(a.lossRate - b.lossRate, 1),
    topMarginPp: round(a.topChanceMargin - b.topChanceMargin, 1),
  };
  const reasons: string[] = [];
  if (Math.abs(deltas.rtpPp) >= 0.2) {
    const better = deltas.rtpPp > 0 ? left : right;
    reasons.push(`RTP ${better.name} выше на ${Math.abs(deltas.rtpPp)} п.п. — это прямой возврат игроку`);
  } else {
    reasons.push(`RTP в пределах шума: ${left.rtp}% против ${right.rtp}%`);
  }
  if (Math.abs(deltas.median) >= 0.05) {
    const better = deltas.median > 0 ? left : right;
    reasons.push(`медиана ${better.name} ×${better.simulation.medianMultiple} против ×${(deltas.median > 0 ? b : a).medianMultiple}`);
  }
  if (Math.abs(deltas.lossPp) >= 2) {
    const better = deltas.lossPp < 0 ? left : right;
    reasons.push(`пустых прокруток меньше у ${better.name}: ${better.simulation.lossRate}% против ${(deltas.lossPp < 0 ? b : a).lossRate}%`);
  }
  if (Math.abs(deltas.topMarginPp) >= 1) {
    const better = deltas.topMarginPp < 0 ? left : right;
    reasons.push(`топ-шанс точнее у ${better.name}: ±${better.simulation.topChanceMargin} п.п. против ±${(deltas.topMarginPp < 0 ? b : a).topChanceMargin} п.п.`);
  }

  // Если оба набора не добирают цель, «ровнее» — не победа: это выбор из двух
  // невыгодных. Сначала цена/состав, иначе владелец раскатит убыточный кейс.
  const target = Number(left.targetRtp ?? right.targetRtp ?? 94);
  const belowTarget = (side: CaseCompareSide) => side.rtp < target - 2;
  if (belowTarget(left) && belowTarget(right)) {
    return {
      lean: 'tie',
      title: 'Оба набора ниже цели RTP',
      verdict: `RTP ${left.rtp}% и ${right.rtp}% при цели ${target}%. Сначала поднимите цену или добавьте дорогие предметы: сравнивать «ровность» убыточных наборов рано.`,
      reasons,
      deltas,
    };
  }

  let lean: CaseComparison['lean'] = 'tie';
  if (Math.abs(deltas.median) >= 0.05) lean = deltas.median > 0 ? 'left' : 'right';
  else if (Math.abs(deltas.lossPp) >= 3) lean = deltas.lossPp < 0 ? 'left' : 'right';
  else if (Math.abs(deltas.p90) >= 0.1) lean = deltas.p90 > 0 ? 'left' : 'right';
  else if (Math.abs(deltas.rtpPp) >= 0.2) lean = deltas.rtpPp > 0 ? 'left' : 'right';

  if (lean === 'tie') {
    return {
      lean,
      title: 'Наборы неразличимы на этом прогоне',
      verdict: `Медиана, доля пустых прокруток и p90 отличаются меньше чем на шум. Для решения нужно больше прокруток или другой состав.`,
      reasons,
      deltas,
    };
  }
  const winner = lean === 'left' ? left : right;
  const loser = lean === 'left' ? right : left;
  const verdict =
    lean === 'left' || lean === 'right'
      ? `${winner.name} ровнее для игрока: медиана ×${winner.simulation.medianMultiple} против ×${loser.simulation.medianMultiple}, ` +
        `пустых прокруток ${winner.simulation.lossRate}% против ${loser.simulation.lossRate}%.`
      : '';
  return {
    lean,
    title: `${winner.name} ровнее`,
    verdict,
    reasons,
    deltas,
  };
}
