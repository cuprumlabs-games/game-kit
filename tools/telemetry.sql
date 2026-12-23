-- Cuprum Labs Games: schemat bazy Postgres dla telemetrii (workflow tools/n8n-telemetry.json)
--
-- Plik jest idempotentny: można go uruchamiać wielokrotnie, także na istniejącej bazie
-- (same CREATE ... IF NOT EXISTS / ADD COLUMN IF NOT EXISTS / SET DEFAULT).
--
-- Od 1.9.2 (wariant A, zgłoszenie #26) klient wysyła losowy identyfikator SESJI (`session`,
-- nowy przy każdym uruchomieniu, tylko w pamięci) zamiast trwałego UUID instalacji.
-- Kolumna `install` zostaje na okres przejściowy dla starszych buildów (nowe wiersze: '').
-- Retencja: workflow n8n raz dziennie usuwa wiersze starsze niż 90 dni (gałąź „Daily Retention”).

CREATE TABLE IF NOT EXISTS cl_events (
  id BIGSERIAL PRIMARY KEY,
  ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  game TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  install TEXT NOT NULL DEFAULT '',
  session TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT 'web',
  name TEXT NOT NULL,
  props JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- Migracja baz sprzed 1.9.2 (tabela już istnieje, więc CREATE TABLE wyżej nic nie zmienia)
ALTER TABLE cl_events ADD COLUMN IF NOT EXISTS session TEXT NOT NULL DEFAULT '';
ALTER TABLE cl_events ALTER COLUMN install SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_cl_events_game_ts
  ON cl_events (game, ts DESC);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_name_ts
  ON cl_events (game, name, ts DESC);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_install
  ON cl_events (game, install);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_session
  ON cl_events (game, session);

-- Dla codziennego DELETE ... WHERE ts < now() - interval '90 days'
CREATE INDEX IF NOT EXISTS idx_cl_events_ts
  ON cl_events (ts);

CREATE INDEX IF NOT EXISTS idx_cl_events_error_hash
  ON cl_events (game, (props->>'hash'))
  WHERE name = 'error';

-- Tabela deduplikacji alertów Telegram: powiadomienie wysyłane tylko raz dla nowej pary (game, error_hash)
CREATE TABLE IF NOT EXISTS cl_seen_errors (
  game TEXT NOT NULL,
  error_hash TEXT NOT NULL,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  msg TEXT NOT NULL DEFAULT '',
  src TEXT NOT NULL DEFAULT '',
  line INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (game, error_hash)
);

CREATE INDEX IF NOT EXISTS idx_cl_seen_errors_first_seen
  ON cl_seen_errors (first_seen);

-- Retencja 90 dni (wykonuje ją workflow n8n codziennie; ręcznie to samo):
--   DELETE FROM cl_events WHERE ts < now() - interval '90 days';
--   DELETE FROM cl_seen_errors WHERE first_seen < now() - interval '90 days';

-- 1.9.3: deduplikacja innych alertów Telegram: jeden alert na (game, version, kind),
-- np. kind = 'ads_state' przy pierwszym stanie reklam "unavailable…" albo "demo" w danej wersji gry.
-- Migracja istniejącej bazy: wystarczy ponownie uruchomić ten plik (wszystko jest IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS cl_seen_alerts (
  game TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detail TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (game, version, kind)
);

CREATE INDEX IF NOT EXISTS idx_cl_events_ads_state
  ON cl_events (game, ts DESC)
  WHERE name = 'ads_state';
