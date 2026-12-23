import { GameError, targetLimit } from './game.mjs';
import { advance, clearProgress, createSession, restoreProgress, saveProgress, storageKey, undo } from './persistence.mjs';
import { formatAverageDeviation, scoreGame } from './scoring.mjs';

const screen = document.querySelector('#screen');
const number = new Intl.NumberFormat('de-DE');
const minPlayers = 2;
let session = createSession();
let storageSnapshot;
let storageProtected = false;
let storageWarning = false;
let game = session.game;
let setupDraft = emptySetup();

function emptySetup() {
  return Array.from({ length: minPlayers }, () => ({ name: '', startWeight: '' }));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

const grams = (value) => `${number.format(value)} g`;
const hitsText = (count) => `${count} ${count === 1 ? 'exakter Treffer' : 'exakte Treffer'}`;
const heading = (title) => `<h1 id="screen-title" tabindex="-1">${title}</h1>`;
const kicker = (round) => `<p class="kicker">Runde ${round}</p>`;
const avatar = (name) => `<span class="avatar" aria-hidden="true">${escapeHtml(Array.from(name)[0])}</span>`;
const label = (text, id) => `<label class="input-label" for="${id}">${text}</label>`;
const error = (id) => `<p class="error" id="${id}-error" role="alert" hidden></p>`;

function action(text, type, variant = '') {
  return `<button type="button" class="action ${variant}" data-action="${type}">${text}</button>`;
}

function weightInput(id, value = '', labelText, accessibleName = labelText) {
  return `${label(labelText, id)}
    <span class="weight-input">
      <input id="${id}" name="${id}" type="text" inputmode="numeric" autocomplete="off"
        required aria-label="${accessibleName}" value="${escapeHtml(value)}">
      <span class="unit" aria-hidden="true">g</span>
    </span>${error(id)}`;
}

function weightForm(labelText, submitText) {
  return `<form id="weight-form" novalidate>
    ${weightInput('weight', '', labelText)}
    <button class="action">${submitText}</button>
  </form>`;
}

function goal(weight) {
  return `<div class="goal">
    <p class="kicker">Zielgewicht</p>
    <p class="goal-weight">${number.format(weight)}<span>g</span></p>
  </div>`;
}

function setup() {
  const removable = setupDraft.length > minPlayers;
  const entries = setupDraft.map(({ name, startWeight }, index) => {
    const position = index + 1;
    return `<div class="setup-entry${removable ? ' removable' : ''}">
      <div>
        ${label(`Person ${position}`, `name-${index}`)}
        <input id="name-${index}" name="name-${index}" type="text"
          autocomplete="off" required value="${escapeHtml(name)}">
        ${error(`name-${index}`)}
      </div>
      <div>${weightInput(`start-${index}`, startWeight, 'Startgewicht', `Startgewicht in Gramm für Person ${position}`)}</div>
      ${removable ? `<button class="remove" type="button" data-action="remove-player"
        data-player="${index}" aria-label="Person ${position} entfernen">×</button>` : ''}
    </div>`;
  }).join('');
  return `${heading('Wer spielt mit?')}
    <p class="subtitle">Wählt eure Getränke und tragt die Startgewichte ein.</p>
    <form id="setup-form" novalidate>
      <div class="setup-entries">${entries}</div>
      ${action('+ Person hinzufügen', 'add-player', 'secondary')}
      <button class="action">Partie starten</button>
      ${error('setup-form')}
    </form>`;
}

function target() {
  const caller = escapeHtml(game.players[game.caller].name);
  return `${kicker(game.rounds.length + 1)}${heading(`${caller},<br>sag das Ziel an.`)}
    <p class="subtitle">Wähle ein Zielgewicht unter <strong>${grams(targetLimit(game))}</strong>.</p>
    ${weightForm('Zielgewicht in Gramm', 'Ziel bestätigen')}`;
}

function weigh() {
  const active = game.measurements.length;
  const players = game.players.map(({ name }, index) => {
    const status = index === active ? 'Ist dran'
      : index < active ? grams(game.measurements[index]) : 'Ausstehend';
    const tone = index === active ? 'active' : index > active ? 'pending' : '';
    return `<li class="${tone}"${index === active ? ' aria-current="step"' : ''}>
      ${avatar(name)}<span class="person-name">${escapeHtml(name)}</span>
      <span class="value">${status}</span>
    </li>`;
  }).join('');
  return `${goal(game.target)}${kicker(game.rounds.length + 1)}
    <div class="turn-head">
      ${heading(`${escapeHtml(game.players[active].name)} wiegt.`)}
      <span class="progress">${active + 1} von ${game.players.length}</span>
    </div>
    <ol class="person-list" aria-label="Reihenfolge beim Wiegen">${players}</ol>
    ${weightForm('Messwert in Gramm', 'Gewicht speichern')}`;
}

function result() {
  const round = game.rounds.at(-1);
  const nameAt = (index) => escapeHtml(game.players[index].name);
  const shot = nameAt(round.shot);
  const closest = round.closest.map(nameAt).join(', ');
  const hit = round.hits.length > 0;
  const automatic = round.outcome === 'automatic';
  const highlight = hit
    ? `<h2>Exakt getroffen</h2><ul class="hit-list">${round.hits.map((index) =>
        `<li><strong>${nameAt(index)}</strong> darf einen Shot verteilen.</li>`).join('')}</ul>`
    : `<h2>Am nächsten am Ziel</h2><p><strong>${closest}</strong> · ${grams(round.deviations[round.closest[0]])} Abstand</p>`;
  const scores = game.players.map(({ name }, index) => `<li>
    ${avatar(name)}<span class="person-name">${escapeHtml(name)}</span>
    <span class="value">${grams(round.measurements[index])}
      <span class="distance">${grams(round.deviations[index])} Abstand</span></span>
  </li>`).join('');

  let actions = action('Nächste Runde', 'continue');
  if (automatic) actions = action('Zur Abschlusstafel', 'summary');
  else if (round.outcome === 'choice') {
    actions = action('Weiterspielen', 'continue') + action('Spiel beenden', 'finish', 'secondary');
  }
  const title = automatic
    ? '<h2 id="screen-title" class="screen-heading" tabindex="-1">Rundenergebnis</h2>'
    : heading('Rundenergebnis');

  return `${goal(round.target)}${kicker(game.rounds.length)}${title}
    <div class="highlights">
      <div class="highlight ${hit ? 'hit' : 'closest'} reveal">${highlight}</div>
      <div class="highlight reveal">
        <h2>Größte Abweichung</h2>
        <p>${round.farthest.length > 1 ? 'Losentscheid · ' : ''}<strong>${shot}</strong>
          trinkt einen Shot${automatic ? '' : ' und sagt bei der nächsten Runde das Ziel an'}.</p>
      </div>
    </div>
    <ul class="person-list" aria-label="Messwerte mit Abstand zum Ziel">${scores}</ul>
    ${actions}`;
}

function statistics(standings) {
  if (!standings.length) return '';
  const people = standings.map(({ name, hits, deviations }) => `<li>
    <h3 class="person-name">${escapeHtml(name)}</h3>
    <p class="rank-stat">${hitsText(hits)}</p>
    <dl class="round-details">${deviations.map((value, index) => `<div>
      <dt>Runde ${index + 1}</dt><dd>${grams(value)}</dd>
    </div>`).join('')}</dl>
  </li>`).join('');
  return `<details class="statistics">
    <summary>Partiestatistik</summary>
    <ul class="statistics-list" role="list">${people}</ul>
  </details>`;
}

function end(withFinalRound, { roundCount, standings }) {
  const reason = game.endReason === 'automatic'
    ? '<p class="subtitle">Das niedrigste Gewicht beträgt höchstens 10 g. Die Partie ist beendet.</p>' : '';
  const summaryHeading = withFinalRound
    ? '<h1 id="summary-title" tabindex="-1">Abschlusstafel</h1>'
    : heading('Abschlusstafel');
  if (!roundCount) return `${summaryHeading}${reason}<p class="subtitle">Keine Runde gewertet.</p>`;

  const ranking = standings.map(({ name, rank, hits, totalDeviation }) => `<li value="${rank}">
    <span class="rank-label"><span class="sr-only">Rang </span>${rank}</span>
    ${avatar(name)}
    <span class="person-name">${escapeHtml(name)}<span class="rank-stat">${hitsText(hits)}</span></span>
    <span class="rank-values">
      <strong class="rank-average">${formatAverageDeviation(totalDeviation, roundCount)}</strong>
      <span class="rank-stat">Ø Abweichung</span>
      <span class="rank-total">${grams(totalDeviation)} kumuliert</span>
    </span>
  </li>`).join('');
  const countText = `${roundCount} ${roundCount === 1 ? 'gewertete Runde' : 'gewertete Runden'} pro Person.`;
  return `${summaryHeading}${reason}<p class="subtitle">${countText}</p>
    <ol class="rank-list" role="list" aria-label="Rangfolge nach durchschnittlicher Abweichung">${ranking}</ol>
    ${statistics(standings)}`;
}

function render(focusId) {
  const views = { setup, target, weigh, result };
  const scores = scoreGame(game);
  const finalRound = game.phase === 'end' && game.rounds.at(-1)?.outcome === 'automatic';
  const cards = game.phase === 'end'
    ? (finalRound ? `<section class="card" aria-labelledby="screen-title">${result()}</section>` : '')
      + `<section class="card" aria-labelledby="${finalRound ? 'summary-title' : 'screen-title'}">${end(finalRound, scores)}</section>`
    : `<section class="card" aria-labelledby="screen-title">${views[game.phase]()}${statistics(scores.standings)}</section>`;
  const controls = session.history.length || storageProtected
    ? `<div class="game-controls">
      ${session.history.length ? action('Rückgängig', 'undo') : ''}
      ${action('Neues Spiel', 'new-game')}
    </div>` : '';
  const warning = storageWarning
    ? '<p class="storage-warning" role="status">Der Spielstand kann auf diesem Gerät gerade nicht gespeichert werden. Beim Neuladen kann er verloren gehen.</p>'
    : '';
  screen.innerHTML = cards + controls + warning;
  if (focusId) document.getElementById(focusId)?.focus();
}

function syncStorage(storage) {
  const snapshot = storage.getItem(storageKey);
  if (snapshot === storageSnapshot) return false;
  storageSnapshot = snapshot;
  try {
    session = restoreProgress(snapshot);
    storageProtected = false;
    storageWarning = false;
  } catch {
    session = createSession();
    storageProtected = true;
    storageWarning = true;
  }
  game = session.game;
  setupDraft = emptySetup();
  return true;
}

function refreshIfStale() {
  try {
    if (!syncStorage(window.localStorage)) return false;
  } catch {
    storageWarning = true;
    return false;
  }
  render('screen-title');
  return true;
}

function save() {
  if (storageProtected) return true;
  try {
    const storage = window.localStorage;
    if (syncStorage(storage)) {
      render('screen-title');
      return false;
    }
    storageSnapshot = saveProgress(storage, session);
    storageWarning = false;
  } catch {
    storageWarning = true;
  }
  return true;
}

function commit(action, focusId) {
  if (refreshIfStale()) return;
  advance(session, action);
  game = session.game;
  if (save()) render(focusId);
}

function undoStep() {
  if (refreshIfStale()) return;
  const previous = undo(session);
  if (!previous) return;
  game = session.game;
  if (!save()) return;
  if (previous.type === 'start') {
    setupDraft = previous.players.map((player) => ({ ...player }));
    render('name-0');
  } else if (previous.type === 'target' || previous.type === 'measurement') {
    render();
    const input = document.getElementById('weight');
    input.value = previous.value;
    input.focus();
    input.select();
  } else {
    render('screen-title');
  }
}

function newGame() {
  if (refreshIfStale()) return;
  try {
    clearProgress(window.localStorage);
    storageSnapshot = null;
    storageWarning = false;
  } catch {
    storageWarning = true;
  }
  storageProtected = storageWarning;
  session = createSession();
  game = session.game;
  setupDraft = emptySetup();
  render('screen-title');
}

function showError(form, errorDetails) {
  const input = form.elements.namedItem(errorDetails.field);
  const message = document.getElementById(`${errorDetails.field ?? form.id}-error`);
  message.textContent = errorDetails.message;
  message.hidden = false;
  if (input) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', message.id);
    input.focus();
  }
}

