// config/db.js
// Single database connection used across the whole app

const Database = require('better-sqlite3');
const path = require('path');
const { initDb, DB_PATH } = require('./initDb');

let _db = null;

function getDb() {
  if (!_db) {
    // Auto-initialize if database doesn't exist
    try {
      _db = new Database(DB_PATH);
      _db.pragma('journal_mode = WAL');
      _db.pragma('foreign_keys = ON');
    } catch (err) {
      console.log('🔧 Database not found. Initializing...');
      initDb();
      _db = new Database(DB_PATH);
      _db.pragma('journal_mode = WAL');
      _db.pragma('foreign_keys = ON');
    }
  }
  return _db;
}

module.exports = { getDb };
