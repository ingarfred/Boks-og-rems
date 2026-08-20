const express = require('express');
const db = require('../db');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();
const LEADERBOARD_SIZES = [3, 4, 5, 6];

// Returns { gameId: { playerCount, entries: [{ user_id, total }, ...] } }
// for every completed game. Total points typically run lower with fewer
// players, so callers that want a fair comparison should filter by
// playerCount rather than mixing game sizes together.
function getCompletedGameTotals() {
  const rows = db
    .prepare(
      `SELECT g.id AS game_id, gp.user_id AS user_id, SUM(s.score) AS total,
              (SELECT COUNT(*) FROM game_players gp2 WHERE gp2.game_id = g.id) AS player_count
       FROM games g
       JOIN game_players gp ON gp.game_id = g.id
       JOIN scores s ON s.player_id = gp.id
       WHERE g.status = 'completed'
       GROUP BY g.id, gp.id`
    )
    .all();

  const byGame = {};
  for (const row of rows) {
    if (!byGame[row.game_id]) byGame[row.game_id] = { playerCount: row.player_count, entries: [] };
    byGame[row.game_id].entries.push({ user_id: row.user_id, total: row.total });
  }
  return byGame;
}

// `playerCountFilter`, if given, restricts the stats to games with exactly
// that many players — used for the per-size leaderboards. Omit it for a
// user's overall (all game sizes) stats.
function computeUserStats(userId, byGame, playerCountFilter) {
  const myGames = [];
  for (const [gameId, game] of Object.entries(byGame)) {
    if (playerCountFilter && game.playerCount !== playerCountFilter) continue;
    const mine = game.entries.find((e) => e.user_id === userId);
    if (mine) myGames.push({ gameId: Number(gameId), entries: game.entries });
  }

  if (myGames.length === 0) {
    return { games_played: 0, wins: 0, personal_best: null, personal_best_game_id: null, average: null };
  }

  let wins = 0;
  let sum = 0;
  let best = null;
  let bestGameId = null;
  for (const { gameId, entries } of myGames) {
    const mine = entries.find((e) => e.user_id === userId).total;
    const min = Math.min(...entries.map((e) => e.total));
    if (mine === min) wins += 1;
    sum += mine;
    if (best === null || mine < best) {
      best = mine;
      bestGameId = gameId;
    }
  }

  return {
    games_played: myGames.length,
    wins,
    personal_best: best,
    personal_best_game_id: bestGameId,
    average: Math.round((sum / myGames.length) * 10) / 10,
  };
}

router.get('/me', requireAuth, (req, res) => {
  const byGame = getCompletedGameTotals();
  res.json({ stats: computeUserStats(req.session.userId, byGame) });
});

// Returns one leaderboard per player count (3, 4, 5, 6), since a game with
// fewer players naturally produces lower totals — mixing sizes together
// would make a 3-player specialist look artificially better than a
// 6-player one.
router.get('/leaderboard', requireAuth, (req, res) => {
  const byGame = getCompletedGameTotals();
  const users = db.prepare('SELECT id, username, display_name FROM users').all();

  const leaderboard = {};
  for (const size of LEADERBOARD_SIZES) {
    leaderboard[size] = users
      .map((u) => ({
        id: u.id,
        username: u.username,
        display_name: u.display_name,
        ...computeUserStats(u.id, byGame, size),
      }))
      .filter((u) => u.games_played > 0)
      .sort((a, b) => a.personal_best - b.personal_best);
  }

  res.json({ leaderboard });
});

router.get('/vs/:userId', requireAuth, (req, res) => {
  const opponentId = Number(req.params.userId);
  const opponent = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(opponentId);
  if (!opponent) return res.status(404).json({ error: 'Fant ikke motstanderen.' });

  const byGame = getCompletedGameTotals();
  const meId = req.session.userId;

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let diffSum = 0;
  let sharedGames = 0;

  for (const game of Object.values(byGame)) {
    const mine = game.entries.find((e) => e.user_id === meId);
    const theirs = game.entries.find((e) => e.user_id === opponentId);
    if (!mine || !theirs) continue;
    sharedGames += 1;
    diffSum += mine.total - theirs.total;
    if (mine.total < theirs.total) wins += 1;
    else if (mine.total > theirs.total) losses += 1;
    else ties += 1;
  }

  res.json({
    opponent: { id: opponent.id, username: opponent.username, display_name: opponent.display_name },
    shared_games: sharedGames,
    wins,
    losses,
    ties,
    avg_score_diff: sharedGames > 0 ? Math.round((diffSum / sharedGames) * 10) / 10 : null,
  });
});

// List every opponent this user has shared a completed game with, useful for
// building a "compare against" picker in the UI.
router.get('/opponents', requireAuth, (req, res) => {
  const byGame = getCompletedGameTotals();
  const meId = req.session.userId;
  const opponentIds = new Set();
  for (const game of Object.values(byGame)) {
    const mine = game.entries.find((e) => e.user_id === meId);
    if (!mine) continue;
    game.entries.forEach((e) => {
      // Guests have no user_id (no account of their own), so they can't be
      // an "opponent" to compare against — skip them.
      if (e.user_id !== null && e.user_id !== meId) opponentIds.add(e.user_id);
    });
  }
  if (opponentIds.size === 0) return res.json({ opponents: [] });
  const ids = [...opponentIds];
  const users = db
    .prepare(`SELECT id, username, display_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids);
  res.json({ opponents: users });
});

module.exports = router;
