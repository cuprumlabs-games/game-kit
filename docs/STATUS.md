# Status game-kit

- [x] 1.0.0 – wspólne moduły (save, i18n, ads, iap, ui, audio, fx, gfx, build)
- [x] 1.2.0 – In-App Updates, zgłaszanie błędów, telemetria
- [x] 1.4.0 – rng, elastyczny `createUI`, sklep z zakładkami
- [x] 1.5.0 – samouczek z podświetleniem
- [x] 1.6.0 – „Inne gry Cuprum Labs” (crosspromo, #13)
- [x] 1.7.0 – prośba o ocenę w Sklepie Play (In-App Review, zgłoszenie #7)

## Notatki

### 2026-12-23 – #7 poprawki po przeglądzie, wydanie 1.7.0
Zrobione: scalony `main` z crosspromo (1.6.0), konflikty w `ui.js`, `strings.js`, `index.js`, README, CHANGELOG i przykładzie rozwiązane; wersja 1.7.0. `ui.openStorePage()` korzysta z `openStoreUrl` z `crosspromo.js` (jedna implementacja), a jedno `buildStoreUrls` (w crosspromo) zwraca `null` dla niepoprawnego `appId`. Po porażce natywnego openera dla obu adresów `openStoreUrl` zwraca `false` i nie ustawia `location.href = market://`. „Oceń grę” tylko gdy `buildStoreUrls(game.appId)` zwraca adresy. Przykład woła `maybeAsk` po rundzie z `isPlaying`. Nowe testy: porażka openera, zły `appId`, `isBusy()` z coach markiem i samouczkiem.

Zostało: jak niżej (wpięcie w gry, sprawdzenie na instalacji ze Sklepu Play), w grach podbić game-kit do commita z 1.7.0.

### 2026-12-22 – #7 In-App Review (pierwsza wersja PR)
Zrobione: moduł `game-kit/review` (`createReview({ save, ui, plugin, now, isPlaying })`, `maybeAsk({ reason })`) na `@capacitor-community/in-app-review`, z progami 3 dni / 5 pozytywnych momentów / 30 dni odstępu / maks. 3 prośby (wszystkie jako opcje), bez pytania w trakcie gry i nad oknami game-kit (`ui.isBusy()`); web, brak wtyczki i offline to ciche no-op. Wiersz „Oceń grę” w Ustawieniach (`game.appId`, `market://` z fallbackiem na https), teksty PL/EN, testy `tests/review.test.js`, README z instrukcją sprawdzenia na telefonie. Wydanie jako 1.6.0 zamiast 1.3.0 z treści zgłoszenia, bo 1.3–1.5 już istniały.

Zostało: wpiąć `createReview` w gry (po wygranym poziomie / nowym rekordzie, `npm i @capacitor-community/in-app-review`, `game.appId` w `createUI`), podbić w nich zależność game-kit do commita z 1.6.0 i sprawdzić okno na instalacji ze Sklepu Play (test wewnętrzny / Internal app sharing).
