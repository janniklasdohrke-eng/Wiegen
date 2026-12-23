import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, reduceGame } from './game.mjs';
import { advance, createSession, undo } from './persistence.mjs';
import { formatAverageDeviation, scoreGame } from './scoring.mjs';

const startGame = (...weights) => reduceGame(createGame(), {
  type: 'start',
  players: weights.map((startWeight, index) => ({
    name: ['Alex', 'Kim', 'Sam'][index], startWeight,
  })),
});

const measure = (state, value) => reduceGame(state, { type: 'measurement', value });

function measureRound(state, goal, ...measurements) {
  const weighing = reduceGame(state, { type: 'target', value: goal });
  return measurements.reduce(measure, weighing);
}

test('Abstände unter und über dem Ziel werden als Beträge gewertet', () => {
  const first = measureRound(startGame(50, 60), 30, 26, 40);
  const next = reduceGame(first, { type: 'continue' });
  const second = measureRound(next, 5, 11, 12);
  const final = reduceGame(second, { type: 'finish' });
  const { roundCount, standings: [alex] } = scoreGame(final);

  assert.equal(roundCount, 2);
  assert.deepEqual(alex.deviations, [4, 6]);
  assert.equal(alex.totalDeviation, 10n);
  assert.equal(formatAverageDeviation(alex.totalDeviation, roundCount), '5 g');
});

test('Abschlussrunde zählt für geteilte Ränge und exakte Treffer', () => {
  const first = measureRound(startGame(50, 60, 70), 30, 30, 32, 35);
  const next = reduceGame(first, { type: 'continue' });
  const final = measureRound(next, 10, 2, 4, 4);
  const { roundCount, standings } = scoreGame(final);

  assert.equal(final.phase, 'end');
  assert.equal(roundCount, 2);
  assert.deepEqual(standings.map(({ name, rank, hits, totalDeviation }) =>
    [name, rank, hits, totalDeviation]), [['Alex', 1, 1, 8n], ['Kim', 1, 0, 8n], ['Sam', 3, 0, 11n]]);
  assert.equal(formatAverageDeviation(standings[0].totalDeviation, roundCount), '4 g');
});

test('Rückgängig entfernt die alte Abschlussrunde und der korrigierte Messwert berechnet den Rang neu', () => {
  const session = createSession();
  for (const action of [
    { type: 'start', players: [{ name: 'Alex', startWeight: 50 }, { name: 'Kim', startWeight: 60 }] },
    { type: 'target', value: 30 },
    { type: 'measurement', value: 30 },
    { type: 'measurement', value: 32 },
    { type: 'continue' },
    { type: 'target', value: 10 },
    { type: 'measurement', value: 2 },
    { type: 'measurement', value: 4 },
  ]) advance(session, action);

  assert.equal(session.game.phase, 'end');
  assert.deepEqual(scoreGame(session.game).standings.map(({ rank }) => rank), [1, 1]);
  undo(session);
  assert.equal(session.game.phase, 'weigh');
  assert.equal(scoreGame(session.game).roundCount, 1);
  advance(session, { type: 'measurement', value: 5 });

  const { roundCount, standings: [kim, alex] } = scoreGame(session.game);
  assert.equal(session.game.phase, 'end');
  assert.equal(roundCount, 2);
  assert.equal(kim.name, 'Kim');
  assert.equal(kim.rank, 1);
  assert.deepEqual(kim.deviations, [2, 5]);
  assert.equal(formatAverageDeviation(kim.totalDeviation, roundCount), '3,5 g');
  assert.equal(alex.rank, 2);
  assert.equal(formatAverageDeviation(alex.totalDeviation, roundCount), '4 g');
});

test('Gerundete Anzeigewerte ändern die Reihenfolge nicht', () => {
  const rounds = Array.from({ length: 201 }, () => ({ deviations: [0, 0] }));
  rounds[0].deviations = [1, 0];
  const { roundCount, standings } = scoreGame({ players: [{ name: 'Alex' }, { name: 'Kim' }], rounds });

  assert.deepEqual(standings.map(({ name, rank }) => [name, rank]), [['Kim', 1], ['Alex', 2]]);
  assert.deepEqual(standings.map(({ totalDeviation }) => formatAverageDeviation(totalDeviation, roundCount)),
    ['0 g', '0 g']);
});

test('Große Abstände bleiben im Rangvergleich und in der Ausgabe exakt', () => {
  const large = Number.MAX_SAFE_INTEGER;
  const players = [{ name: 'Alex' }, { name: 'Kim' }];
  const rounds = [{ deviations: [large, large - 1] }, { deviations: [large - 2, large - 2] }];
  const { roundCount, standings: [kim, alex] } = scoreGame({ players, rounds });

  assert.equal(kim.rank, 1);
  assert.equal(alex.rank, 2);
  assert.equal(alex.totalDeviation - kim.totalDeviation, 1n);
  assert.equal(formatAverageDeviation(kim.totalDeviation, roundCount), '9.007.199.254.740.989,5 g');
});

test('Eine Partie ohne gewertete Runde hat keine Platzierung', () => {
  assert.deepEqual(scoreGame(startGame(10, 20)), { roundCount: 0, standings: [] });
});
