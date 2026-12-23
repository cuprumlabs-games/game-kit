# Status game-kit

- [x] 1.0.0 – wspólne moduły (save, i18n, ads, iap, ui, audio, fx, gfx, build)
- [x] 1.2.0 – In-App Updates, zgłaszanie błędów, telemetria
- [x] 1.4.0 – rng, elastyczny `createUI`, sklep z zakładkami
- [x] 1.5.0 – samouczek z podświetleniem
- [x] 1.6.0 – „Inne gry Cuprum Labs” (crosspromo, #13)
- [x] 1.7.0 – prośba o ocenę w Sklepie Play (In-App Review, zgłoszenie #7)
- [x] 1.8.0 – Play Age Signals (Brazylia, ECA Digital, zgłoszenie #18)
- [x] 1.8.1 – okno wieku dopiero przed zakupem, bez atrap reklam i sklepu na urządzeniu
- [x] 1.9.2 – telemetria: wariant A (identyfikator sesji tylko w pamięci) i retencja 90 dni (zgłoszenie #26)

## #26 Telemetria: wariant A (bez trwałego identyfikatora) i retencja 90 dni — [x] zrobione (1.9.2, 2026-12-23)

Zrobione:
- `src/telemetry.js`: pole `session` (UUID z `randomUUID`, tylko w pamięci, nowy na każdą instancję) zamiast `install`. Kolejka tylko w pamięci: zdarzenia z poprzedniej sesji są odrzucane, bo to prostsze niż zapisywanie `session` w każdym zdarzeniu. Przy starcie usuwane `cl.telemetry.install` i `cl.telemetry.<gra>.queue`.
- `tools/telemetry.sql`: kolumna `session` (`ADD COLUMN IF NOT EXISTS`), nowe indeksy. `tools/n8n-telemetry.json`: walidacja `session` (przejściowo też `install`), `stats` liczy sesje, retencja 90 dni (Schedule Trigger codziennie o 3:00 → `cl_events` po `ts`, `cl_seen_errors` po `first_seen`, jeśli kolumna istnieje), wyłączone zapisywanie danych wykonań (nagłówki z IP).
- Testy: `tests/telemetry.test.js` (brak identyfikatora w storage, nowy identyfikator na instancję, sprzątanie starego klucza i kolejki, błędy storage) i `tests/telemetryBackend.test.js` (struktura workflow, kod walidacji uruchamiany w node, gałąź retencji, idempotentność SQL). SQL i zapytania z workflow sprawdzone ręcznie na PGlite (Postgres w WASM): migracja starej bazy z `main` dwa razy, świeża baza dwa razy, insert, stats, retencja.
- README (sekcja dla polityki prywatności i formularza „Bezpieczeństwo danych”), CHANGELOG. Wersja **1.9.2**, bo 1.9.0 i 1.9.1 rezerwują PR #28 (#23) i #27 (#24).

Zostało:
- Konflikty przy scalaniu z PR #27 (#24) w `tools/n8n-telemetry.json`, `tools/telemetry.sql`, README i CHANGELOG. Po scaleniu objąć retencją także `cl_seen_alerts` z #24 i zamienić tam `installs` na sesje w `ads_state_7d`.
- Na serwerze: uruchomić ponownie `tools/telemetry.sql`, zaimportować workflow, **aktywować** go (bez tego harmonogram nie działa) i sprawdzić pierwsze wykonanie retencji. Workflow nie zaimportowano do prawdziwego n8n (brak instancji w tym środowisku).
- Po ok. 90 dniach od wydania gier z 1.9.2: usunąć akceptację `install` z webhooka i kolumnę `install`.
- Uzupełnić politykę prywatności i formularz „Bezpieczeństwo danych” w grach przy włączaniu telemetrii.
- [x] 1.9.0 – języki niemiecki, hiszpański i portugalski (Brazylia) (zgłoszenie #23)

## #23 Języki DE, ES, PT-BR — [x] zrobione (1.9.0, 2026-12-23)
Zrobione:
- `KIT_STRINGS` dla `de`, `es`, `pt` (wszystkie klucze z `en`, forma du / tú / você), dopisane brakujące `bug.mailAds` w PL/EN. Etykiety skrócone na wąskich przyciskach („Optionen”, „Ajustes”, „Repetir”, „Gesperrt”/„Bloqueado”, „Neustart”).
- `LANG_LABELS.pt` = „Português (Brasil)”. `detect()` przez nowe `matchLang()` (główny podtag, całe `navigator.languages`): `pt-PT` → `pt`, `es-*` → `es`. Ten sam mechanizm w etykietach maila, crosspromo i domyślnym „Pomiń” samouczka.
- `src/games.json`: opisy w DE/ES/PT (≤ 40 znaków), nazwy Pasjansa.
- `tests/i18n.test.js`: komplet kluczy i `{zmiennych}`, długość etykiet przycisków (≤ 130% `en`), `detect()`, mail, crosspromo. `npm test`: 138 ok, 1 pominięty (kompilacja Javy bez JDK).

Zostało (poza tym zadaniem):
- Słowniki `de`, `es`, `pt` w każdej grze i podbicie game-kit do commita z 1.9.0.
- Przejrzenie tłumaczeń przez osobę z natywnym językiem i sprawdzenie na telefonie, czy nic się nie zawija (szczególnie DE w sklepie: „Käufe wiederherstellen”).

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
