const express = require('express');
const db = require('../db');
const requireAuth = require('../middleware/requireAuth');
const rounds = require('../rounds.config');

const router = express.Router();
const MIN_PLAYERS = 3;
const MAX_PLAYERS = 6;
const TOTAL_ROUNDS = rounds.length; // 16
const MAX_GUEST_NAME_LENGTH = 30;
const MAX_GAME_NAME_LENGTH = 60;

// A round's score must be 0–450, in steps of 5. Exactly one player must
// score 0 in a given round once everyone's entered (that's how the game
// works — someone always hits the target exactly).
const MIN_SCORE = 0;
const MAX_SCORE = 450;
const SCORE_STEP = 5;

function isValidScoreValue(v) {
  return Number.isInteger(v) && v >= MIN_SCORE && v <= MAX_SCORE && v % SCORE_STEP === 0;
}

function isGameParticipant(gameId, userId) {
  return !!db.prepare('SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?').get(gameId, userId);
}

function getPlayersAndScores(gameId) {
  const players = db
    .prepare(
      `SELECT gp.id AS player_id, gp.user_id, gp.guest_name, gp.seat_order, u.username, u.display_name
       FROM game_players gp LEFT JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ? ORDER BY gp.seat_order ASC`
    )
    .all(gameId);

  const scoreRows = db
    .prepare('SELECT player_id, round_number, score FROM scores WHERE game_id = ?')
    .all(gameId);

  const scoresByPlayer = {};
  for (const p of players) scoresByPlayer[p.player_id] = {};
  for (const row of scoreRows) scoresByPlayer[row.player_id][row.round_number] = row.score;

  return { players, scoresByPlayer };
}

// Walks the rounds in order and finds the first one that either (a) isn't
// fully entered yet, or (b) is fully entered but breaks a rule (impossible
// score, or not exactly one 0). That round is the only one open for
// editing; everything before it is locked-valid, everything after it can't
// be touched yet. Returns { currentRoundNumber: null, ... } once all 16
// rounds are complete and valid.
function computeRoundProgress(players, scoresByPlayer) {
  for (const r of rounds) {
    const values = players.map((p) => (scoresByPlayer[p.player_id] || {})[r.number]);
    const enteredCount = values.filter((v) => v !== undefined).length;

    if (enteredCount < players.length) {
      return { currentRoundNumber: r.number, currentRoundIssue: null };
    }

    if (values.some((v) => !isValidScoreValue(v))) {
      return {
        currentRoundNumber: r.number,
        currentRoundIssue: {
          type: 'invalid_score',
          message: `En eller flere poengsummer i denne runden er ugyldige (må være mellom ${MIN_SCORE} og ${MAX_SCORE}, og delelig med ${SCORE_STEP}). Rett dette før neste runde.`,
        },
      };
    }

    const zeroCount = values.filter((v) => v === 0).length;
    if (zeroCount !== 1) {
      return {
        currentRoundNumber: r.number,
        currentRoundIssue: {
          type: zeroCount === 0 ? 'no_zero' : 'multiple_zero',
          message: zeroCount === 0
            ? 'Ingen spillere har 0 poeng i denne runden — nøyaktig én spiller skal ha 0. Rett dette før neste runde.'
            : 'Flere enn én spiller har 0 poeng i denne runden — kun én spiller kan ha 0. Rett dette før neste runde.',
        },
      };
    }
  }
  return { currentRoundNumber: null, currentRoundIssue: null };
}

