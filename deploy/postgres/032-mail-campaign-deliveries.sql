CREATE TABLE IF NOT EXISTS mail_campaign_deliveries (
  campaign_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  template_id INTEGER NOT NULL CHECK (template_id > 0),
  subject TEXT NOT NULL,
  template_data JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'accepted', 'failed', 'unknown', 'skipped')),
  message_id TEXT,
  request_id TEXT,
  error_code TEXT,
  error_message TEXT,
  send_status INTEGER,
  deliver_status INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempted_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  delivery_checked_at TIMESTAMPTZ,
  PRIMARY KEY (campaign_key, user_id)
);
CREATE INDEX IF NOT EXISTS mail_campaign_deliveries_status_idx
  ON mail_campaign_deliveries (campaign_key, status, created_at);
