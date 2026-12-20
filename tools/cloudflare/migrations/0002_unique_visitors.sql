-- Unique visitors. Each day (UTC) gets a random salt; a visitor is the SHA-256 of that salt with their IP address and
-- user agent, cut to 16 hex digits. The salt is deleted once its day is over, so a stored id can't be traced back to
-- an address, and the same person gets a new id each day. The hourly prune deletes it within an hour of the day ending.
CREATE TABLE visit_salts (
  day INTEGER PRIMARY KEY, -- Unix time in days
  salt TEXT NOT NULL
);

CREATE TABLE visitors (
  day INTEGER NOT NULL, -- Unix time in days, the salt's day
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'bot')), -- as their first page view that day looked
  first_seen INTEGER NOT NULL, -- Unix time in ms
  last_seen INTEGER NOT NULL, -- Unix time in ms
  PRIMARY KEY (day, id)
) WITHOUT ROWID;
CREATE INDEX visitors_first_seen ON visitors (first_seen);
CREATE INDEX visitors_last_seen ON visitors (last_seen);