// Note: this deliberately does NOT gate on the viewer being a participant —
// anyone logged in may look up a game (e.g. by clicking a "personal best"
// link on the leaderboard for a game they didn't play). Every endpoint that
// *mutates* a game checks participation itself (see isGameParticipant),
// so read-only viewing being open doesn't loosen write permissions.
function getGameDetail(gameId) {
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return null;

  const { players, scoresByPlayer } = getPlayersAndScores(gameId);

  const totals = {};
  const roundsCompleteCount = {};
  for (const p of players) {
    const entries = Object.values(scoresByPlayer[p.player_id] || {});
    totals[p.player_id] = entries.reduce((sum, v) => sum + v, 0);
    roundsCompleteCount[p.player_id] = entries.length;
  }

  let winnerPlayerIds = [];
  if (game.status === 'completed') {
    const min = Math.min(...players.map((p) => totals[p.player_id]));
    winnerPlayerIds = players.filter((p) => totals[p.player_id] === min).map((p) => p.player_id);
  }

  // Only meaningful while the game is still ongoing — a completed or
  // abandoned game has nothing left to lock or flag.
  const progress = game.status === 'ongoing'
    ? computeRoundProgress(players, scoresByPlayer)
    : { currentRoundNumber: null, currentRoundIssue: null };

  return {
    id: game.id,
    name: game.name || null,
    status: game.status,
    created_at: game.created_at,
    completed_at: game.completed_at,
    abandoned_at: game.abandoned_at,
    created_by: game.created_by,
    editing_round: game.editing_round,
    editing_started_by: game.editing_started_by,
    rounds,
    score_rules: { min: MIN_SCORE, max: MAX_SCORE, step: SCORE_STEP },
    current_round_number: progress.currentRoundNumber,
    current_round_issue: progress.currentRoundIssue,
    players: players.map((p) => ({
      player_id: p.player_id,
      user_id: p.user_id,
      is_guest: p.user_id === null,
      username: p.username || null,
      display_name: p.user_id === null ? p.guest_name : p.display_name,
      scores: scoresByPlayer[p.player_id],
      total: totals[p.player_id],
      rounds_entered: roundsCompleteCount[p.player_id],
    })),
    winner_player_ids: winnerPlayerIds,
  };
}

