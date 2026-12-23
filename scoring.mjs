const wholeGrams = new Intl.NumberFormat('de-DE');

export function scoreGame({ players, rounds }) {
  const roundCount = rounds.length;
  if (!roundCount) return { roundCount, standings: [] };

  const scores = players.map(({ name }, index) => {
    const deviations = rounds.map((round) => round.deviations[index]);
    return {
      name,
      deviations,
      hits: deviations.filter((value) => value === 0).length,
      totalDeviation: deviations.reduce((sum, value) => sum + BigInt(value), 0n),
    };
  });

  // Every completed round counts for every player, so exact totals order the averages.
  scores.sort((first, second) => {
    if (first.totalDeviation === second.totalDeviation) return 0;
    return first.totalDeviation < second.totalDeviation ? -1 : 1;
  });

  let rank = 0;
  const standings = scores.map((score, index) => {
    if (scores[index - 1]?.totalDeviation !== score.totalDeviation) rank = index + 1;
    return { ...score, rank };
  });
  return { roundCount, standings };
}

export function formatAverageDeviation(totalDeviation, roundCount) {
  const divisor = BigInt(roundCount);
  const hundredths = (totalDeviation * 100n + divisor / 2n) / divisor;
  const whole = wholeGrams.format(hundredths / 100n);
  const fraction = String(hundredths % 100n).padStart(2, '0').replace(/0+$/, '');
  return fraction ? `${whole},${fraction} g` : `${whole} g`;
}
