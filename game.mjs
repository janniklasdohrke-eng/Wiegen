export class GameError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'GameError';
    this.field = field;
  }
}

export function createGame() {
  return {
    phase: 'setup',
    players: [],
    caller: 0,
    target: null,
    measurements: [],
    rounds: [],
    endReason: null,
  };
}

export function parseGrams(value, field = 'weight') {
  const text = String(value).trim();
  const grams = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(grams)) {
    throw new GameError('Bitte gib ganze Gramm ab 0 ein.', field);
  }
  return grams;
}

export function targetLimit(state) {
  const weights = state.rounds.at(-1)?.measurements
    ?? state.players.map(({ startWeight }) => startWeight);
  return Math.min(...weights) - 10;
}

function completeRound(target, measurements, random, previousDraw) {
  const deviations = measurements.map((value) => Math.abs(value - target));
  const minimum = Math.min(...deviations);
  const maximum = Math.max(...deviations);
  const closest = [];
  const farthest = [];
  const hits = [];
  deviations.forEach((value, index) => {
    if (value === minimum) closest.push(index);
    if (value === maximum) farthest.push(index);
    if (value === 0) hits.push(index);
  });

  const reuseDraw = previousDraw?.farthest.length === farthest.length
    && farthest.every((index, i) => index === previousDraw.farthest[i])
    && farthest.includes(previousDraw.shot);
  const shot = reuseDraw ? previousDraw.shot
    : farthest.length === 1 ? farthest[0]
      : farthest[Math.floor(random() * farthest.length)];

  let outcome = 'continue';
  if (measurements.some((value) => value <= 10)) outcome = 'automatic';
  else if (measurements.every((value) => value > target)) outcome = 'choice';

  return { target, measurements, deviations, closest, farthest, shot, hits, outcome };
}

// Each accepted action returns a new, serializable state. Existing states stay
// intact so callers can retain them as history snapshots.
export function reduceGame(state, action, { random = Math.random, previousDraw } = {}) {
  switch (action.type) {
    case 'start': {
      if (state.phase !== 'setup') break;
      if (action.players.length < 2) throw new GameError('Füge mindestens zwei Personen hinzu.');
      const players = action.players.map(({ name, startWeight }, index) => {
        const cleanedName = name.trim();
        if (!cleanedName) throw new GameError('Bitte gib einen Namen ein.', `name-${index}`);
        return { name: cleanedName, startWeight: parseGrams(startWeight, `start-${index}`) };
      });
      if (players.some(({ startWeight }) => startWeight <= 10)) {
        return { ...state, players, phase: 'end', endReason: 'automatic' };
      }
      return { ...state, players, phase: 'target' };
    }
    case 'target': {
      if (state.phase !== 'target') break;
      const target = parseGrams(action.value);
      const limit = targetLimit(state);
      if (target >= limit) {
        throw new GameError(`Das Ziel muss unter ${new Intl.NumberFormat('de-DE').format(limit)} g liegen.`, 'weight');
      }
      return { ...state, phase: 'weigh', target, measurements: [] };
    }
    case 'measurement': {
      if (state.phase !== 'weigh') break;
      const measurements = [...state.measurements, parseGrams(action.value)];
      if (measurements.length < state.players.length) return { ...state, measurements };
      const round = completeRound(state.target, measurements, random, previousDraw);
      const ended = round.outcome === 'automatic';
      return {
        ...state,
        phase: ended ? 'end' : 'result',
        measurements,
        rounds: [...state.rounds, round],
        endReason: ended ? 'automatic' : null,
      };
    }
    case 'continue': {
      if (state.phase !== 'result') break;
      return {
        ...state,
        phase: 'target',
        caller: state.rounds.at(-1).shot,
        target: null,
        measurements: [],
      };
    }
    case 'finish': {
      if (state.phase === 'result' && state.rounds.at(-1).outcome === 'choice') {
        return { ...state, phase: 'end', endReason: 'chosen' };
      }
      break;
    }
  }
  throw new GameError('Dieser Schritt ist gerade nicht möglich.');
}
