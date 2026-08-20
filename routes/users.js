const express = require('express');
const db = require('../db');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

function favoriteIdSet(userId) {
  const rows = db.prepare('SELECT favorite_id FROM favorites WHERE user_id = ?').all(userId);
  return new Set(rows.map((r) => r.favorite_id));
}

// List all users (for picking players when starting a game), optionally
// filtered by a search query on username/display name. Favorites are
// flagged so the UI can show a filled star, and sorted first so frequent
// playmates are easy to find.
router.get('/', requireAuth, (req, res) => {
  const q = (req.query.q || '').trim().toLowerCase();
  let rows;
  if (q) {
    rows = db
      .prepare(
        `SELECT id, username, display_name FROM users
         WHERE lower(username) LIKE ? OR lower(display_name) LIKE ?
         ORDER BY display_name LIMIT 25`
      )
      .all(`%${q}%`, `%${q}%`);
  } else {
    rows = db
      .prepare(`SELECT id, username, display_name FROM users ORDER BY display_name LIMIT 100`)
      .all();
  }

  const favIds = favoriteIdSet(req.session.userId);
  const users = rows
    .map((u) => ({ ...u, is_favorite: favIds.has(u.id) }))
    .sort((a, b) => (b.is_favorite - a.is_favorite) || a.display_name.localeCompare(b.display_name));

  res.json({ users });
});

// The current user's favorites, for showing a quick-pick list before they
// even start typing a search when setting up a new game.
router.get('/favorites', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.display_name FROM favorites f
       JOIN users u ON u.id = f.favorite_id
       WHERE f.user_id = ? ORDER BY u.display_name`
    )
    .all(req.session.userId);
  res.json({ favorites: rows.map((u) => ({ ...u, is_favorite: true })) });
});

router.post('/:id/favorite', requireAuth, (req, res) => {
  const favoriteId = Number(req.params.id);
  if (favoriteId === req.session.userId) {
    return res.status(400).json({ error: 'Du kan ikke favorittmerke deg selv.' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(favoriteId);
  if (!exists) return res.status(404).json({ error: 'Fant ikke brukeren.' });

  db.prepare(
    'INSERT INTO favorites (user_id, favorite_id) VALUES (?, ?) ON CONFLICT(user_id, favorite_id) DO NOTHING'
  ).run(req.session.userId, favoriteId);
  res.status(201).json({ ok: true });
});

router.delete('/:id/favorite', requireAuth, (req, res) => {
  const favoriteId = Number(req.params.id);
  db.prepare('DELETE FROM favorites WHERE user_id = ? AND favorite_id = ?').run(req.session.userId, favoriteId);
  res.json({ ok: true });
});

module.exports = router;
