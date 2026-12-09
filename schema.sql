CREATE TABLE accounts (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
  token TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_expiry ON sessions(expires);
--> statement-breakpoint
CREATE TABLE auth_attempts (
  bucket TEXT PRIMARY KEY NOT NULL,
  expires INTEGER NOT NULL,
  count INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE dishes (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  meal TEXT NOT NULL CHECK (meal IN ('breakfast','lunch','dinner')),
  ingredients TEXT NOT NULL,
  UNIQUE (account_id, id)
);
--> statement-breakpoint
CREATE TABLE menu (
  account_id TEXT NOT NULL,
  day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
  meal TEXT NOT NULL CHECK (meal IN ('breakfast','lunch','dinner')),
  dish_id TEXT NOT NULL,
  PRIMARY KEY (account_id, day, meal),
  FOREIGN KEY (account_id, dish_id) REFERENCES dishes(account_id, id) ON DELETE CASCADE
);