router.post('/', requireAuth, (req, res) => {
  let { player_ids, guest_names } = req.body || {};
  if (!Array.isArray(player_ids)) player_ids = [];
  if (!Array.isArray(guest_names)) guest_names = [];

  const ids = [...new Set(player_ids.map((id) => Number(id)))].filter((id) => Number.isInteger(id));
  if (!ids.includes(req.session.userId)) {
    ids.push(req.session.userId);
  }

  const seenGuestNames = new Set();
  const guests = [];
  for (const raw of guest_names) {
    const name = String(raw || '').trim();
    if (!name) continue;
    if (name.length > MAX_GUEST_NAME_LENGTH) {
      return res.status(400).json({ error: `Gjestenavn kan være maks ${MAX_GUEST_NAME_LENGTH} tegn.` });
    }
    const key = name.toLowerCase();
    if (seenGuestNames.has(key)) continue;
    seenGuestNames.add(key);
    guests.push(name);
  }

  const totalPlayers = ids.length + guests.length;
  if (totalPlayers < MIN_PLAYERS || totalPlayers > MAX_PLAYERS) {
    return res.status(400).json({
      error: `Et spill må ha mellom ${MIN_PLAYERS} og ${MAX_PLAYERS} spillere (fikk ${totalPlayers}).`,
    });
  }

  const existingUsers = db
    .prepare(`SELECT id FROM users WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids);
  if (existingUsers.length !== ids.length) {
    return res.status(400).json({ error: 'En eller flere valgte spillere finnes ikke.' });
  }

  const insertGame = db.prepare("INSERT INTO games (status, created_by) VALUES ('ongoing', ?)");
  const insertUserPlayer = db.prepare(
    'INSERT INTO game_players (game_id, user_id, guest_name, seat_order) VALUES (?, ?, NULL, ?)'
  );
  const insertGuestPlayer = db.prepare(
    'INSERT INTO game_players (game_id, user_id, guest_name, seat_order) VALUES (?, NULL, ?, ?)'
  );

  let gameId;
  db.exec('BEGIN');
  try {
    const info = insertGame.run(req.session.userId);
    gameId = info.lastInsertRowid;
    let seat = 0;
    ids.forEach((uid) => insertUserPlayer.run(gameId, uid, seat++));
    guests.forEach((name) => insertGuestPlayer.run(gameId, name, seat++));
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.status(201).json({ game: getGameDetail(gameId) });
});

router.get('/', requireAuth, (req, res) => {
  const gameIds = db
    .prepare('SELECT game_id FROM game_players WHERE user_id = ?')
    .all(req.session.userId)
    .map((r) => r.game_id);

  if (gameIds.length === 0) return res.json({ games: [] });

  const games = db
    .prepare(
      `SELECT * FROM games WHERE id IN (${gameIds.map(() => '?').join(',')}) ORDER BY created_at DESC`
    )
    .all(...gameIds);

  const summaries = games.map((g) => {
    const detail = getGameDetail(g.id);
    return {
      id: detail.id,
      name: detail.name,
      status: detail.status,
      created_at: detail.created_at,
      completed_at: detail.completed_at,
      abandoned_at: detail.abandoned_at,
      players: detail.players.map((p) => ({
        player_id: p.player_id,
        user_id: p.user_id,
        is_guest: p.is_guest,
        display_name: p.display_name,
        total: p.total,
        rounds_entered: p.rounds_entered,
      })),
      winner_player_ids: detail.winner_player_ids,
    };
  });

  res.json({ games: summaries });
});

router.get('/:id', requireAuth, (req, res) => {
  const detail = getGameDetail(Number(req.params.id));
  if (!detail) return res.status(404).json({ error: 'Fant ikke spillet.' });
  res.json({ game: detail });
});

// Only participants who are logged in (i.e. not guests, who have no
// account/session at all) may rename a game. The name is combined with the
// game's number when displayed: "Spill #4 - Hytta 24. april".
router.patch('/:id', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }

  const name = req.body && req.body.name !== undefined ? String(req.body.name).trim() : '';
  if (name.length > MAX_GAME_NAME_LENGTH) {
    return res.status(400).json({ error: `Spillnavn kan være maks ${MAX_GAME_NAME_LENGTH} tegn.` });
  }

  db.prepare('UPDATE games SET name = ? WHERE id = ?').run(name || null, gameId);
  res.json({ game: getGameDetail(gameId) });
});

router.post('/:id/scores', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const { player_id, round_number, score } = req.body || {};

  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (game.status !== 'ongoing') {
    return res.status(400).json({ error: 'Dette spillet er ikke pågående lenger.' });
  }

  // Anyone who's a player in this game can enter or fix a score for any
  // player in the game (including guests, and teammates who aren't looking
  // at their own phone right now) — mirrors how a shared paper scoresheet
  // works, just digital.
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }

  const targetPlayerId = Number(player_id);
  const targetPlayer = db
    .prepare('SELECT id FROM game_players WHERE id = ? AND game_id = ?')
    .get(targetPlayerId, gameId);
  if (!targetPlayer) {
    return res.status(400).json({ error: 'Fant ikke spilleren i dette spillet.' });
  }

  const roundNum = Number(round_number);
  if (!Number.isInteger(roundNum) || roundNum < 1 || roundNum > TOTAL_ROUNDS) {
    return res.status(400).json({ error: `Runde-nummer må være mellom 1 og ${TOTAL_ROUNDS}.` });
  }
  const scoreVal = Number(score);
  if (!isValidScoreValue(scoreVal)) {
    return res.status(400).json({
      error: `Poengsum må være et helt tall mellom ${MIN_SCORE} og ${MAX_SCORE}, og delelig med ${SCORE_STEP}.`,
    });
  }

  const before = getPlayersAndScores(gameId);
  const progressBefore = computeRoundProgress(before.players, before.scoresByPlayer);

  if (game.editing_round !== null && game.editing_round !== undefined) {
    // Someone has an edit session open on an earlier round. While that's
    // open, only writes to that exact round are allowed — new entries on
    // the active round are frozen until the edit is finished, so nobody
    // races the person who's fixing a mistake.
    if (roundNum !== game.editing_round) {
      return res.status(400).json({
        error: 'Registrering er midlertidig låst fordi en tidligere runde er under retting. Vent til rettingen er avsluttet.',
      });
    }
  } else {
    // Rounds must be played in order — you can't enter round N+1 until
    // round N has a valid score from every player.
    if (progressBefore.currentRoundNumber === null) {
      return res.status(400).json({ error: 'Alle runder er allerede fullført og gyldige. Bekreft spillet for å avslutte det.' });
    }
    if (roundNum !== progressBefore.currentRoundNumber) {
      const roundName = rounds[progressBefore.currentRoundNumber - 1].name;
      return res.status(400).json({
        error: roundNum < progressBefore.currentRoundNumber
          ? 'Denne runden er låst. Bruk rediger-ikonet ved runden for å rette den.'
          : `Du må fullføre runde ${progressBefore.currentRoundNumber} ("${roundName}") for alle spillere først.`,
      });
    }
  }

  db.prepare(
    `INSERT INTO scores (player_id, game_id, round_number, score, entered_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(player_id, round_number) DO UPDATE SET score = excluded.score, entered_at = excluded.entered_at`
  ).run(targetPlayerId, gameId, roundNum, scoreVal);

  // The game no longer auto-completes here — a participant has to
  // explicitly confirm via POST /:id/finish once every round is valid.

  res.json({ game: getGameDetail(gameId) });
});

// Opens an edit session on an already-completed round, temporarily freezing
// new entries on the active round elsewhere in the game so nobody races the
// person fixing the mistake. Any participant can open one; only one round
// can be under edit at a time.
router.post('/:id/edit-lock', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  if (game.status !== 'ongoing') {
    return res.status(400).json({ error: 'Kun pågående spill kan rettes.' });
  }

  const roundNum = Number(req.body && req.body.round_number);
  if (!Number.isInteger(roundNum) || roundNum < 1 || roundNum > TOTAL_ROUNDS) {
    return res.status(400).json({ error: `Runde-nummer må være mellom 1 og ${TOTAL_ROUNDS}.` });
  }

  if (game.editing_round !== null && game.editing_round !== roundNum) {
    return res.status(409).json({ error: 'En annen runde er allerede under retting akkurat nå. Vent til den er avsluttet.' });
  }

  const { players, scoresByPlayer } = getPlayersAndScores(gameId);
  const progress = computeRoundProgress(players, scoresByPlayer);
  const eligible = progress.currentRoundNumber === null || roundNum < progress.currentRoundNumber;
  if (!eligible) {
    return res.status(400).json({ error: 'Du kan bare rette runder som allerede er fullført.' });
  }

  db.prepare('UPDATE games SET editing_round = ?, editing_started_by = ? WHERE id = ?').run(
    roundNum,
    req.session.userId,
    gameId
  );

  res.json({ game: getGameDetail(gameId) });
});

// Closes the current edit session. Any participant can close it (not just
// whoever opened it), so a lock can never get permanently stuck if someone
// closes their laptop mid-edit.
router.post('/:id/edit-unlock', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  db.prepare('UPDATE games SET editing_round = NULL, editing_started_by = NULL WHERE id = ?').run(gameId);
  res.json({ game: getGameDetail(gameId) });
});

// Explicit confirmation to finish a game once every round has a valid
// score, replacing the old behavior of auto-completing on the last entry.
router.post('/:id/finish', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  if (game.status !== 'ongoing') {
    return res.status(400).json({ error: 'Spillet er ikke pågående.' });
  }
  if (game.editing_round !== null && game.editing_round !== undefined) {
    return res.status(400).json({ error: 'Avslutt rettingen som pågår før spillet kan fullføres.' });
  }

  const { players, scoresByPlayer } = getPlayersAndScores(gameId);
  const progress = computeRoundProgress(players, scoresByPlayer);
  if (progress.currentRoundNumber !== null) {
    return res.status(400).json({ error: 'Alle runder må være fullført og gyldige før spillet kan avsluttes.' });
  }

  db.prepare("UPDATE games SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(gameId);
  res.json({ game: getGameDetail(gameId) });
});

// Ends an ongoing game early without finishing all 16 rounds. It's excluded
// from statistics (getCompletedGameTotals only looks at status='completed')
// but stays visible in a separate list, and can be resumed or deleted later.
router.post('/:id/abandon', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  if (game.status !== 'ongoing') {
    return res.status(400).json({ error: 'Bare pågående spill kan avsluttes som uferdig.' });
  }
  db.prepare(
    "UPDATE games SET status = 'abandoned', abandoned_at = datetime('now'), editing_round = NULL, editing_started_by = NULL WHERE id = ?"
  ).run(gameId);
  res.json({ game: getGameDetail(gameId) });
});

router.post('/:id/resume', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  if (game.status !== 'abandoned') {
    return res.status(400).json({ error: 'Bare avsluttede uferdige spill kan gjenopptas.' });
  }
  db.prepare("UPDATE games SET status = 'ongoing', abandoned_at = NULL WHERE id = ?").run(gameId);
  res.json({ game: getGameDetail(gameId) });
});

// Deleting is limited to abandoned (unfinished-and-ended) games, and to
// participants only — a game that's ongoing or completed can't be deleted
// this way.
router.delete('/:id', requireAuth, (req, res) => {
  const gameId = Number(req.params.id);
  const game = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  if (!game) return res.status(404).json({ error: 'Fant ikke spillet.' });
  if (!isGameParticipant(gameId, req.session.userId)) {
    return res.status(403).json({ error: 'Du er ikke med som spiller i dette spillet.' });
  }
  if (game.status !== 'abandoned') {
    return res.status(400).json({ error: 'Bare avsluttede uferdige spill kan slettes.' });
  }
  db.prepare('DELETE FROM games WHERE id = ?').run(gameId);
  res.json({ ok: true });
});

module.exports = router;
