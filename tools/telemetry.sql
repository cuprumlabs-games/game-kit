-- Cuprum Labs Games: schemat bazy Postgres dla telemetrii (workflow tools/n8n-telemetry.json)

CREATE TABLE IF NOT EXISTS cl_events (
  id BIGSERIAL PRIMARY KEY,
  ts TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  game TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '',
  install TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'web',
  name TEXT NOT NULL,
  props JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_ts
  ON cl_events (game, ts DESC);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_name_ts
  ON cl_events (game, name, ts DESC);

CREATE INDEX IF NOT EXISTS idx_cl_events_game_install
  ON cl_events (game, install);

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

-- 1.9.1: deduplikacja innych alertów Telegram: jeden alert na (game, version, kind),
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
