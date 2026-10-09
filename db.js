// Uses Node's own built-in SQLite module (available since Node 22.5, no flag
// needed since Node 22.13 / 23.4) instead of the better-sqlite3 npm package.
// This avoids native compilation entirely, so `npm install` never needs
// Python or C++ build tools — a common source of pain on Windows.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const dataDir =
  process.env.DATA_DIR ||
  process.env.RAILWAY_VOLUME_MOUNT_PATH ||
  path.join(__dirname, 'data');
const dbPath = path.join(dataDir, 'cardscore.db');
fs.mkdirSync(dataDir, { recursive: true });
console.log(`Database: ${dbPath} (volum-variabel: ${process.env.RAILWAY_VOLUME_MOUNT_PATH || 'IKKE SATT'})`);

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL CHECK (status IN ('ongoing', 'completed', 'abandoned')) DEFAULT 'ongoing',
  name TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  abandoned_at TEXT,
  editing_round INTEGER,
  editing_started_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL REFERENCES users(id),
  favorite_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, favorite_id),
  CHECK (user_id != favorite_id)
);
`);

function tableExists(name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name);
}

// One-time migration: older versions of this app had a simpler `games`
// table (no custom name, no abandoned/uferdig status, no edit-lock columns).
// If we find that older shape, rebuild the table with the new columns and
// copy the existing rows across untouched — nothing is lost.
if (tableExists('games')) {
  const gameColumns = db.prepare('PRAGMA table_info(games)').all().map((c) => c.name);
  if (!gameColumns.includes('name')) {
    console.log('Migrerer databasen til ny struktur (spillnavn, avsluttede spill, retting av tidligere runder)...');
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('ALTER TABLE games RENAME TO games_old');
    db.exec(`
      CREATE TABLE games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        status TEXT NOT NULL CHECK (status IN ('ongoing', 'completed', 'abandoned')) DEFAULT 'ongoing',
        name TEXT,
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT,
        abandoned_at TEXT,
        editing_round INTEGER,
        editing_started_by INTEGER REFERENCES users(id)
      );
    `);
    db.exec(`
      INSERT INTO games (id, status, created_by, created_at, completed_at)
      SELECT id, status, created_by, created_at, completed_at FROM games_old
    `);
    db.exec('DROP TABLE games_old');
    db.exec('PRAGMA foreign_keys = ON');
    console.log('Migrering av spilltabellen fullført.');
  }
}

function createGameTables() {
  db.exec(`
  CREATE TABLE IF NOT EXISTS game_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    user_id INTEGER REFERENCES users(id),
    guest_name TEXT,
    seat_order INTEGER NOT NULL,
    CHECK (
      (user_id IS NOT NULL AND guest_name IS NULL) OR
      (user_id IS NULL AND guest_name IS NOT NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS scores (
    player_id INTEGER NOT NULL REFERENCES game_players(id) ON DELETE CASCADE,
    game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    round_number INTEGER NOT NULL CHECK (round_number BETWEEN 1 AND 16),
    score INTEGER NOT NULL,
    entered_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (player_id, round_number)
  );

  CREATE INDEX IF NOT EXISTS idx_game_players_user ON game_players(user_id);
  CREATE INDEX IF NOT EXISTS idx_game_players_game ON game_players(game_id);
  CREATE INDEX IF NOT EXISTS idx_scores_game ON scores(game_id);
  `);
}

// One-time migration: older versions of this app stored `game_players` and
// `scores` keyed directly by user_id, which couldn't represent guest players
// (players without an account). If we find that older shape, move the data
// across to the new shape (players get their own surrogate id, scores key
// off that instead of user_id) before creating the current schema.
if (tableExists('game_players')) {
  const columns = db.prepare('PRAGMA table_info(game_players)').all().map((c) => c.name);
  const isOldSchema = !columns.includes('guest_name');

  if (isOldSchema) {
    console.log('Migrerer databasen til ny struktur (støtte for gjestespillere)...');
    db.exec('ALTER TABLE game_players RENAME TO game_players_old');
    db.exec('ALTER TABLE scores RENAME TO scores_old');

    createGameTables();

    const oldPlayers = db.prepare('SELECT * FROM game_players_old ORDER BY game_id, seat_order').all();
    const insertPlayer = db.prepare(
      'INSERT INTO game_players (game_id, user_id, guest_name, seat_order) VALUES (?, ?, NULL, ?)'
    );
    const idMap = new Map(); // `${game_id}:${user_id}` -> new game_players.id
    for (const p of oldPlayers) {
      const info = insertPlayer.run(p.game_id, p.user_id, p.seat_order);
      idMap.set(`${p.game_id}:${p.user_id}`, info.lastInsertRowid);
    }

    const oldScores = db.prepare('SELECT * FROM scores_old').all();
    const insertScore = db.prepare(
      'INSERT INTO scores (player_id, game_id, round_number, score, entered_at) VALUES (?, ?, ?, ?, ?)'
    );
    for (const s of oldScores) {
      const playerId = idMap.get(`${s.game_id}:${s.user_id}`);
      if (playerId) insertScore.run(playerId, s.game_id, s.round_number, s.score, s.entered_at);
    }

    db.exec('DROP TABLE game_players_old');
    db.exec('DROP TABLE scores_old');
    console.log(`Migrering fullført: ${oldPlayers.length} spillere, ${oldScores.length} poengsummer.`);
  }
}

createGameTables();

module.exports = db;
