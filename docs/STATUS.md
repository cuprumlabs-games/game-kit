# Status game-kit

- [x] 1.0.0 – wspólne moduły (save, i18n, ads, iap, ui, audio, fx, gfx, build)
- [x] 1.2.0 – In-App Updates, zgłaszanie błędów, telemetria
- [x] 1.4.0 – rng, elastyczny `createUI`, sklep z zakładkami
- [x] 1.5.0 – samouczek z podświetleniem
- [x] 1.6.0 – „Inne gry Cuprum Labs” (crosspromo, #13)
- [x] 1.7.0 – prośba o ocenę w Sklepie Play (In-App Review, zgłoszenie #7)
- [x] 1.8.0 – Play Age Signals (Brazylia, ECA Digital, zgłoszenie #18)
- [x] 1.8.1 – okno wieku dopiero przed zakupem, bez atrap reklam i sklepu na urządzeniu
- [x] 1.9.0 – języki niemiecki, hiszpański i portugalski (Brazylia) (zgłoszenie #23)
- [x] 1.9.1 – status reklam w zgłoszeniu błędu przez wrappery gier (#33)
- [x] 1.9.2 – telemetria: wariant A (identyfikator sesji tylko w pamięci) i retencja 90 dni (zgłoszenie #26)
- [x] 1.9.3 – stan reklam w telemetrii (`ads_state`) i alert Telegram, gdy reklamy nie działają (zgłoszenie #24)
- [x] 1.10.0 – wspólny test reklam na emulatorze `release-smoke` (zgłoszenie #25)
- [x] 1.11.0 – wyświetlanie bez ramki (edge-to-edge, Android 15+) i bezpieczne marginesy (zgłoszenie #31)
- [x] 1.11.1 – `install-edge-to-edge --style light|dark|auto`: ciemne ikony pasków dla jasnych gier (zgłoszenie #34)
- [x] 1.12.0 – osiągnięcia (#36, 2026-12-30)

## #36 Osiągnięcia – zrobione w game-kit

Dodano liczniki, progi, migrację zapisów, nagrody z opcjonalną reklamą, UI, telemetrię i testy. README zawiera 16 przykładowych definicji. Pozostało podpięcie modułu i testy na urządzeniach w osobnych zadaniach dla gier.

## #34 install-edge-to-edge: jasne gry (ciemne ikony pasków) — [x] zrobione (1.11.1, 2026-12-24)

Zrobione:
- `tools/install-edge-to-edge.mjs`: opcja `--style light|dark|auto` (domyślnie `auto`: luma Rec. 601 koloru `--bg` / `android.backgroundColor` > 0.5 → `light`). `light` wpisuje `SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)` (pasek stanu) i `SystemBarStyle.light(Color.TRANSPARENT, 0x801b1b1b)` (nawigacja) oraz `SystemBars.style = "LIGHT"`. Ponowne uruchomienie z innym stylem podmienia wywołanie w miejscu, bez dublowania; nietypowe lub podwójne wywołania tylko z ostrzeżeniem.
- Testy: Pixgrid `#f6f2ea` → light, Snapblok `#0d0a24` → dark, przełączanie light ↔ dark w `MainActivity` i `capacitor.config.json`, idempotencja, `parseArgs --style`. `npm test`: 206 ok, 1 pominięty (kompilacja Javy bez JDK).
- README, `docs/EDGE-TO-EDGE.md` (tabela stylów), CHANGELOG, wersja 1.11.1.

Zostało (osobne zadania w grach): podbić game-kit w Pixgrid i Screwtopii, uruchomić instalator (tryb `auto` albo `--style light`), przejrzeć diff i sprawdzić ikony na emulatorze w jasnym i ciemnym motywie telefonu. Kompilacja `0x801b1b1b` w Javie niesprawdzona tu (brak JDK), to poprawny literał `int`.

## #31 Android 15: edge-to-edge i bezpieczne marginesy — [x] zrobione (1.11.0, 2026-12-23)

Zrobione:
- Przegląd API (źródła Capacitor 8.6.3 i `@capacitor-community/admob` 8.5.1 w `node_modules` Hexpile, MainActivity Snapbloka/Hexpile/Pourly, `AgeSignalsPlugin.java`). Capacitor i nasz kod nie wywołują `setStatusBarColor`, `setNavigationBarColor` ani trybu wcięcia. `SystemBars` w Capacitorze 8 obsługuje `WindowInsetsCompat` sam (przekazuje `env()` albo dodaje padding, wstrzykuje `--safe-area-inset-*`), więc osobny mostek w Javie nie był potrzebny. Pozostałe wywołania są w Google Mobile Ads, Unity Ads, `core-splashscreen` i `androidx.activity.EdgeToEdge` (API < 35), co opisuje tabela w `docs/EDGE-TO-EDGE.md`.
- CSS: `--cl-inset-*` (`max(env(), --safe-area-inset-*)`), aliasy `--safe-*` ze wszystkich czterech stron. HUD (w tym wyśrodkowanie `.hud-center`), nakładki, toasty, dymek samouczka (`.gk-coach-bubble`) i atrapa reklamy uwzględniają lewą i prawą stronę. `game-kit/insets` (`readSafeInsets`, `setSafeInsets`…). Dymek samouczka omija paski.
- `tools/install-edge-to-edge.mjs`: `EdgeToEdge.enable` (przezroczyste paski, jasne ikony), `androidx.activity`, czyszczenie `styles.xml` (także `values-v*`/`values-night`), `windowBackground` w kolorze gry (konwersja `#rrggbbaa` → `#aarrggbb` w XML), `appCategory="game"`, `SystemBars.style = "DARK"`, `viewport-fit=cover`. Sprawdzony na kopii projektu Hexpile (diff zgodny z oczekiwaniem). `build.js` ostrzega bez `viewport-fit=cover`.
- Zrzuty `docs/screens/` (12 scen: gesty + punch-hole, 3 przyciski + notch, poziomo z wcięciem) z automatyczną kontrolą: nic klikalnego nie wchodzi pod paski. **Symulacja w Chromium, nie emulator**: tu nie ma Android SDK, Javy ani KVM.
- Poprawki po przeglądzie PR #32: scalony `main` (1.10.0), szerokość `.gk-coach-bubble` i wyśrodkowanie `.hud-center` z bezpiecznymi marginesami, brzegowe przypadki `setSafeInsets(null)` / `NaN` i `name=viewport` bez cudzysłowów w `src/insets.js`, warianty `values-*/styles.xml`, konwersja 8-znakowego hex i `--bg=...` w `install-edge-to-edge.mjs`, leniwy `require` Playwrighta w `screens-edge-to-edge.mjs`. `npm test`: 201 ok, 1 pominięty (kompilacja Javy bez JDK). Wersja **1.11.0**.

Co trzeba zmienić w grach (osobne zadania):
1. Podbić game-kit do commita z 1.11.0, uruchomić `node node_modules/game-kit/tools/install-edge-to-edge.mjs`, przejrzeć diff, `npm run build && npx cap sync android`. Bez instalatora brakuje m.in. `SystemBars.style = "DARK"`: dziś w jasnym motywie telefonu ikony paska stanu są ciemne na ciemnej grze.
2. Własny CSS gier: `var(--safe-*)` zamiast `env()`, dopisać lewą i prawą stronę tam, gdzie elementy są przypięte do boków (Hexpile `src/styles.css` linie 5, 158, 384, 398; Pourly `.p-top`, `.p-bottom`, `.p-hint`, sonda `.p-safe-probe` → `readSafeInsets()`; Snapblok ma własną kopię starego CSS bez game-kit).
3. Układ planszy na canvasie liczyć z `readSafeInsets()` przy `resize`.
4. Duże ekrany (Android 16, `targetSdk 36` mają już Snapblok, Hexpile i Pourly): `appCategory="game"` (instalator) zostawia grom blokadę orientacji. Mimo to sprawdzić tablet/składak w poziomie, bo Play Console dalej pokazuje zalecenie (dla gier tylko informacyjne). Pourly ma `resizeableActivity="true"` i nie ma blokady orientacji, więc tam układ poziomy musi działać.
5. Zrzuty z emulatora API 35 (gesty, 3 przyciski, wycięcie punch-hole / wysokie) przy pierwszej grze. Zrobić je w CI albo na komputerze z Android SDK. Kryterium akceptacji z #31 („zrzuty z emulatora”) jest spełnione tylko symulacją, patrz wyżej.
6. Po wydaniu: w Play Console sprawdzić, czy zalecenia „Wyświetlanie bez ramki” i „Wycofane API” wskazują już tylko klasy bibliotek z tabeli w `docs/EDGE-TO-EDGE.md`.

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

## #24 Stan reklam w telemetrii i alert, gdy reklamy w sklepie nie działają — [x] zrobione (1.9.3, 2026-12-23)

Zrobione:
- `createAds({ telemetry })`: po każdym `init()` zdarzenie `ads_state` `{ status }` (= `ads.status`), pierwszy stan w sesji i potem tylko zmiany, maks. 5 na sesję. Błąd albo wyłączona telemetria nie psują reklam.
- `tools/n8n-telemetry.json`: gałąź `IF Ads Not Working` → `Insert New Ads Alert` (`cl_seen_alerts`, `ON CONFLICT DO NOTHING`) → `Telegram Ads Alert` przy pierwszym `unavailable…`/`demo` dla gry + wersji. Statystyki: `ads_state_7d` na grę i wersję.
- `tools/telemetry.sql`: tabela `cl_seen_alerts` i indeks `idx_cl_events_ads_state` (`IF NOT EXISTS`, plik można uruchomić na istniejącej bazie).
- Testy: `tests/adsTelemetry.test.js` (wysyłka, brak duplikatów, limit, wyłączona telemetria), `tests/n8nWorkflow.test.js` (spójność workflow, flaga alertu w węźle Code, zapytanie statystyk). README i CHANGELOG.
- Wersja **1.9.1**: 1.9.0 zostawione dla zadania z językami (w chwili pracy `main` = 1.8.2). Przed scaleniem sprawdzić, czy numer nadal jest wolny.

### 2026-12-23: poprawki po przeglądzie (PR #27)
- Scalony `main` (1.9.0, języki). Wersja zostaje **1.9.1** (1.9.2 zajmuje PR #29, telemetria wariant A).
- Alert reklam tylko z buildów natywnych: `isAdsAlert` wymaga `platform !== 'web'`, więc `demo` z przeglądarki nie zajmuje wpisu w `cl_seen_alerts` i nie wycisza późniejszego alertu z Androida. Test: `web`/brak platformy + `demo` → brak alertu, `ios` → alert.
- `Insert New Ads Alert` ma jawne `alwaysOutputData: false` (duplikat nie uruchomi Telegrama).
- `ads_state_7d`: wersje sortowane po ostatnim zdarzeniu wersji (`version_last_seen`), nie po tekście (`'1.9.1'` > `'1.10.0'`). Dwa poziomy podzapytań, bo Postgres nie pozwala zagnieżdżać funkcji okna.
- Sprawdzone na PGlite (Postgres w WASM): `telemetry.sql` uruchomiony dwa razy, `Query Stats` zwraca 1.10.0 przed 1.9.1 i pomija dane starsze niż 7 dni, `Insert New Ads Alert` zwraca wiersz tylko za pierwszym razem.

Zostało:
- Na prawdziwym serwerze: uruchomić `tools/telemetry.sql`, zaimportować workflow na nowo, wysłać próbne `ads_state` `demo` i sprawdzić alert oraz `cl-telemetry-stats`.
- W grach: po zatwierdzeniu telemetrii (`TELEMETRY_APPROVED = true`) przekazać `telemetry` do `createAds`.
- Przy scalaniu z PR #29: objąć retencją 90 dni także `cl_seen_alerts` i przenieść `ads_state_7d` na liczenie sesji zamiast `install`.
- Uwaga: przejściowe `unavailable` przy starcie (np. wtyczka gotowa dopiero później) też da jeden alert na wersję.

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
- Przy scalaniu: numer zmieniony na **1.9.3** (1.9.1 = fallback statusu reklam, 1.9.2 = telemetria wariant A). `ads_state_7d` liczy `sessions` zamiast `installs`.
