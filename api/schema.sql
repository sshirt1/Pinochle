-- Clabyosh Pinochle stats database (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pin_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,             -- 'solo' | 'online'
  target INTEGER NOT NULL,
  winner_team INTEGER NOT NULL,
  score0 INTEGER NOT NULL,
  score1 INTEGER NOT NULL,
  per_player REAL NOT NULL,       -- dollars each winner collects
  rounds INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER NOT NULL,
  reported_by INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS game_players (
  game_id TEXT NOT NULL REFERENCES games(id),
  seat INTEGER NOT NULL,
  team INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id), -- NULL for computer players and guests
  name TEXT NOT NULL,
  is_bot INTEGER NOT NULL,
  PRIMARY KEY (game_id, seat)
);
CREATE TABLE IF NOT EXISTS rounds (
  game_id TEXT NOT NULL REFERENCES games(id),
  round_no INTEGER NOT NULL,
  dealer INTEGER,
  bidder_seat INTEGER NOT NULL,
  bid INTEGER NOT NULL,
  trump INTEGER NOT NULL,
  made INTEGER NOT NULL,
  forced INTEGER NOT NULL DEFAULT 0,
  meld0 INTEGER, meld1 INTEGER,
  cards0 INTEGER, cards1 INTEGER,
  gained0 INTEGER, gained1 INTEGER,
  PRIMARY KEY (game_id, round_no)
);
CREATE INDEX IF NOT EXISTS gp_user ON game_players(user_id);
