CREATE TABLE form_schedule (
  device_id INTEGER PRIMARY KEY REFERENCES form_device(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  revision INTEGER NOT NULL
);

CREATE TABLE form_delivery (
  id TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('claimed', 'retry', 'done')),
  retry_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX form_delivery_expiry ON form_delivery(expires_at);
