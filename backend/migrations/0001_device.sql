CREATE TABLE IF NOT EXISTS form_device (
  id INTEGER PRIMARY KEY CHECK(id=1),
  subscription TEXT NOT NULL,
  timezone TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  last_test INTEGER NOT NULL DEFAULT 0
);
