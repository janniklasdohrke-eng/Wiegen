import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGame, GameError, parseGrams, reduceGame, targetLimit } from './game.mjs';

const start = (...weights) => reduceGame(createGame(), {
  type: 'start',
  players: weights.map((startWeight, index) => ({ name: `Person ${index + 1}`, startWeight })),
});

const call = (state, value) => reduceGame(state, { type: 'target', value });
const weigh = (state, value, options) => reduceGame(state, { type: 'measurement', value }, options);

test('Startgewichte bestimmen die strikte Grenze und die erste Person sagt an', () => {
  const state = start(340, 410);
  assert.equal(state.phase, 'target');
  assert.equal(state.caller, 0);
  assert.equal(state.players[1].startWeight, 410);
  assert.equal(targetLimit(state), 330);
  assert.throws(() => call(state, 330), { message: 'Das Ziel muss unter 330 g liegen.' });
  assert.equal(call(state, 325).phase, 'weigh');
  assert.equal(state.target, null);
});

test('Vier Messwerte werden einmal gewertet, mit Los und exakten Treffern', () => {
  let state = call(start(340, 410, 380, 450), 325);
  for (const weight of [315, 335, 325]) {
    state = weigh(state, weight);
    assert.equal(state.phase, 'weigh');
    assert.equal(state.rounds.length, 0);
  }
  const result = weigh(state, 325, { random: () => 0.75 });
  assert.equal(result.phase, 'result');
  assert.equal(result.rounds.length, 1);
  assert.deepEqual(result.rounds[0], {
    target: 325,
    measurements: [315, 335, 325, 325],
    deviations: [10, 10, 0, 0],
    closest: [2, 3],
    farthest: [0, 1],
    shot: 1,
    hits: [2, 3],
    outcome: 'continue',
  });
  assert.equal(weigh(state, 325, { random: () => 0.25 }).rounds[0].shot, 0);
  assert.equal(state.measurements.length, 3);
  const next = reduceGame(result, { type: 'continue' });
  assert.equal(next.caller, 1);
  assert.equal(targetLimit(next), 305);
});

test('Fehlerhafte und unvollständige Einrichtung startet keine Partie', () => {
  assert.throws(() => start(340), { message: 'Füge mindestens zwei Personen hinzu.' });
  assert.throws(() => reduceGame(createGame(), {
    type: 'start',
    players: [{ name: ' ', startWeight: 340 }, { name: 'Kim', startWeight: 410 }],
  }), (error) => error instanceof GameError && error.field === 'name-0');
});

test('Nachkommastellen bleiben bei allen drei Eingaben unbestätigt', () => {
  assert.throws(() => start('340,5', 410), (error) => error.field === 'start-0');
  const state = start('340', 410);
  assert.throws(() => call(state, '325,5'), (error) => error.field === 'weight');
  const weighing = call(state, '325');
  assert.throws(() => weigh(weighing, '320.5'), (error) => error.field === 'weight');
  assert.deepEqual(weigh(weighing, '320').measurements, [320]);
  assert.equal(parseGrams('0'), 0);
  for (const invalid of ['', '-1', '1e2', 'Infinity', '325.0', '9007199254740992']) {
    assert.throws(() => parseGrams(invalid), GameError);
  }
});

test('Automatisches Ende mit vollständigen Startgewichten oder nach vollständiger Wertung', () => {
  const setupEnd = start(10, 20);
  assert.equal(setupEnd.phase, 'end');
  assert.equal(setupEnd.endReason, 'automatic');
  assert.deepEqual(setupEnd.rounds, []);

  const partial = weigh(call(start(340, 410), 0), 10);
  assert.equal(partial.phase, 'weigh');
  assert.deepEqual(partial.rounds, []);
  const result = weigh(partial, 20);
  assert.equal(result.phase, 'end');
  assert.equal(result.endReason, 'automatic');
  assert.deepEqual(result.rounds[0].closest, [0]);
  assert.deepEqual(result.rounds[0].deviations, [10, 20]);
  assert.equal(result.rounds[0].outcome, 'automatic');

  const zero = weigh(weigh(call(start(20, 40), 0), 0), 20);
  assert.deepEqual(zero.rounds[0].hits, [0]);
  assert.equal(zero.phase, 'end');
});

test('Spielende ist wählbar, wenn alle Messwerte strikt über Ziel und 10 g liegen', () => {
  const result = weigh(weigh(call(start(340, 410), 0), 11), 20);
  assert.deepEqual(result.rounds[0].closest, [0]);
  assert.equal(result.rounds[0].outcome, 'choice');
  const next = reduceGame(result, { type: 'continue' });
  assert.equal(next.phase, 'target');
  assert.equal(targetLimit(next), 1);
  assert.equal(call(next, 0).target, 0);
  const finished = reduceGame(result, { type: 'finish' });
  assert.equal(finished.phase, 'end');
  assert.equal(finished.endReason, 'chosen');
  assert.equal(finished.rounds.length, 1);
});

test('Ein Messwert auf oder unter dem Ziel verhindert die Endauswahl', () => {
  for (const first of [20, 19]) {
    const result = weigh(weigh(call(start(340, 410), 20), first), 30);
    assert.equal(result.rounds[0].outcome, 'continue');
    assert.throws(() => reduceGame(result, { type: 'finish' }), GameError);
    assert.equal(reduceGame(result, { type: 'continue' }).phase, 'target');
  }
});
