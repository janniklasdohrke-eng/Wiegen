import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, clearProgress, createSession, loadProgress, saveProgress, undo } from './persistence.mjs';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

function playToMeasurement(target, playerCount = 3) {
  const session = createSession();
  advance(session, {
    type: 'start',
    players: Array.from({ length: playerCount }, (_, index) => ({
      name: `Person ${index + 1}`,
      startWeight: 340 + 10 * index,
    })),
  });
  advance(session, { type: 'target', value: target });
  return session;
}

function weigh(session, value, random) {
  advance(session, { type: 'measurement', value }, random);
}

function reload(session, storage = memoryStorage()) {
  saveProgress(storage, session);
  return loadProgress(storage);
}

test('Automatisches Ende, erneute Wertung und manuelles Ende sind schrittweise korrigierbar', () => {
  let session = playToMeasurement(0, 2);
  weigh(session, 20);
  weigh(session, 10);
  session = reload(session);
  assert.equal(session.game.phase, 'end');
  assert.equal(session.game.endReason, 'automatic');
  assert.equal(session.game.rounds.length, 1);
  assert.deepEqual(undo(session), { type: 'measurement', value: 10 });
  assert.equal(session.game.phase, 'weigh');
  assert.deepEqual(session.game.measurements, [20]);
  assert.deepEqual(session.game.rounds, []);

  weigh(session, 11);
  assert.equal(session.game.phase, 'result');
  assert.equal(session.game.rounds.length, 1);
  assert.equal(session.game.rounds[0].outcome, 'choice');
  advance(session, { type: 'finish' });
  session = reload(session);
  assert.equal(session.game.endReason, 'chosen');
  assert.equal(undo(session).type, 'finish');
  assert.equal(session.game.phase, 'result');

  advance(session, { type: 'continue' });
  advance(session, { type: 'target', value: 0 });
  session = reload(session);
  assert.equal(session.game.phase, 'weigh');
  assert.equal(undo(session).type, 'target');
  assert.equal(session.game.phase, 'target');
  assert.equal(undo(session).type, 'continue');
  assert.equal(session.game.phase, 'result');
  assert.equal(undo(session).type, 'measurement');
  assert.equal(undo(session).type, 'measurement');
  assert.equal(undo(session).type, 'target');
  assert.equal(undo(session).type, 'start');
  assert.equal(session.game.phase, 'setup');
  assert.equal(undo(session), undefined);
  assert.equal(session.pendingDraws.size, 0);
});

test('Messcursor und gültiges Los bleiben erhalten, geänderte Kandidaten werden neu gewertet', () => {
  let session = playToMeasurement(325);
  weigh(session, 315);
  session = reload(session);
  assert.equal(session.game.phase, 'weigh');
  assert.equal(session.game.target, 325);
  assert.deepEqual(session.game.measurements, [315]);
  weigh(session, 335);
  weigh(session, 325, () => 0.9);
  session = reload(session);
  assert.equal(session.game.phase, 'result');
  assert.deepEqual(session.game.rounds[0].farthest, [0, 1]);
  assert.equal(session.game.rounds[0].shot, 1);

  undo(session);
  session = reload(session);
  weigh(session, 326, () => assert.fail('Ein unveränderter Loskreis erfordert kein neues Los.'));
  assert.equal(session.game.rounds.length, 1);
  assert.equal(session.game.rounds[0].shot, 1);

  undo(session);
  weigh(session, 345, () => assert.fail('Bei einer Person ist kein Los nötig.'));
  assert.deepEqual(session.game.rounds[0].farthest, [2]);
  assert.equal(session.game.rounds[0].shot, 2);
  advance(session, { type: 'continue' });
  assert.equal(session.game.caller, 2);

  undo(session);
  undo(session);
  weigh(session, 315, () => 0.9);
  assert.deepEqual(session.game.rounds[0].farthest, [0, 1, 2]);
  assert.equal(session.game.rounds[0].shot, 2);
});

test('Neues Spiel entfernt laufende und abgeschlossene Partien samt Historie', () => {
  for (const complete of [false, true]) {
    const storage = memoryStorage();
    const session = playToMeasurement(0, 2);
    weigh(session, 20);
    if (complete) weigh(session, 10);
    reload(session, storage);
    clearProgress(storage);
    const reset = loadProgress(storage);
    assert.deepEqual(reset, createSession());
    assert.equal(undo(reset), undefined);
  }
});

test('Ungültige Spielstände bleiben bei Ladefehlern erhalten, auch bei ungültigen Losdaten', () => {
  for (const raw of [
    '{',
    '{"version":2,"steps":[],"pendingDraws":[]}',
    '{"version":1,"steps":[{"action":{"type":"finish"}}],"pendingDraws":[]}',
    '{"version":1,"steps":[],"pendingDraws":[[0,{"farthest":[9],"shot":9}]]}',
  ]) {
    const storage = memoryStorage();
    storage.setItem('wiegen.game', raw);
    assert.throws(() => loadProgress(storage));
    assert.equal(storage.getItem('wiegen.game'), raw);
  }
});

test('Ein Speicherfehler lässt die aktive Runde und Rückgängig im Speicher des Tabs nutzbar', () => {
  const storage = { setItem: () => { throw new Error('Storage unavailable'); } };
  const session = playToMeasurement(0, 2);
  weigh(session, 20);
  assert.throws(() => saveProgress(storage, session), /Storage unavailable/);
  weigh(session, 11);
  assert.equal(session.game.rounds.length, 1);
  assert.throws(() => saveProgress(storage, session), /Storage unavailable/);
  undo(session);
  assert.equal(session.game.phase, 'weigh');
  assert.deepEqual(session.game.measurements, [20]);
});
