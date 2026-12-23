import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advance, createSession, loadProgress, saveProgress } from './persistence.mjs';

const key = 'wiegen.game';
let tabNumber = 0;

async function openTab(storage) {
  const screen = {
    innerHTML: '',
    handlers: new Map(),
    addEventListener(type, handler) { this.handlers.set(type, handler); },
  };
  const browser = new EventTarget();
  browser.localStorage = storage;
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const input = { focus() {}, select() {} };
  const document = { querySelector: () => screen, getElementById: () => input };

  function inTab(callback) {
    globalThis.document = document;
    globalThis.window = browser;
    try {
      return callback();
    } finally {
      globalThis.document = previousDocument;
      globalThis.window = previousWindow;
    }
  }

  globalThis.document = document;
  globalThis.window = browser;
  try {
    await import(`./app.js?tab=${++tabNumber}`);
  } finally {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
  }

  return {
    get html() { return screen.innerHTML; },
    click(action) {
      inTab(() => screen.handlers.get('click')({ target: { closest: () => ({ dataset: { action } }) } }));
    },
    storageChanged(key) {
      const event = Object.assign(new Event('storage'), { key, storageArea: storage });
      inTab(() => browser.dispatchEvent(event));
    },
    weigh(value) {
      inTab(() => screen.handlers.get('submit')({
        preventDefault() {}, target: { id: 'weight-form', elements: { weight: { value } } },
      }));
    },
  };
}

function prepareStorage() {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  const session = createSession();
  advance(session, {
    type: 'start',
    players: [{ name: 'Ada', startWeight: 340 }, { name: 'Ben', startWeight: 350 }],
  });
  advance(session, { type: 'target', value: 325 });
  advance(session, { type: 'measurement', value: 315 });
  saveProgress(storage, session);
  return storage;
}

test('Ein anderes Tab kann eine gelöschte Partie auch vor dem Speicherereignis nicht wiederherstellen', async () => {
  for (const useUndo of [true, false]) {
    const storage = prepareStorage();
    const current = await openTab(storage);
    const stale = await openTab(storage);
    current.click('new-game');
    if (useUndo) stale.click('undo');
    else stale.weigh('335');
    assert.equal(storage.getItem(key), null);
    assert.match(stale.html, /Wer spielt mit\?/);
  }
});

test('Eine veraltete Eingabe überschreibt keinen inzwischen bestätigten Messwert', async () => {
  const storage = prepareStorage();
  const current = await openTab(storage);
  const stale = await openTab(storage);
  current.weigh('335');
  const confirmed = storage.getItem(key);
  stale.weigh('320');
  assert.equal(storage.getItem(key), confirmed);
  assert.match(stale.html, /Rundenergebnis/);
  assert.deepEqual(loadProgress(storage).game.rounds[0].measurements, [315, 335]);
});

test('Tabs übernehmen Änderungen bei einem Speicherereignis', async () => {
  const storage = prepareStorage();
  const current = await openTab(storage);
  const following = await openTab(storage);
  current.weigh('335');
  following.storageChanged('other');
  assert.match(following.html, /Ben wiegt/);
  following.storageChanged(key);
  assert.match(following.html, /Rundenergebnis/);
  current.click('new-game');
  following.storageChanged(key);
  assert.match(following.html, /Wer spielt mit\?/);
  assert.doesNotMatch(following.html, /Rückgängig/);
});

test('Eine neue Partie mit identischen Eingaben bleibt vor veralteten Aktionen geschützt', async () => {
  const storage = prepareStorage();
  const old = loadProgress(storage);
  const current = await openTab(storage);
  const stale = await openTab(storage);
  current.click('new-game');
  const replacement = saveProgress(storage, old);
  stale.click('undo');
  assert.equal(storage.getItem(key), replacement);
  assert.match(stale.html, /Ben wiegt/);
});

test('Ein ungültiger Speicherstand bleibt bis zum ausdrücklichen Neustart erhalten', async () => {
  const storage = prepareStorage();
  storage.setItem(key, '{');
  const tab = await openTab(storage);
  assert.match(tab.html, /storage-warning/);
  assert.equal(storage.getItem(key), '{');
  tab.click('new-game');
  assert.match(tab.html, /Wer spielt mit\?/);
  assert.doesNotMatch(tab.html, /storage-warning/);
  assert.equal(storage.getItem(key), null);
});

test('Die Partie lässt sich nach einem Schreibfehler im Tab fortsetzen und korrigieren', async () => {
  const storage = prepareStorage();
  const previous = storage.getItem(key);
  storage.setItem = () => { throw new Error('Storage unavailable'); };
  const tab = await openTab(storage);
  tab.weigh('335');
  assert.match(tab.html, /Rundenergebnis/);
  assert.match(tab.html, /storage-warning/);
  tab.click('undo');
  assert.match(tab.html, /Ben wiegt/);
  assert.equal(storage.getItem(key), previous);
});
