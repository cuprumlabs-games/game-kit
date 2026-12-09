# Changelog

## 1.3.0 (2026-12-09)
- **`game-kit/review`**: nowy moduł `createReview({ save, plugin, now, ... })` oparty o `@capacitor-community/in-app-review` (prośba po min. 3 dniach i 5 pozytywnych momentach, odstęp min. 30 dni, limit 3 próśb, blokada w trakcie rozgrywki i przy otwartym oknie, cichy no-op na web/offline/bez wtyczki, teksty PL/EN). Wtyczka przekazywana jawnie przez opcję `plugin`.
- **Ustawienia (`game-kit/ui`)**: opcjonalny przycisk **„Oceń grę”** dla `game.appId` z próbą `market://details?id=…` i fallbackiem na `https://play.google.com/store/apps/details?id=…` (także bez `AppLauncher`/`App`, bez fałszywego sukcesu gdy nic się nie otworzyło).
- **Wersja gry w „Zgłoś błąd” (`tools/build.js`, `game-kit/ui`)**: stała `__APP_VERSION__` (z `process.env.VERSION_NAME`, inaczej `version` z `package.json`), domyślna dla `game.version` w `createUI`, na Androidzie nadpisywana przez `App.getInfo().version` (`@capacitor/app`).
- **`game-kit/update` + `game-kit/ui`**: `ui.isHomeVisible()` i odkładanie okna aktualizacji, jeśli odpowiedź Play Store przyjdzie już po zamknięciu ekranu startowego (okno pokaże się dopiero przy następnym `ui.showHome`).

## 1.2.0 (2026-12-08)
- **`game-kit/update`**: okno „Dostępna nowa wersja” w trybie *flexible* (`@capawesome/capacitor-app-update`) oraz `autoCheck` na `ui.showHome`.
- **`game-kit/telemetry`**: moduł anonimowej telemetrii postępu i błędów JS + workflow n8n/Postgres.

## 1.1.0 (2026-12-08)
- **Zgłaszanie błędów (`game-kit/ui`)**: okno `ui.showBugReport` i przycisk „Zgłoś błąd” w Ustawieniach.

## 1.0.0 (2026-11-29)
- Pierwsze wydanie `game-kit`: `save`, `audio`, `fx`, `gfx`, `ads`, `iap`, `i18n`, `strings`, `ui`, `styles.css`, `tools/build.js`, `templates/android.yml`.
