const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');

const router = express.Router();

function publicUser(row) {
  if (!row) return null;
  return { id: row.id, username: row.username, display_name: row.display_name };
}

router.post('/register', (req, res) => {
  const { username, password, display_name } = req.body || {};

  if (typeof username !== 'string' || username.trim().length < 3) {
    return res.status(400).json({ error: 'Brukernavnet må være minst 3 tegn.' });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Passordet må være minst 6 tegn.' });
  }
  const cleanUsername = username.trim().toLowerCase();
  const cleanDisplayName = (display_name && display_name.trim()) || username.trim();

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
  if (existing) {
    return res.status(409).json({ error: 'Dette brukernavnet er allerede tatt.' });
  }

  const password_hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare('INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)')
    .run(cleanUsername, password_hash, cleanDisplayName);

  req.session.userId = info.lastInsertRowid;
  const user = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ user: publicUser(user) });
});

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Brukernavn og passord er påkrevd.' });
  }
  const cleanUsername = username.trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanUsername);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Feil brukernavn eller passord.' });
  }
  req.session.userId = user.id;
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  if (!req.session || !req.session.userId) {
    return res.json({ user: null });
  }
  const user = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(req.session.userId);
  res.json({ user: publicUser(user) });
});

module.exports = router;
