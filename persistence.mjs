import { createGame, reduceGame } from './game.mjs';

export const storageKey = 'wiegen.game';
const version = 1;

export function createSession() {
  return { game: createGame(), history: [], pendingDraws: new Map() };
}

function drawFromRound(round) {
  return { farthest: round.farthest, shot: round.shot };
}

export function advance(session, action, random = Math.random) {
  const { game, history, pendingDraws } = session;
  const roundIndex = game.rounds.length;
  const next = reduceGame(game, action, { random, previousDraw: pendingDraws.get(roundIndex) });
  let draw;
  if (next.rounds.length > roundIndex) {
    draw = drawFromRound(next.rounds[roundIndex]);
    pendingDraws.delete(roundIndex);
  }
  // The setup form remains editable. Keep the reducer's confirmed copy in history.
  if (action.type === 'start') action = { type: 'start', players: next.players };
  history.push({ game, action, draw });
  session.game = next;
}

export function undo(session) {
  const step = session.history.pop();
  if (!step) return;

  if (step.draw) session.pendingDraws.set(step.game.rounds.length, step.draw);
  if (step.action.type === 'start') session.pendingDraws.clear();
  session.game = step.game;
  return step.action;
}

function validDraw(draw, playerCount) {
  return Array.isArray(draw?.farthest)
    && draw.farthest.length > 0
    && draw.farthest.every((person, i, group) => Number.isInteger(person)
      && person >= 0 && person < playerCount && (i === 0 || person > group[i - 1]))
    && draw.farthest.includes(draw.shot);
}

function sameDraw(actual, recorded) {
  return actual?.shot === recorded?.shot
    && actual?.farthest.length === recorded?.farthest.length
    && (!actual || actual.farthest.every((person, i) => person === recorded.farthest[i]));
}

function unreadable() {
  return new Error('Der gespeicherte Spielstand ist ungültig oder stammt aus einer anderen Version.');
}

export function loadProgress(storage) {
  return restoreProgress(storage.getItem(storageKey));
}

export function restoreProgress(raw) {
  const session = createSession();
  if (raw === null) return session;

  const saved = JSON.parse(raw);
  if (saved?.version !== version || !Array.isArray(saved.steps) || !Array.isArray(saved.pendingDraws)) {
    throw unreadable();
  }

  // Replay confirmed steps to rebuild the cursor, undo snapshots and round results.
  // A stored decision must match the candidates computed by the game rules.
  for (const { action, draw } of saved.steps) {
    const roundIndex = session.game.rounds.length;
    if (draw !== undefined) {
      if (!validDraw(draw, session.game.players.length)) throw unreadable();
      session.pendingDraws.set(roundIndex, draw);
    }
    advance(session, action, () => 0);
    if (!sameDraw(session.history.at(-1).draw, draw)) throw unreadable();
  }

  for (const [roundIndex, draw] of saved.pendingDraws) {
    if (!Number.isSafeInteger(roundIndex) || roundIndex < session.game.rounds.length
      || session.pendingDraws.has(roundIndex) || !validDraw(draw, session.game.players.length)) {
      throw unreadable();
    }
    session.pendingDraws.set(roundIndex, draw);
  }
  return session;
}

export function saveProgress(storage, { history, pendingDraws }) {
  const steps = history.map(({ action, draw }) => ({ action, draw }));
  // An identical history can be saved again after a reset or an undo.
  const revision = crypto.getRandomValues(new Uint32Array(4)).join('-');
  const snapshot = JSON.stringify({ version, revision, steps, pendingDraws: [...pendingDraws] });
  storage.setItem(storageKey, snapshot);
  return snapshot;
}

export function clearProgress(storage) {
  storage.removeItem(storageKey);
}
