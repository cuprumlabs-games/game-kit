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
- [x] 1.11.0 – wyświetlanie bez ramki (edge-to-edge, Android 15+) i bezpieczne marginesy (zgłoszenie #31)

## #31 Android 15: edge-to-edge i bezpieczne marginesy — [x] zrobione (1.11.0, 2026-12-23)
Wersja 1.11.0, bo 1.9.1, 1.9.2 i 1.10.0 zajmują otwarte PR-y #27, #29 i #30.

Zrobione:
- Przegląd API (źródła Capacitor 8.6.3 i `@capacitor-community/admob` 8.5.1 w `node_modules` Hexpile, MainActivity Snapbloka/Hexpile/Pourly, `AgeSignalsPlugin.java`). Capacitor i nasz kod nie wywołują `setStatusBarColor`, `setNavigationBarColor` ani trybu wcięcia. `SystemBars` w Capacitorze 8 obsługuje `WindowInsetsCompat` sam (przekazuje `env()` albo dodaje padding, wstrzykuje `--safe-area-inset-*`), więc osobny mostek w Javie nie był potrzebny. Pozostałe wywołania są w Google Mobile Ads, Unity Ads, `core-splashscreen` i `androidx.activity.EdgeToEdge` (API < 35), co opisuje tabela w `docs/EDGE-TO-EDGE.md`.
- CSS: `--cl-inset-*` (`max(env(), --safe-area-inset-*)`), aliasy `--safe-*` ze wszystkich czterech stron. HUD, nakładki, toasty i atrapa reklamy uwzględniają lewą i prawą stronę. `game-kit/insets` (`readSafeInsets`, `setSafeInsets`…). Dymek samouczka omija paski.
- `tools/install-edge-to-edge.mjs`: `EdgeToEdge.enable` (przezroczyste paski, jasne ikony), `androidx.activity`, czyszczenie `styles.xml`, `windowBackground` w kolorze gry, `appCategory="game"`, `SystemBars.style = "DARK"`, `viewport-fit=cover`. Sprawdzony na kopii projektu Hexpile (diff zgodny z oczekiwaniem). `build.js` ostrzega bez `viewport-fit=cover`.
- Zrzuty `docs/screens/` (12 scen: gesty + punch-hole, 3 przyciski + notch, poziomo z wcięciem) z automatyczną kontrolą: nic klikalnego nie wchodzi pod paski. **Symulacja w Chromium, nie emulator**: tu nie ma Android SDK, Javy ani KVM.
- `npm test`: 153 ok, 1 pominięty (kompilacja Javy bez JDK). Nowe testy w `tests/edgeToEdge.test.js` i `tests/tutorial.test.js`.

Co trzeba zmienić w grach (osobne zadania):
1. Podbić game-kit do commita z 1.11.0, uruchomić `node node_modules/game-kit/tools/install-edge-to-edge.mjs`, przejrzeć diff, `npm run build && npx cap sync android`. Bez instalatora brakuje m.in. `SystemBars.style = "DARK"`: dziś w jasnym motywie telefonu ikony paska stanu są ciemne na ciemnej grze.
2. Własny CSS gier: `var(--safe-*)` zamiast `env()`, dopisać lewą i prawą stronę tam, gdzie elementy są przypięte do boków (Hexpile `src/styles.css` linie 5, 158, 384, 398; Pourly `.p-top`, `.p-bottom`, `.p-hint`, sonda `.p-safe-probe` → `readSafeInsets()`; Snapblok ma własną kopię starego CSS bez game-kit).
3. Układ planszy na canvasie liczyć z `readSafeInsets()` przy `resize`.
4. Duże ekrany (Android 16, `targetSdk 36` mają już Snapblok, Hexpile i Pourly): `appCategory="game"` (instalator) zostawia grom blokadę orientacji. Mimo to sprawdzić tablet/składak w poziomie, bo Play Console dalej pokazuje zalecenie (dla gier tylko informacyjne). Pourly ma `resizeableActivity="true"` i nie ma blokady orientacji, więc tam układ poziomy musi działać.
5. Zrzuty z emulatora API 35 (gesty, 3 przyciski, wycięcie punch-hole / wysokie) przy pierwszej grze. Zrobić je w CI albo na komputerze z Android SDK. Kryterium akceptacji z #31 („zrzuty z emulatora”) jest spełnione tylko symulacją, patrz wyżej.
6. Po wydaniu: w Play Console sprawdzić, czy zalecenia „Wyświetlanie bez ramki” i „Wycofane API” wskazują już tylko klasy bibliotek z tabeli w `docs/EDGE-TO-EDGE.md`.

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
