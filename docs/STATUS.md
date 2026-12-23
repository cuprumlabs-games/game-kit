# Status game-kit

- [x] 1.0.0 – wspólne moduły (save, i18n, ads, iap, ui, audio, fx, gfx, build)
- [x] 1.2.0 – In-App Updates, zgłaszanie błędów, telemetria
- [x] 1.4.0 – rng, elastyczny `createUI`, sklep z zakładkami
- [x] 1.5.0 – samouczek z podświetleniem
- [x] 1.6.0 – „Inne gry Cuprum Labs” (crosspromo, #13)
- [x] 1.7.0 – prośba o ocenę w Sklepie Play (In-App Review, zgłoszenie #7)
- [x] 1.8.0 – Play Age Signals (Brazylia, ECA Digital, zgłoszenie #18)
- [x] 1.8.1 – okno wieku dopiero przed zakupem, bez atrap reklam i sklepu na urządzeniu
- [x] 1.10.0 – wspólny test reklam na emulatorze `release-smoke` (zgłoszenie #25)

## #25 Wspólny test reklam na emulatorze (release-smoke) — [x] zrobione (1.10.0, 2026-12-23)

Zrobione:
- `game-kit/smoke`: `smokeReport({ ads })` wypisuje do logcat `CL_SMOKE ads=<ads.status>`, ale tylko w buildzie `CL_SMOKE=1` (`__CL_SMOKE__` z `tools/build.js`; odmowa przy `ADS_TESTING=false`). W innych buildach to no-op.
- `tools/smoke-prepare.mjs` włącza `loggingBehavior: production` w kopii configu Capacitora po `cap sync`. Bez tego `console.log` nie trafia do logcat w buildzie release (sprawdzone w źródłach Capacitora: `CapConfig`, `Logger`).
- `tools/android-smoke.sh` na bazie Hexpile i Pourly: stabilne GMS, jedno ponowienie przy `dying proc`, ANR innych aplikacji tylko jako ostrzeżenie, a do tego wymagany wiersz `CL_SMOKE ads=admob` lub `admob, consent: …`.
- `ci/release-smoke.yml` (`workflow_dispatch` + `v*`, 75 min, zwolnienie dysku, ponowienie bootu emulatora). README: sekcja „Test reklam na emulatorze”, krok po kroku dla gier.
- Testy: `tests/androidSmoke.test.js` (15 scenariuszy z podstawionym `adb`: sukces, zgoda, `demo`, `unavailable`, brak wiersza, ANR launchera, ANR gry, okno błędu, crash, `dying proc` raz i dwa razy, śmierć procesu, spóźniony wiersz) i `tests/smoke.test.js`.
- Wersja 1.10.0 (1.9.0 i 1.9.1 są zajęte przez otwarte PR-y #28 i #27).

Zostało:
- Skryptu nie uruchomiono na prawdziwym emulatorze (tu nie ma Android SDK). Pierwsze wdrożenie w grze (np. Pourly, który używa `game-kit/tools/build.js`) to sprawdzi: Actions → „Release smoke” → Run workflow.
- Wdrożenie w 10 grach to osobne zadania (README → „Wdrożenie w grze”): podbicie game-kit, `smokeReport({ ads })`, workflow, usunięcie starego `release-smoke` z Hexpile i Pourly.

## #18 Play Age Signals (Brazylia, ECA Digital): moduł wieku i blokada zakupów dla nieletnich — [x] zrobione (1.8.0, 2026-12-23)

### 2026-12-23: poprawki po przeglądzie (PR #20), wydanie 1.8.0
Zrobione:
- Scalony `main` (1.6.0, crosspromo). Wersja **1.8.0**, bo 1.7.0 jest zarezerwowane dla In-App Review (PR #19).
- Polityka wieku działa bez `init()`: `trackAgePolicy` w `src/age.js`, używane w `iap.js` i `ads.js`. Gotowy sygnał działa od razu, obietnica zaraz po rozwiązaniu. Nowe `store.ageReady` / `ads.ageReady`. Testy obu przypadków.
- `toInt`: `boolean` i puste napisy nie dają już wieku 0 (`0-12`). Instalator podbija starszą wersję `age-signals` w `build.gradle`. Przykład woła `ads.init()` i `store.init()`.
- Kompilacja Javy: `tests/nativeJava.test.js` kompiluje `AgeSignalsPlugin.java` z atrapami (`tests/fixtures/java-stubs`), gdy jest `javac`, a z `AGE_SIGNALS_CLASSPATH` z prawdziwymi klasami. Tu ręcznie sprawdzone z JDK 21 i prawdziwymi `age-signals-0.0.6`, `play-services-tasks-18.2.0`, `play-services-basement-18.9.0` (Capacitor i Android jako atrapy): kompiluje się. W `npm test` bez JDK ten test jest pominięty.

Zostało:
- **Przy wdrożeniu do pierwszej gry**: po `install-age-signals.mjs` sprawdzić, że CI gry (`./gradlew assembleDebug`) kompiluje plugin z prawdziwym Capacitorem, a potem test na urządzeniu (niżej).

### 2026-12-22: pierwsza wersja
Zrobione:
- `src/age.js` (`game-kit/age`): `getAgeSignal()` → `{ status, range, supervised }`, czysta logika `normalizeAgeSignal` / `rangeFromBounds` / `agePolicy` z testami (`tests/age.test.js`: brak sygnału, 18+, 13-15, 0-12, konto nadzorowane, błąd API, odrzucenie, timeout).
- Natywny plugin Capacitor `native/android/AgeSignalsPlugin.java` (API z `age-signals:0.0.6`, sprawdzone w klasach biblioteki) i instalator `tools/install-age-signals.mjs` (zależność, minSdk 24, rejestracja w `MainActivity`) z testami na przykładowym folderze `android/`.
- Polityka: zakupy zablokowane („Niedostępne”), reklamy z nagrodą zostają, `npa` + `tagForChildDirectedTreatment`/`tagForUnderAgeOfConsent` w AdMob. Działa w każdym kraju, z którego przyjdzie sygnał.
- README, CHANGELOG (1.6.0), `docs/AGE-SIGNALS.md`, przykład `examples/minimal`.

Zostało (poza tym zadaniem):
- Wdrożenie w grach: podbicie game-kit, `install-age-signals.mjs`, `age` w `createAds`/`createStore`, build CI.
- Test na prawdziwym urządzeniu z kontem testera licencji (wersja z Play, testy wewnętrzne). Pluginu Java nie skompilowano tutaj, bo w tym środowisku nie ma Android SDK. Pierwszy build gry w CI to sprawdzi.
- Po wydaniu nowej wersji biblioteki `age-signals` sprawdzić API i podbić `AGE_SIGNALS_VERSION` w instalatorze.

## Notatki

### 2026-12-23 – #7 poprawki po przeglądzie, wydanie 1.7.0
Zrobione: scalony `main` z crosspromo (1.6.0), konflikty w `ui.js`, `strings.js`, `index.js`, README, CHANGELOG i przykładzie rozwiązane; wersja 1.7.0. `ui.openStorePage()` korzysta z `openStoreUrl` z `crosspromo.js` (jedna implementacja), a jedno `buildStoreUrls` (w crosspromo) zwraca `null` dla niepoprawnego `appId`. Po porażce natywnego openera dla obu adresów `openStoreUrl` zwraca `false` i nie ustawia `location.href = market://`. „Oceń grę” tylko gdy `buildStoreUrls(game.appId)` zwraca adresy. Przykład woła `maybeAsk` po rundzie z `isPlaying`. Nowe testy: porażka openera, zły `appId`, `isBusy()` z coach markiem i samouczkiem.

Zostało: jak niżej (wpięcie w gry, sprawdzenie na instalacji ze Sklepu Play), w grach podbić game-kit do commita z 1.7.0.

### 2026-12-22 – #7 In-App Review (pierwsza wersja PR)
Zrobione: moduł `game-kit/review` (`createReview({ save, ui, plugin, now, isPlaying })`, `maybeAsk({ reason })`) na `@capacitor-community/in-app-review`, z progami 3 dni / 5 pozytywnych momentów / 30 dni odstępu / maks. 3 prośby (wszystkie jako opcje), bez pytania w trakcie gry i nad oknami game-kit (`ui.isBusy()`); web, brak wtyczki i offline to ciche no-op. Wiersz „Oceń grę” w Ustawieniach (`game.appId`, `market://` z fallbackiem na https), teksty PL/EN, testy `tests/review.test.js`, README z instrukcją sprawdzenia na telefonie. Wydanie jako 1.6.0 zamiast 1.3.0 z treści zgłoszenia, bo 1.3–1.5 już istniały.

Zostało: wpiąć `createReview` w gry (po wygranym poziomie / nowym rekordzie, `npm i @capacitor-community/in-app-review`, `game.appId` w `createUI`), podbić w nich zależność game-kit do commita z 1.6.0 i sprawdzić okno na instalacji ze Sklepu Play (test wewnętrzny / Internal app sharing).
