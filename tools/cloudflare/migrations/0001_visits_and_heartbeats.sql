-- Visitors: page views per minute, split into humans and bots, plus running totals and the bots seen by name.
CREATE TABLE visit_minutes (
  minute INTEGER NOT NULL, -- Unix time in minutes
  kind TEXT NOT NULL CHECK (kind IN ('human', 'bot')),
  count INTEGER NOT NULL,
  PRIMARY KEY (minute, kind)
) WITHOUT ROWID;

CREATE TABLE visit_totals (
  kind TEXT PRIMARY KEY CHECK (kind IN ('human', 'bot')),
  count INTEGER NOT NULL,
  since INTEGER NOT NULL -- Unix time in ms of the first visit counted
);

CREATE TABLE bots (
  agent TEXT PRIMARY KEY, -- a short name taken from the user agent, such as Googlebot or curl/8.11
  visits INTEGER NOT NULL,
  last_seen INTEGER NOT NULL -- Unix time in ms
);
CREATE INDEX bots_last_seen ON bots (last_seen);

-- Heartbeats: one check of each system per minute, from the gateway's Cron Trigger.
CREATE TABLE heartbeats (
  system TEXT NOT NULL, -- the path checked, such as /designs/
  time INTEGER NOT NULL, -- Unix time in minutes of the scheduled check
  up INTEGER NOT NULL, -- 1 when the system answered below 500
  status INTEGER, -- HTTP status, or NULL when the check failed or timed out
  ms INTEGER NOT NULL, -- time to the response headers
  PRIMARY KEY (system, time)
) WITHOUT ROWID;
CREATE INDEX heartbeats_time ON heartbeats (time);
