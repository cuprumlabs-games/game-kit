# Changelog

## 1.6.0 (2026-12-22)
- `game-kit/review` (`createReview`): prośba o ocenę systemowym oknem Google Play In-App Review (`@capacitor-community/in-app-review`) po pozytywnym momencie: progi `minDays: 3`, `minMoments: 5`, `intervalDays: 30`, `maxAsks: 3`, blokada w trakcie rozgrywki i przy otwartym oknie game-kit; web/brak wtyczki/offline = no-op. Stan w `save.data.review` (nowe pole w `KIT_DEFAULTS`). Zgłoszenie #7 zakładało `1.3.0`, numer był już zajęty.
- `createUI`: `ui.isBusy()`, `ui.openStorePage()`, eksport `buildStoreUrls(appId)`, wiersz „Oceń grę” w ustawieniach przy `game.appId` (`market://` z fallbackiem na `https://play.google.com`), opcja `rate: false`.
- Teksty PL/EN: `settings.rate`, `review.rate` (etykieta dostępności przycisku).

## 1.5.0 (2026-12-19)
- `game-kit/ui`: wspólny samouczek z podświetleniem: `createCoachMark()` i `showTutorial(steps)` (wycięcie z `updateRect`, blokada dotyku poza celem, dłoń SVG, dymek omijający `avoidRects`, „Pomiń” zawsze zamyka), `ui.createCoachMark` / `ui.showTutorial`, flaga `tutorialDone` w `KIT_DEFAULTS`.

## 1.4.0 (2026-12-17)

W pełni wstecznie zgodne wydanie zbierające wspólne usprawnienia zgłoszone przez gry:

- **`src/rng.js` (`game-kit/rng` oraz eksport główny `game-kit`)**: deterministyczny generator `mulberry32(seed)`, niemutujące `shuffle(arr, rnd)` oraz `pick(arr, rnd)` (zgodne z Pourly/Wordrift/Pasjans), a także `hashSeed(...parts)` (FNV-1a z separatorem `0x2c`, zgodny z Pourly) oraz `hashSeedXor(...parts)` (FNV-1a z `h ^= 0x9e3779b9` po każdym argumencie i bez mnożenia, zgodny 1:1 z Wordrift — migracja nie zmienia ziaren).
- **`createUI` (`src/ui.js`)**:
  - `ads` i `store` mogą być `null` (`showSettings` bezpiecznie pomija `ads.isMock`, `showShop` nie zakłada obecności `ads`/`store`).
  - `showHome`: nowe opcje `showShop: false`, `playLabel` oraz `subline` (zastępuje linię „Rekord”).
  - Sklep: `showShop({ tab })` otwiera wskazaną zakładkę; `ui.shop.addTab({ id, label, render })` pozwala dodawać własne zakładki (np. „Śruby” w Screwtopii). `close` przekazywany do `render` wywołuje też `onClose`; przy braku zakładek sklep pokazuje komunikat `shop.empty`.
  - `toast(msg, position | { position })`: opcjonalna pozycja `'top'` / `'bottom'` (domyślnie `'bottom'` jak dotychczas).
- **Wygląd i układ (`src/styles.css`)**:
  - Przewijana zawartość sklepu (`.card.shop .shop-body`) z przyciskiem „Zamknij” zawsze na ekranie.
  - Zmienne CSS sklepu `--card-soft`, `--tab-on`, `--tab-text` z domyślnymi wartościami równymi dotychczasowemu wyglądowi.
  - Minimalny rozmiar dotyku 48 px dla `.icon-btn`, `.btn.mini`, `.btn.ghost`, `.tab`.
- **Efekty (`src/fx.js`)**:
  - `fx.flash(..., { shape: 'circle' })` dla okrągłej miękkiej poświaty (zachowany dotychczasowy parametr `delay`).
  - Domyślny limit rozmiaru odłamków w `fx.burst()` (`maxSize = 16`).

## 1.2.1 (2026-12-12)

- Wstrzykiwanie `__APP_VERSION__` w `tools/build.js` oraz użycie jako domyślnej wersji w oknie zgłoszenia błędu (`ui.showBugReport`).

## 1.2.0 (2026-12-08)

- `game-kit/update` (`createUpdater`): okno „Dostępna nowa wersja” (Google Play In-App Updates, tryb *flexible*).
- `ui.showBugReport`: formularz zgłoszenia błędu przez `mailto:` w ustawieniach.
- `game-kit/telemetry` (`createTelemetry`): kolejka offline zdarzeń i błędów JS.

## 1.0.0 (2026-11-29)

- Pierwsze wydanie wspólnych modułów: `save`, `i18n`, `strings`, `ads`, `iap`, `ui`, `audio`, `fx`, `gfx`, `styles.css`, `tools/build.js`.