screen.addEventListener('input', ({ target: input }) => {
  if (!(input instanceof HTMLInputElement)) return;
  const [field, index] = input.name.split('-');
  if (field === 'name') setupDraft[index].name = input.value;
  if (field === 'start') setupDraft[index].startWeight = input.value;
  if (input.hasAttribute('aria-invalid')) {
    document.getElementById(`${input.id}-error`).hidden = true;
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
});

screen.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  try {
    if (form.id === 'setup-form') {
      commit({ type: 'start', players: setupDraft }, 'screen-title');
    } else if (form.id === 'weight-form') {
      const type = game.phase === 'target' ? 'target' : 'measurement';
      commit({ type, value: form.elements.weight.value }, 'screen-title');
    }
  } catch (problem) {
    if (!(problem instanceof GameError)) throw problem;
    showError(form, problem);
  }
});

screen.addEventListener('click', ({ target }) => {
  const button = target.closest('button[data-action]');
  if (!button) return;
  const { action: type, player } = button.dataset;
  switch (type) {
    case 'add-player':
      setupDraft.push({ name: '', startWeight: '' });
      render(`name-${setupDraft.length - 1}`);
      break;
    case 'remove-player':
      setupDraft.splice(Number(player), 1);
      render(`name-${Math.min(Number(player), setupDraft.length - 1)}`);
      break;
    case 'continue':
    case 'finish':
      commit({ type }, 'screen-title');
      break;
    case 'summary':
      document.getElementById('summary-title').focus();
      break;
    case 'undo':
      undoStep();
      break;
    case 'new-game':
      newGame();
      break;
  }
});

window.addEventListener('storage', (event) => {
  if (event.key !== storageKey && event.key !== null) return;
  try {
    const storage = window.localStorage;
    if (event.storageArea === storage && syncStorage(storage)) render();
  } catch {
    storageWarning = true;
    render();
  }
});

try {
  syncStorage(window.localStorage);
} catch {
  storageProtected = true;
  storageWarning = true;
}
render();
