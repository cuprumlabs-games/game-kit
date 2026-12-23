# Changelog

## 1.11.0 (2026-12-23)
- **Wyświetlanie bez ramki (Android 15+, zgłoszenie #31).** `styles.css`: nowe zmienne `--cl-inset-top/right/bottom/left` = `max(env(safe-area-inset-*), var(--safe-area-inset-*))`, czyli `env()` albo wartości, które Capacitor 8 `SystemBars` liczy z `WindowInsetsCompat` dla WebView < 140. `--safe-top/bottom` to teraz aliasy, doszły `--safe-left/right`. HUD (pauza, monety), nakładki (ekran startowy, sklep, ustawienia, pauza, koniec gry, zgłoszenie błędu, aktualizacja, „Nasze gry”), toasty i atrapa reklamy uwzględniają marginesy ze wszystkich czterech stron (wcięcie w poziomie, 3 przyciski z boku). Toast jest wyśrodkowany w bezpiecznym obszarze i skraca się wielokropkiem.
- **`game-kit/insets` (nowy, `src/insets.js`)**: `readSafeInsets()`, `setSafeInsets()`, `clearSafeInsets()`, `hasViewportFitCover()`, `patchViewportMeta()`, `INSET_VARS`. Eksport też z `game-kit`.
- **Samouczek**: dymek omija paski: domyślne `safeTop`/`safeBottom` = 12 px + margines, nowe `safeLeft`/`safeRight` w `computeBubblePosition`. Jawne `safeTop`/`safeBottom` działają jak dotąd.
- **`tools/install-edge-to-edge.mjs` (nowy)**: `EdgeToEdge.enable(this, SystemBarStyle.dark(TRANSPARENT), …)` w `MainActivity` po `super.onCreate`, zakomentowanie jednolinijkowych wywołań wycofanych API (`setStatusBarColor`, `setNavigationBarColor`, `layoutInDisplayCutoutMode`…), `androidx.activity` w `app/build.gradle`, usunięcie wycofanych atrybutów pasków ze `styles.xml`, `android:windowBackground` w kolorze gry, `android:appCategory="game"`, `SystemBars.style = "DARK"` i `initialViewportFitValueHint = "cover"` w `capacitor.config.json`, `viewport-fit=cover` w `index.html`. Można uruchamiać wiele razy, działa razem z `install-age-signals.mjs`.
- `tools/build.js` ostrzega, gdy `index.html` nie ma `viewport-fit=cover`.
- `tools/screens-edge-to-edge.mjs` (`npm run screens:edge`): zrzuty przykładu z symulowanymi paskami (gesty + punch-hole, 3 przyciski + notch, poziomo) i kontrola, że nic klikalnego nie wchodzi pod paski. Zrzuty w `docs/screens/`.
- Opis bibliotek zewnętrznych, dużych ekranów (Android 16) i testu na emulatorze: `docs/EDGE-TO-EDGE.md`.
- Gry: podbić zależność, uruchomić instalator, przejrzeć własny CSS (`var(--safe-*)` zamiast `env()`, także lewa i prawa strona) i układ canvasa (`readSafeInsets()`). Osobne zadania w repozytoriach gier.

## 1.9.0 (2026-12-23)
- **Niemiecki (`de`), hiszpański (`es`) i portugalski brazylijski (`pt`)** we wszystkich tekstach game-kit (`KIT_STRINGS`): sklep, ustawienia, zgłoszenie błędu, ocena, „Inne gry”, blokada zakupów, aktualizacja, prywatność, samouczek. Nieformalnie (du / tú / você). Krótsze etykiety tam, gdzie przycisk jest wąski, np. „Optionen” zamiast „Einstellungen”, „Ajustes” w ES/PT, „Gesperrt” / „Bloqueado” przy zablokowanych zakupach.
- `LANG_LABELS.pt` to teraz „Português (Brasil)”.
- `detect()` dopasowuje główny podtag i sprawdza całe `navigator.languages`: `pt-BR`/`pt-PT` → `pt`, `es-*` → `es`, `de-*` → `de`. Nowe `matchLang()` i `KIT_LANGS` w `game-kit/i18n`. Liczby w `pt` formatowane jak `pt-BR`.
- Etykiety w mailu ze zgłoszeniem błędu, opisy w crosspromo i domyślne „Pomiń” w samouczku biorą język z tego samego dopasowania, więc działają też w DE/ES/PT. Do `KIT_STRINGS` doszło brakujące `bug.mailAds` (PL/EN/DE/ES/PT).
- `src/games.json`: krótkie opisy gier w `de`, `es`, `pt`; Pasjans ma nazwy „Solitär”, „Solitario”, „Paciência”.
- Testy `tests/i18n.test.js`: komplet kluczy i zmiennych `{n}` we wszystkich językach, długość etykiet przycisków, `detect()`, mail, crosspromo.
- Gry: podbić zależność i dodać własne słowniki `de`, `es`, `pt` (osobne zadania w repozytoriach gier). Gra bez tych słowników dalej pokazuje tylko swoje języki.

## 1.8.2 (2026-12-23)
- **Zgoda (UMP) nie wyłącza już reklam.** Do 1.8.1 błąd `requestConsentInfo` (np. brak komunikatu RODO w AdMob albo nieczytelna jeszcze konfiguracja konta) przerywał `init()`, a gra przechodziła na atrapę „Reklama · demo”, także na telefonach testerów. Teraz AdMob działa po `initialize()`, a błąd zgody jest tylko zapisywany.
- **`ads.status`** to krótki stan reklam: `admob`, `admob, consent: …`, `unavailable: …` albo `demo`. Trafia do zgłoszenia błędu jako linia „Reklamy: …”, więc przyczynę widać bez logów z telefonu.

## 1.8.1 (2026-12-23)
- **Okno Google Play z pytaniem o wiek już nie przy starcie.** `getAgeSignal()` domyślnie sprawdza po cichu (`prompt: false`). `createStore` pyta Play z oknem dopiero tuż przed pierwszym zakupem w sesji, gdy wiek jest nieznany (`requestAge`, domyślnie `getAgeSignal({ prompt: true })`), i najwyżej raz na sesję. W 1.8.0 okno przy starcie odtwarzało `MainActivity`, przez co w WebView brakowało wtyczki AdMob (`error:no_plugin` w smoke Hexpile) i w grze pokazywała się „Reklama · demo”.
- **Na urządzeniu nigdy nie ma atrap.** Bez działającego AdMob (`createAds`) reklama pełnoekranowa jest pomijana, a `rewarded()` zwraca `false`, więc gracz nie dostaje nagrody za reklamę, której nie było. Inicjalizacja ponawia się przy następnej reklamie. Bez działającego RevenueCat (`createStore`: brak klucza, brak wtyczki, błąd startu) `buy()` zwraca `{ ok: false, unavailable: true }` i nie przyznaje monet ani „bez reklam” za darmo. Atrapy zostają tylko w przeglądarce (podgląd w panelu, `npm run dev`).
- Nowe: `isNativeApp()`, `ageNeedsPrompt()`, `trackAgePolicy().update()` / `.signal`, `ads.unavailable`, `store.unavailable`, opcja `native` (testy).
- Gry: wystarczy podbić zależność. W grach, które same wywołują `getAgeSignal({ prompt: true })` przy starcie, usuń `prompt: true`.

## 1.8.0 (2026-12-23)
- **`game-kit/age` (nowy, `src/age.js`)**: Play Age Signals (Brazylia/ECA Digital, ustawa 15.211/2025, i każdy inny kraj z sygnałem). `getAgeSignal()` → `{ status, range: '0-12'|'13-15'|'16-17'|'18+'|null, supervised }`. Nigdy nie rzuca, a w przeglądarce, na iOS, przy błędzie API i po timeoucie zwraca `range: null`. Czysta logika bez DOM: `normalizeAgeSignal`, `rangeFromBounds`, `agePolicy`, `toAgePolicy`, stałe `AGE_STATUS`, `AGE_ERROR_CODE`, `AGE_RANGE_SOURCE`. Eksport też z `game-kit`.
- **Natywny most Android**: `native/android/AgeSignalsPlugin.java` (plugin Capacitor `AgeSignals`, `requestAgeSignalsAccess` + `checkAgeSignals`, biblioteka `com.google.android.play:age-signals:0.0.6`). Instalator `tools/install-age-signals.mjs` kopiuje plugin, dopisuje zależność, podnosi `minSdkVersion` do 24 i rejestruje plugin w `MainActivity`.
- **`createStore({ age })`**: dla nieletnich i kont nadzorowanych `buy()` zwraca `{ ok: false, blocked: true }`, a `store.purchasesBlocked` jest `true`. Przywracanie zakupów działa.
- **`createAds({ age })`**: dla nieletnich `npa: true` w żądaniach reklam oraz `tagForChildDirectedTreatment` (0–12) albo `tagForUnderAgeOfConsent` (13–17), `maxAdContentRating` i UMP `tagForUnderAgeOfConsent`. Reklamy z nagrodą zostają. Dodano `ads.agePolicy`.
- **`ui.showShop`**: przy `store.purchasesBlocked` produkty mają wyłączony przycisk „Niedostępne” i notkę `shop.purchasesUnavailable`. Nowe teksty `shop.unavailable` i `shop.purchasesUnavailable` (PL/EN).
- Bez `age` wszystko działa jak w 1.7.0 (wstecznie zgodne). Instrukcja: `docs/AGE-SIGNALS.md`.

## 1.7.0 (2026-12-23)
- `game-kit/review` (`createReview`): prośba o ocenę systemowym oknem Google Play In-App Review (`@capacitor-community/in-app-review`) po pozytywnym momencie: progi `minDays: 3`, `minMoments: 5`, `intervalDays: 30`, `maxAsks: 3`, blokada w trakcie rozgrywki i przy otwartym oknie game-kit; web/brak wtyczki/offline = no-op. Stan w `save.data.review` (nowe pole w `KIT_DEFAULTS`). Zgłoszenie #7 zakładało `1.3.0`, numery 1.3–1.6 były już zajęte.
- `createUI`: `ui.isBusy()`, `ui.openStorePage()` (korzysta z `openStoreUrl` z `game-kit/crosspromo`), wiersz „Oceń grę” w ustawieniach tylko przy poprawnym `game.appId` (`buildStoreUrls(appId)` zwraca adresy), opcja `rate: false`.
- Teksty PL/EN: `settings.rate`, `review.rate` (etykieta dostępności przycisku).
- `game-kit/crosspromo`: `buildStoreUrls(appId)` zwraca `null` dla niepoprawnego identyfikatora aplikacji (np. bez kropki, z myślnikiem); nowe `isValidAppId(appId)`.
- `openStoreUrl`: gdy natywny opener (`AppLauncher.openUrl` / `App.openUrl`) nie otworzy ani `market://`, ani `https://`, funkcja zwraca `false` i nie ustawia już `location.href = market://` (w WebView mogło to zastąpić grę stroną `ERR_UNKNOWN_URL_SCHEME`).

## 1.6.0 (2026-12-22)
- `game-kit/crosspromo` + `game-kit/games.json`: „Inne gry Cuprum Labs”, czyli promocja gier studia offline. `createCrossPromo({ save, i18n, currentAppId })` z `pick()` (losowa inna gra, bez powtórzeń z rzędu, pomija `enabled: false`), `list()`, `dismiss()` (ukrycie na 7 dni), `open()` (`market://` tylko na Androidzie, fallback na `https://play.google.com/...`; za sukces uznawane wyłącznie `true` / `{ completed: true }`).
- `createUI({ crossPromo })`: kafelek pod przyciskami `showHome` (nazwa, opis, „Zobacz”, „×”), wiersz „Nasze gry” w `showSettings` i okno `ui.showGames()`. Wymaga `game.appId` lub `crossPromo.currentAppId`; bez niego nic nie pokazuje.
- Lista: Snapblok, Hexpile, Pourly, Tilelink, Arrowway, Plopfall, Słowiak (`pl.cuprumlabs.wordrift`), Pixgrid, Miedziak, Screwtopia; Pasjans z `enabled: false`.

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
