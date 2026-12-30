# game-kit

Wspólne moduły gier Cuprum Labs, wydzielone ze [Snapbloka](https://github.com/cuprumlabs-games/snapblok). Każda nowa gra korzysta z nich zamiast pisać to samo od nowa. Zasady całego studia: [studio/STUDIO.md](https://github.com/cuprumlabs-games/studio/blob/main/STUDIO.md).

| Moduł | Import | Co daje |
|---|---|---|
| save | `game-kit/save` | `createSave({ key, defaults })`: profil w localStorage, monety, dzienny prezent |
| achievements | `game-kit/achievements` | liczniki, medale, sekretne cele i odbiór nagród |
| i18n | `game-kit/i18n` | `createI18n({ dicts })`: PL/EN/DE/ES/PT-BR + wspólne teksty sklepu, ustawień i reklam (`src/strings.js`) |
| ads | `game-kit/ads` | `createAds({ config, save, t, telemetry? })`: AdMob + RODO (UMP), pacing reklam, rewarded, mock w przeglądarce, stan reklam w telemetrii |
| iap | `game-kit/iap` | `createStore({ products, keys, save })`: RevenueCat, consumable/non-consumable, przywracanie |
| ui | `game-kit/ui` | `createUI(...)`: HUD z licznikiem, ekran startowy, pauza, koniec gry, sklep (motywy + produkty), ustawienia, zgłoszenie błędu, toasty, samouczek z podświetleniem (`createCoachMark`, `showTutorial`) |
| insets | `game-kit/insets` | bezpieczne marginesy (edge-to-edge, Android 15+): `readSafeInsets()`, zmienne CSS `--cl-inset-*`, instalator `tools/install-edge-to-edge.mjs` ([docs/EDGE-TO-EDGE.md](docs/EDGE-TO-EDGE.md)) |
| age | `game-kit/age` | `getAgeSignal()`: Play Age Signals (Brazylia/ECA Digital i inne kraje): przedział wieku z Google Play, blokada zakupów i reklamy niespersonalizowane dla nieletnich ([docs/AGE-SIGNALS.md](docs/AGE-SIGNALS.md)) |
| crosspromo | `game-kit/crosspromo` | `createCrossPromo({ save, i18n, currentAppId })`: kafelek „Inne gry Cuprum Labs” i lista „Nasze gry” (offline, lista w `game-kit/games.json`) |
| update | `game-kit/update` | `createUpdater({ ui, i18n, save })`: okno „Dostępna nowa wersja” (Google Play In-App Updates, tryb *flexible*) |
| review | `game-kit/review` | `createReview({ save, ui, plugin, now })`: systemowa prośba o ocenę (Google Play In-App Review) w dobrym momencie, z limitami |
| audio | `game-kit/audio` | `Sound` (WebAudio, bez plików), `makeHaptics` (Capacitor Haptics / vibrate) |
| fx | `game-kit/fx` | cząsteczki (z limitem rozmiaru odłamków w `burst`), konfetti, napisy, błyski (`rect`/`circle`), fale, shake, easing |
| gfx | `game-kit/gfx` | błyszczące sprite'y klocków, kolory, `roundRect`, cache |
| rng | `game-kit/rng` | deterministyczny PRNG: `mulberry32`, `hashSeed` (Pourly), `hashSeedXor` (Wordrift), `shuffle`, `pick` (również z `game-kit`) |
| telemetry | `game-kit/telemetry` | `createTelemetry(...)`: błędy JS + zdarzenia postępu, identyfikator sesji tylko w pamięci, paczki, retencja 90 dni w n8n |
| styles | `game-kit/styles.css` | wygląd overlayów, przycisków, sklepu, czcionka Baloo 2 (OFL) |
| build | `node node_modules/game-kit/tools/build.js` | jeden plik `dist/index.html` (JS, CSS, czcionki inline); `ADS_TESTING=false` dla wydania; stała `__APP_VERSION__` = `VERSION_NAME` z CI albo `version` z `package.json` gry |
| CI | `templates/android.yml` | GitHub Actions: debug APK w PR/`workflow_dispatch` (2 dni) + podpisany AAB z `main`/tagów `v*` (7 dni), odporne na limit artefaktów |
| smoke | `game-kit/smoke`, `tools/android-smoke.sh`, `ci/release-smoke.yml` | test reklam na emulatorze: `smokeReport({ ads })` wypisuje `ads.status` do logcat (`CL_SMOKE ads=admob`) tylko w buildzie `CL_SMOKE=1`; wspólny skrypt i job `release-smoke` (od 1.10.0, [niżej](#test-reklam-na-emulatorze-release-smoke-od-1100)) |
| sklep | `tools/frame.html` | ramki zrzutów ekranu 1080×1920 z podpisem |

Działający przykład z użyciem wszystkich modułów: [`examples/minimal`](examples/minimal/src/main.js).

```bash
cd examples/minimal && node ../../tools/build.js && open dist/index.html
npm test
```

## Użycie w grze

```json
"dependencies": { "game-kit": "https://github.com/cuprumlabs-games/game-kit/archive/<commit>.tar.gz" },
"devDependencies": { "esbuild": "^0.28.0" }
```

```js
import 'game-kit/styles.css';
import { createSave } from 'game-kit/save';
import { createI18n } from 'game-kit/i18n';
import { createAds } from 'game-kit/ads';
import { createStore } from 'game-kit/iap';
import { createUI } from 'game-kit/ui';
import { createUpdater } from 'game-kit/update';

const save = createSave({ key: 'mojagra.v1', defaults: { best: 0, theme: 'neon', themes: ['neon'] } });
const i18n = createI18n({ dicts: { pl, en } });
i18n.setLang(save.data.settings.lang || i18n.detect());
const ads = createAds({ config: ADS, save, t: i18n.t });
const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save });
const ui = createUI({
  save, i18n, ads, store, sound, themes: THEMES, renderThemePreview,
  game: { name: 'MojaGra', version: '1.0.0', context: () => `level=${level}` }
});
const updater = createUpdater({ ui, i18n, save });
// po pokazaniu ekranu startowego (ui.showHome):
updater.check(); // przy domyślnym autoCheck: true w createUI uruchamia się też automatycznie
```

## Osiągnięcia (`game-kit/achievements`, od 1.12.0)

Utwórz jedną instancję na grę. Przekaż jej profil gry `save` do wypłaty monet oraz opcjonalnie `ads` z `createAds` i `telemetry` z `createTelemetry`. Poniższe 16 definicji dla gry logicznej ma polski słownik. W grze wielojęzycznej dodaj te same klucze w pozostałych słownikach.

```js
import { createAchievements, createI18n, createUI } from 'game-kit';

const pl = {};
function badge(id, stat, goal, reward, icon, title, description, extra = {}) {
  const key = 'puzzle.' + id;
  pl[key] = title;
  pl[key + '.desc'] = description;
  return { id, stat, goal, reward, icon, title: key, description: key + '.desc', ...extra };
}
const definitions = [
  badge('first', 'wins', 1, 10, '🌱', 'Pierwsze kroki', 'Rozwiąż pierwszą planszę.'),
  badge('learn', 'tutorial', 1, 5, '📖', 'Po lekcji', 'Ukończ samouczek.'),
  badge('daily', 'dailyWins', 1, 15, '📅', 'Na dziś', 'Rozwiąż zagadkę dnia.'),
  badge('three', 'days', 3, 20, '🔥', 'Rozgrzewka', 'Graj trzy dni z rzędu.'),
  badge('week', 'days', 7, 50, '📆', 'Pełny tydzień', 'Graj siedem dni z rzędu.'),
  badge('month', 'days', 30, 200, '🌕', 'Wytrwałość', 'Graj 30 dni z rzędu.'),
  badge('solver', 'wins', 10, 25, '🧩', 'Kolekcjoner', 'Liczba rozwiązanych plansz do zdobycia medalu wynosi {goal}.', {
    tiers: [{ id: 'solverSilver', goal: 50, reward: 75 }, { id: 'solverGold', goal: 100, reward: 150 }]
  }),
  badge('moves', 'moves', 1000, 40, '👣', 'Tysiąc kroków', 'Wykonaj 1000 ruchów.'),
  badge('chapter', 'chapters', 5, 50, '🗺️', 'Podróżnik', 'Ukończ pięć rozdziałów.'),
  badge('stars', 'stars', 300, 100, '⭐', 'Gwiazdozbiór', 'Zbierz 300 gwiazdek.'),
  badge('clean', 'noHints', 20, 80, '💡', 'Samodzielność', 'Rozwiąż 20 plansz bez podpowiedzi.'),
  badge('fast', 'under30', 5, 60, '⚡', 'Sprint', 'Pięć razy wygraj w mniej niż 30 sekund.'),
  badge('expert', 'hardWins', 50, 150, '👑', 'Mistrz', 'Rozwiąż 50 trudnych plansz.'),
  badge('optimal', 'perfect', 10, 100, '🎯', 'W punkt', 'Wygraj 10 razy w minimalnej liczbie ruchów.'),
  badge('night', 'midnightWin', 1, 30, '🦉', 'Nocny marek', 'Wygraj o północy.', { hidden: true }),
  badge('last', 'lastMoveWin', 1, 30, '⌛', 'O włos', 'Wygraj ostatnim ruchem.', { hidden: true })
];

const i18n = createI18n({ dicts: { pl }, fallback: 'pl' });
const achievements = createAchievements({ definitions, save, ads, telemetry });
const ui = createUI({ save, i18n, ads, achievements, sound, fx });
ui.initLayer(document.getElementById('layer'));

function onPuzzleWon({ hints, moves, streakDays }) {
  achievements.track('wins');
  achievements.track('moves', moves);
  if (!hints) achievements.track('noHints');
  achievements.set('days', streakDays);
}
```

- Gra wylicza serię dni i zgłasza pozostałe statystyki przy odpowiednich zdarzeniach. `track(stat, delta = 1)` dodaje, `set(stat, value)` zastępuje. Spadek licznika nie cofa medalu. Ikona może być też ścieżką, np. `icons/star.png`.
- Pierwszy cel to `goal`, kolejne rosnące cele w `tiers` dziedziczą statystykę i domyślną nagrodę. Każdy próg ma własne stałe, unikalne `id`. Przy starcie moduł sprawdza nowe cele względem liczników w `achievements.v1`. Zachowuje odblokowania i odbiory również dla usuniętych definicji. Nie używaj starych ID do innych wyzwań. Włączona telemetria dostaje `achievement_unlock` z samym `id` progu.
- `ui.showHome(...)` dodaje przycisk z liczbą oczekujących nagród. Własne menu może użyć `ui.showAchievements()`, `achievements.pendingCount` i `achievements.subscribe(fresh => hud.refresh())` (zwraca funkcję wyrejestrowania). Do efektów przekaż instancje `Sound` i `FX` używane przez grę.
- `reward` to liczba monet za próg, domyślnie 0. `await achievements.claim(id)` zwraca wypłaconą kwotę lub 0. Wariant `claim(id, true)` podwaja wypłatę tylko po potwierdzeniu nagrody przez reklamę. Przy braku reklamy lub jej przerwaniu gracz dostaje podstawową kwotę. Zapis monet obsługuje moduł.

## Języki (`game-kit/i18n`, od 1.9.0)

Teksty game-kit (`KIT_STRINGS` w `src/strings.js`: sklep, ustawienia, zgłoszenie błędu, ocena, „Inne gry”, blokada zakupów, aktualizacja, prywatność) są w językach `pl`, `en`, `de`, `es` i `pt` (portugalski w wersji brazylijskiej, forma „você”; niemiecki i hiszpański na „du” / „tú”). Gra włącza język, podając własny słownik, nawet pusty:

```js
const i18n = createI18n({ dicts: { pl, en, de, es, pt }, fallback: 'en' });
i18n.setLang(save.data.settings.lang || i18n.detect());
```

- Przełącznik w Ustawieniach pokazuje tylko języki ze słownikiem gry: „Polski”, „English”, „Deutsch”, „Español”, „Português (Brasil)”.
- `detect()` sprawdza `navigator.languages` (albo `navigator.language`) po głównym podtagu: `pt-BR` i `pt-PT` → `pt`, `es-ES`, `es-MX`, `es-419` → `es`, `de-AT` → `de`. Pierwszy pasujący język wygrywa, inaczej `fallback`. To samo dopasowanie jest w `matchLang(tags, codes, fallback)` (eksport z `game-kit/i18n`).
- Klucze gry nadpisują klucze game-kit. Brakujący klucz gry bierze się z `fallback`.
- `src/games.json` ma opisy gier w `de`, `es`, `pt`. Nazwy gier zostają angielskie (Słowiak to poza polskim „Wordrift”), a Pasjans ma „Solitär” / „Solitario” / „Paciência”.
- Test `tests/i18n.test.js` pilnuje, że każdy klucz z `en` ma niepusty odpowiednik z tymi samymi `{zmiennymi}` w `pl`, `de`, `es` i `pt`, oraz długości etykiet na wąskich przyciskach. Nowy klucz w `strings.js` trzeba więc dopisać we wszystkich pięciu językach.

## Wyświetlanie bez ramki i bezpieczne marginesy (`game-kit/insets`, od 1.11.0)

Od Androida 15 (`targetSdk` ≥ 35) gra jest rysowana pod paskiem stanu, wcięciem aparatu i paskiem nawigacji. Szczegóły, lista bibliotek i duże ekrany: [docs/EDGE-TO-EDGE.md](docs/EDGE-TO-EDGE.md).

- **CSS**: `--cl-inset-top/right/bottom/left` (większa z `env(safe-area-inset-*)` i `--safe-area-inset-*` z Capacitor 8 `SystemBars`). Stare `--safe-top/bottom` działają, doszły `--safe-left/right`. HUD, wszystkie nakładki, toasty i atrapa reklamy trzymają się ich same. We własnym CSS gry używaj `var(--safe-*)` zamiast gołego `env()`, także dla lewej i prawej strony.
- **`index.html` gry** musi mieć `viewport-fit=cover` (bez tego `env()` daje 0, `build.js` ostrzega):
  `<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">`
- **Canvas**: `import { readSafeInsets } from 'game-kit/insets'` → `{ top, right, bottom, left }` w px, np. przy `resize`, żeby plansza nie wchodziła pod paski. `setSafeInsets({ top: 48, bottom: 48 })` symuluje paski w przeglądarce.
- **Samouczek**: dymek sam omija paski (domyślne `safeTop`/`safeBottom` = 12 px + margines).
- **Android** (raz w każdej grze, potem `npx cap sync android`):
  ```bash
  node node_modules/game-kit/tools/install-edge-to-edge.mjs   # [androidDir=android] [--bg '#0d0a24'] [--style light|dark|auto]
  ```
  `EdgeToEdge.enable` z przezroczystymi paskami w `MainActivity` (od 1.11.1 `--style`: `dark` = jasne ikony, `light` = ciemne ikony dla jasnych gier jak Pixgrid i Screwtopia, domyślne `auto` wybiera z jasności koloru tła, próg 0.5; ponowne uruchomienie przełącza styl bez dublowania), usunięcie wycofanych atrybutów pasków z `styles.xml`, `windowBackground` w kolorze gry, `android:appCategory="game"` (Android 16 zostawia grom blokadę orientacji na tabletach), `SystemBars.style = "DARK"`/`"LIGHT"` w `capacitor.config.json`, `viewport-fit=cover` w `index.html`.
- **Czego nie zmienimy**: wywołania wycofanych API w Google Mobile Ads, Unity Ads, `core-splashscreen` i w samym `androidx.activity.EdgeToEdge` (na API < 35). Capacitor 8 i nasz kod natywny ich nie używają. Nie dodawaj `@capacitor/status-bar` (jego `setBackgroundColor` nic nie robi na Androidzie 15+).
- **Sprawdzenie**: `npm run screens:edge -- --playwright <ścieżka>/node_modules/playwright` robi zrzuty z symulowanymi paskami (`docs/screens/`) i kończy się błędem, jeśli coś klikalnego wchodzi pod pasek. Na emulatorze API 35: wycięcie (Opcje programisty), gesty i 3 przyciski.

## Wiek gracza: Play Age Signals (`game-kit/age`, od 1.8.0)

Od stycznia 2027 Google Play zwraca przedział wieku graczy z Brazylii (ECA Digital), a z czasem może też w innych krajach. game-kit reaguje na sygnał z dowolnego kraju:

```js
import { getAgeSignal } from 'game-kit/age';
const age = getAgeSignal(); // → { status, range: '0-12'|'13-15'|'16-17'|'18+'|null, supervised }
const ads = createAds({ config: ADS, save, t: i18n.t, age });
const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save, age });
```

- **Poniżej 18 lat albo konto nadzorowane przez rodzica**: zakupy zablokowane (w sklepie przycisk „Niedostępne”, `store.buy()` → `{ ok: false, blocked: true }`, `store.purchasesBlocked`), reklamy z nagrodą zostają, reklamy spersonalizowane wyłączone (`npa: true`, AdMob `tagForChildDirectedTreatment` dla 0–12 albo `tagForUnderAgeOfConsent` dla 13–17, `maxAdContentRating`).
- **Brak sygnału** (przeglądarka, iOS, brak pluginu, błąd API, timeout) **albo 18+**: wszystko jak dotąd.
- **Android**: natywny plugin [`native/android/AgeSignalsPlugin.java`](native/android/AgeSignalsPlugin.java) (biblioteka `com.google.android.play:age-signals:0.0.6`, minSdk 24) instaluje w grze `node node_modules/game-kit/tools/install-age-signals.mjs`.
- **Okno Google Play** (od 1.8.1): przy starcie gra sprawdza wiek po cichu. Okno „podaj przedział wiekowy” pokazuje się dopiero przed pierwszym zakupem w sesji, gdy wiek jest nieznany (`createStore` robi to sam). Nie wywołuj `getAgeSignal({ prompt: true })` przy starcie gry.
- Gotowy sygnał działa od razu, obietnica zaraz po rozwiązaniu, bez czekania na `init()` (`store.ageReady` / `ads.ageReady` dają końcową politykę).
- Wiek nie opuszcza urządzenia: nie jest zapisywany, logowany ani wysyłany. Nie zbieramy daty urodzenia.
- **Kompilacja Javy**: `npm test` kompiluje plugin z atrapami API, gdy jest `javac` (`tests/nativeJava.test.js`). Pełny build robi CI gry (`./gradlew assembleDebug`). Przy wdrożeniu do pierwszej gry trzeba sprawdzić, że ten build przechodzi.

Pełna instrukcja: [docs/AGE-SIGNALS.md](docs/AGE-SIGNALS.md).

## Nowości w 1.4.0

### Deterministyczny RNG (`game-kit/rng`)

```js
import { mulberry32, hashSeed, hashSeedXor, shuffle, pick } from 'game-kit/rng';
// albo: import { mulberry32, hashSeed, hashSeedXor, shuffle, pick } from 'game-kit';

const seed = hashSeed('pourly', 1, 5);            // FNV-1a (0x2c) zgodny z Pourly
const wordriftSeed = hashSeedXor(1, 42);          // FNV-1a (^ 0x9e3779b9) zgodny 1:1 z Wordrift
const rnd = mulberry32(seed);           // mulberry32/shuffle/pick zgodne z Pourly/Wordrift/Pasjans
const deck = shuffle([1, 2, 3, 4, 5], rnd); // nowa tablica, nie mutuje wejścia
const bonus = pick(['undo', 'hint', 'coin'], rnd);
```

### Elastyczny `createUI`, ekran startowy, sklep i toasty

- **`ads: null` / `store: null`**: w `createUI` oba moduły są opcjonalne (`showSettings` pomija przycisk prywatności bez czytania `ads.isMock`, a `showShop` ukrywa sekcję reklam/IAP, gdy ich nie podano).
- **`showHome({ showShop, playLabel, subline, ... })`**:
  ```js
  ui.showHome({
    title: 'POURLY',
    colors: ['#ff4f6d', '#ffd23f', '#22c7ee'],
    showShop: false,              // ukrywa przycisk „Sklep”
    playLabel: '▶ Poziom 12',     // własna etykieta głównego przycisku
    subline: 'Wyzwanie dnia 🔥 4', // zastępuje linię „Rekord” (null/'' ją ukrywa)
    onPlay, onSettings
  });
  ```
- **Sklep (`showShop`, `ui.shop.addTab`, zmienne CSS)**:
  ```js
  ui.shop.addTab({
    id: 'screws',
    label: 'Śruby',
    render: ({ render, h }) => h('div', { class: 'store-list' },
      h('button', { class: 'btn mini', onclick: () => { /* ... */ render(); } }, 'Kup'))
  });

  ui.showShop({ tab: 'screws', onClose: () => {} }); // otwiera od razu wskazaną zakładkę
  ```
  Lista sklepu przewija się wewnątrz `.shop-body` przy stale widocznym przycisku „Zamknij”, przyciski `.icon-btn`, `.btn.mini`, `.btn.ghost`, `.tab` mają min. 48 px, a kolory sklepu można nadpisać zmiennymi CSS `--card-soft`, `--tab-on` i `--tab-text`.
- **Pozycja toasta**:
  ```js
  ui.toast('Zapisano');                      // domyślnie na dole (jak dotychczas)
  ui.toast('Brak ruchów', { position: 'top' }); // lub ui.toast('Brak ruchów', 'top')
  ```

### Efekty (`game-kit/fx`)

- `fx.flash(x, y, size, color, { shape: 'circle', delay: 0 })`: okrągła miękka poświata obok domyślnego zaokrąglonego kwadratu (zachowana pełna zgodność z wywołaniem `fx.flash(x, y, size, color, delay)`).
- `fx.burst(x, y, color, size, { count, delay, power, maxSize = 16 })`: domyślny limit rozmiaru odłamka (`16` px) zapobiega ogromnym cząsteczkom przy dużych polach/kartach.

## Prośba o ocenę w Sklepie Play (`game-kit/review`)

Od wersji `1.7.0` gra może poprosić o ocenę **systemowym oknem Google Play In-App Review** (gracz ocenia bez wychodzenia z gry). Zgłoszenie #7 zakładało numer `1.3.0`, ale numery 1.3–1.6 były już zajęte przez wcześniejsze wydania, więc moduł wychodzi w `1.7.0` (zmiana wstecznie zgodna).

- **Wybór wtyczki — `@capacitor-community/in-app-review`**: cienka nakładka na oficjalne **Google Play In-App Review API** (Play Core) na Androidzie i `SKStoreReviewController` na iOS, utrzymywana przez organizację Capacitor Community razem z innymi wtyczkami, których używamy; ma jedną metodę `requestReview()`, nie wymaga konfiguracji ani kluczy. `game-kit` nie dodaje jej jako zależności — instaluje ją gra.
- **Instalacja w grze**:
  ```bash
  npm i @capacitor-community/in-app-review
  npx cap sync android
  ```
- **Wpięcie w `src/main.js`**:
  ```js
  import { createReview } from 'game-kit/review';

  const ui = createUI({ save, i18n, ads, store, game: { name: 'MojaGra', appId: 'pl.cuprumlabs.mojagra' } });
  const review = createReview({
    save, ui,                              // ui.isBusy(): nie pyta, gdy otwarte jest okno game-kit
    isPlaying: () => state === 'playing'   // nie pyta w trakcie rozgrywki
    // progi (wartości domyślne): minDays: 3, minMoments: 5, intervalDays: 30, maxAsks: 3
  });

  function onLevelWon() {
    showLevelComplete({
      onNext: () => {
        // ekran wygranej zamknięty, rozgrywka jeszcze nie ruszyła = dobry moment
        review.maybeAsk({ reason: 'level_won' });
        startNextLevel();
      }
    });
  }
  // analogicznie po nowym rekordzie: review.maybeAsk({ reason: 'new_best' })
  ```
- **Kiedy pokaże się okno** — każde wywołanie `maybeAsk()` liczy **pozytywny moment** (`save.data.review.moments`), a prośba idzie do Google Play tylko gdy jednocześnie:
  - gra była uruchomiona w co najmniej **3 różnych dniach** kalendarzowych (`minDays`; dzień liczy się przy `createReview()` i przy każdym `maybeAsk()`),
  - było co najmniej **5 pozytywnych momentów** (`minMoments`),
  - od ostatniej prośby minęło **≥ 30 dni** (`intervalDays`) i było ich łącznie mniej niż **3** (`maxAsks`, czyli maks. 3 prośby na instalację),
  - nie trwa rozgrywka (`isPlaying()` albo `maybeAsk({ playing: true })`) i nie jest otwarte żadne okno game-kit (`ui.isBusy()`: overlay, samouczek, coach mark; można też podać własne `isBusy`). `ui.isBusy()` widzi tylko okna otwarte przez `ui.*` (`ui.showPause()`, `ui.createCoachMark()`, `ui.showTutorial()` itd.); `createCoachMark` / `showTutorial` importowane bezpośrednio z `game-kit/ui` nie są śledzone — w grach z `review` używaj wersji z `ui.` albo podaj własne `isBusy`. Wywołuj `maybeAsk()` po zakończeniu rundy (ekran wygranej zamknięty, nowy rekord), nie w trakcie gry.
  Stan jest w `save.data.review` (`days`, `lastDay`, `moments`, `asks`, `lastAsk`, `lastReason`). `review.blocker()` zwraca powód pominięcia (`'days'`, `'moments'`, `'interval'`, `'limit'`, `'playing'`, `'busy'` lub `''`) — przydatne przy testach.
- **Bez własnego okna „Czy podoba Ci się gra?”**: zasady Google Play zabraniają filtrowania ocen (pytania przed oknem systemowym i kierowania do Sklepu tylko zadowolonych). Używamy wyłącznie okna systemowego. Google sam decyduje, czy je pokazać (ma własne limity), i **nie informuje, czy gracz ocenił** — to normalne, dlatego `maybeAsk()` zwraca jedynie `true`, gdy prośba została przekazana do Google Play.
- **Web, brak wtyczki, offline, błąd API**: `maybeAsk()` nic nie pokazuje, nie rzuca błędów i nie liczy nieudanej prośby (spróbuje przy kolejnym pozytywnym momencie).
- **Wiersz „Oceń grę” w Ustawieniach**: pojawia się w `ui.showSettings()`, gdy `createUI({ game: { appId } })` dostało poprawny identyfikator aplikacji (`buildStoreUrls(appId)` z `game-kit/crosspromo` zwraca adresy; przy `appId` bez kropki lub z myślnikiem wiersza nie ma). Otwiera stronę gry w Sklepie Play tym samym `openStoreUrl` co crosspromo: na Androidzie najpierw `market://details?id=<appId>`, a gdy się nie da — `https://play.google.com/store/apps/details?id=<appId>`. Kolejność: `openUrl` z `createUI` (tu wywołanie bez wyniku uznajemy za sukces), `@capacitor/app-launcher`, a bez natywnego openera `window.location`. Jeśli natywny opener nie otworzy żadnego adresu, `ui.openStorePage()` zwraca `false` i nie przekierowuje WebView na `market://`. Wyłączenie: `createUI({ rate: false })` albo `ui.showSettings({ rate: false })`. To samo bez ustawień: `ui.openStorePage()`.
- **Jak sprawdzić na telefonie**:
  1. In-App Review działa **tylko dla instalacji ze Sklepu Play** — debug APK z GitHub Actions ani `adb install` nie pokażą okna.
  2. Najwygodniej: wgraj AAB do **testu wewnętrznego**, zainstaluj grę z linku testera (konto testera bez wcześniejszej recenzji tej gry). Okno w teście wewnętrznym **może się nie pokazać — to normalne** (limity Google, konto już oceniało). Do pewnego sprawdzenia samego okna Google zaleca *Internal app sharing* (tam okno pokazuje się zawsze, a przycisk „Prześlij” jest nieaktywny).
  3. Żeby nie czekać 3 dni, w wersji testowej utwórz moduł z niższymi progami, np. `createReview({ save, ui, minDays: 1, minMoments: 1 })`, albo w konsoli WebView (`chrome://inspect`) ustaw `save.data.review.days = 3; save.data.review.moments = 4` i wygraj poziom.
  4. Sprawdź, że okno nie pojawia się w trakcie rozgrywki ani nad innym oknem gry, a wiersz „Oceń grę” w Ustawieniach otwiera stronę gry w aplikacji Sklep Play.

## Zgłaszanie błędów (e-mail)

Od wersji `1.1.0` ekran ustawień (`ui.showSettings`) ma przycisk **„Zgłoś błąd”** (nad „Prywatność i reklamy”), który otwiera okno `ui.showBugReport`:

- **`createUI({ ..., game, supportEmail, bugReport })`**:
  - `game`: `{ name, version, context }` — `version` można pominąć: domyślnie `__APP_VERSION__` z buildu game-kit (nie kopiuj `tools/build.js` do gry, żeby wstrzyknąć wersję); `context` może być stringiem, obiektem prostym lub funkcją `() => ...` (np. numer poziomu).
  - `supportEmail`: domyślnie `'games@cuprumlabs.pl'`.
  - `bugReport`: domyślnie `true`; ustaw `false` w `createUI` lub w `ui.showSettings({ onClose, bugReport: false })`, aby ukryć przycisk w ustawieniach.
- **`ui.showBugReport({ gameName, version, context, onClose })`**: otwiera overlay bezpośrednio (można podać inne dane niż w `createUI`).
- **Format `mailto:`**: temat `[<gameName> <version>] Zgłoszenie błędu`, treść z opisem gracza, opcjonalnym urządzeniem i danymi technicznymi pod kreską (`Gra`, `Wersja`, `Język`, `Platforma`, skrócony `userAgent`, rozmiar ekranu, opcjonalny `context`). Adres, temat i treść są kodowane przez `encodeURIComponent`, a opis jest przycinany tak, by cały URL nie przekroczył ok. 1800 znaków. Nie dołącza zapisu gry (`save`), ID reklamowych ani danych osobowych.
- **Otwieranie w przeglądarce i Capacitor (Android WebView)**: domyślnie wywołuje `window.location.href = url`, co w przeglądarce oraz w standardowym `BridgeWebViewClient` Capacitora przechwytuje schemat `mailto:` i uruchamia natywną intencję `Intent.ACTION_VIEW` bez dokładania wtyczek czy `<queries>` w `AndroidManifest.xml`. Jeśli gra ma zarejestrowany `Capacitor.Plugins.AppLauncher.openUrl` (`@capacitor/app-launcher`) lub `App.openUrl`, `ui.js` używa go w pierwszej kolejności i w razie niepowodzenia wraca do `window.location.href`. Przy aktualizacji gry warto potwierdzić otwarcie klienta poczty w debugowym APK na urządzeniu.

## Okno „Dostępna nowa wersja” (`game-kit/update`)

Od wersji `1.2.0` gracz może zaktualizować grę jednym dotknięciem bez szukania jej w Sklepie Play — na ekranie startowym pojawia się okno `ui.overlay` **„Dostępna nowa wersja”** (tryb *flexible* Google Play In-App Updates).

- **Wybór wtyczki — `@capawesome/capacitor-app-update`**: używa oficjalnego natywnego API **Google Play In-App Updates** (pobieranie w tle `startFlexibleUpdate`, zdarzenia postępu `onFlexibleUpdateStateChange`, instalacja `completeFlexibleUpdate`), jest aktywnie utrzymywana dla aktualnego Capacitora i nie wymaga własnego serwera ani ręcznie aktualizowanego pliku z numerem wersji.
- **Instalacja w grze**:
  ```bash
  npm i @capawesome/capacitor-app-update
  npx cap sync android
  ```
- **Wpięcie w `src/main.js`**:
  ```js
  import { createUpdater } from 'game-kit/update';

  const updater = createUpdater({ ui, i18n, save }); // autoCheck: true domyślnie
  ui.showHome({ ... });
  updater.check(); // po pokazaniu ekranu startowego, nie w trakcie rozgrywki
  ```
  Opcję `autoCheck` (domyślnie `true`) można wyłączyć w `createUI({ ..., autoCheck: false })` lub `createUpdater({ ..., autoCheck: false })`. Gdy `autoCheck` jest włączone, pierwsze wywołanie `ui.showHome(...)` samo wyzwoli sprawdzenie aktualizacji (z deduplikacją, jeśli gra wywoła też `updater.check()`).
- **Zachowanie**:
  - **„Aktualizuj”** uruchamia pobieranie w tle w trybie *flexible*, pokazuje postęp, a po pobraniu zmienia przycisk na **„Uruchom ponownie”** (`completeFlexibleUpdate()`). Gracz może też ukryć okno przyciskiem **„Później”** w trakcie pobierania i wrócić do niego po zakończeniu pobierania.
  - **„Później”** wycisza okno dla tej konkretnej wersji (`availableVersionCode`) na **24 h** (zapis w `save.data.updateDismissed`). Nowsza wersja lub upływ 24 h ponownie pokaże okno.
  - **Web, brak wtyczki, brak internetu, błąd API**: `check()` nic nie robi, nie pokazuje okna i nie rzuca błędów.
- **Ograniczenie**: Google Play In-App Updates działa **wyłącznie dla instalacji ze Sklepu Play** (produkcja, test otwarty, test zamknięty, test wewnętrzny). **Nie zadziała** dla debugowego APK pobranego z GitHub Actions ani ręcznie wgranego przez `adb install`, ponieważ aplikacja musi być zainstalowana przez Sklep Play i mieć w Sklepie wyższy `versionCode`.
- **Jak sprawdzić na telefonie (test zamknięty)**:
  1. Zainstaluj grę na telefonie z aktywnej ścieżki **testu zamkniętego** w Google Play (z niższym `versionCode`).
  2. Wgraj do tej samej ścieżki testu zamkniętego nowy podpisany AAB z wyższym `versionCode` i poczekaj, aż aktualizacja będzie dostępna dla testerów.
  3. Uruchom wcześniej zainstalowaną wersję gry — po pojawieniu się ekranu startowego powinno wyświetlić się okno „Dostępna nowa wersja”.
  4. Zweryfikuj **„Później”** (brak ponownego okna przez 24 h) oraz **„Aktualizuj”** → **„Uruchom ponownie”** (pobranie w tle i restart do nowej wersji).

### Prywatne repo a GitHub Actions

`game-kit` jest prywatny, więc `npm ci` w Actions innego repo nie pobierze go bez tokenu. Do wyboru:
1. **Ustawić `game-kit` jako publiczny.** Najprościej. Nie ma tu nic tajnego: identyfikatory reklam i klucze są w repo gier.
2. Albo dodać w każdej grze sekret `GH_PAT` (token tylko do odczytu `game-kit`) i przed `npm ci` w workflow:
   ```yaml
   - run: git config --global url."https://x-access-token:${{ secrets.GH_PAT }}@github.com/".insteadOf "https://github.com/"
   ```

### Telemetria (`game-kit/telemetry`)

Anonimowe zdarzenia postępu oraz wyłapywanie błędów JS (`window.onerror`, `unhandledrejection`) bez danych osobowych, bez identyfikatora reklamowego i bez identyfikatora zapisanego na urządzeniu. Od 1.9.2 (wariant A, zgłoszenie #26) jedynym identyfikatorem jest losowy UUID **sesji** (`telemetry.session`, pole `session` w ładunku): tylko w pamięci, nowy przy każdym uruchomieniu gry.

```js
import { createTelemetry } from 'game-kit/telemetry';

const telemetry = createTelemetry({
  game: 'mojagra',
  version: '1.0.0',
  endpoint: TELEMETRY_ENDPOINT, // pusty lub enabled: false => nic nie wysyła
  enabled: true
});

telemetry.track('session_start');
telemetry.track('level_start', { level: 1 });
telemetry.track('level_complete', { level: 1, moves: 12, score: 450 });
telemetry.track('level_fail', { level: 2, moves: 20 });
telemetry.track('purchase', { product: 'remove_ads' }); // bez kwot
telemetry.track('rewarded_watch', { placement: 'revive' });
```

- **Błędy JS**: automatycznie wysyłane jako `error` (`msg`, `stack` max 2 KB, `src`, `line`, `hash`), deduplikowane w obrębie sesji po hashu `msg+src+line`.
- **Limity i kolejka**: maks. 8 pól w `props` (wyłącznie skończone liczby i krótkie napisy do 128 znaków), kolejka offline **tylko w pamięci** (maks. 200 zdarzeń), paczki po maks. 50 zdarzeń, maks. 500 zdarzeń dziennie na urządzenie.
- **Kolejka a identyfikator sesji (wybrany wariant: odrzucanie)**: zdarzenia, których nie udało się wysłać do zamknięcia gry (brak sieci przez całą sesję), przepadają. Nie trafiają do `localStorage`, więc nie da się ich przypisać do kolejnego uruchomienia, a na urządzeniu nie zostaje żaden identyfikator. To prostsze niż zapisywanie `session` w każdym zdarzeniu i dzielenie paczek według sesji. W obrębie sesji kolejka czeka na sieć i wysyła się co 30 s. W `localStorage` zostaje tylko dzienny licznik limitu `cl.telemetry.<gra>.daily` = `{ day, count }` (bez identyfikatora).
- **Sprzątanie po starszych buildach**: przy każdym `createTelemetry` (także z `enabled: false`) usuwane są `cl.telemetry.install` (dawny trwały UUID instalacji, stała `LEGACY_INSTALL_KEY`) i `cl.telemetry.<gra>.queue` (dawna kolejka offline). Zdarzenia z tej kolejki są odrzucane.
- **Wysyłka**: co 30 s oraz przy `visibilitychange=hidden` (`navigator.sendBeacon` z fallbackiem na `fetch(..., { keepalive: true })`).
- **Stan reklam (`ads_state`, od 1.9.3)**: przekaż ten sam obiekt do `createAds`, a po każdym `ads.init()` (także ponownym, przed reklamą) pójdzie zdarzenie `ads_state` z `{ status }` = `ads.status` (`admob`, `admob, consent: …`, `unavailable: …`, `demo`). Wysyłane najwyżej raz na sesję i ponownie tylko przy zmianie stanu (np. ponowny init zadziałał), maks. 5 razy na sesję. Bez danych osobowych. `telemetry` jest opcjonalne; wyłączona telemetria (`enabled: false` / pusty endpoint, np. `TELEMETRY_APPROVED = false`) nic nie wysyła.
  ```js
  const telemetry = createTelemetry({ game: 'mojagra', version: GAME_VERSION, endpoint: TELEMETRY_ENDPOINT, enabled: TELEMETRY_APPROVED });
  const ads = createAds({ config: ADS, save, t: i18n.t, telemetry });
  await ads.init(); // → ads_state { status: 'admob' }
  ```
  Workflow n8n wysyła na Telegram alert „📵 Reklamy nie działają” przy pierwszym `ads_state` ze stanem `unavailable…` albo `demo` dla pary gra + wersja, tylko z buildów natywnych (`platform` inne niż `web`; w przeglądarce `demo` jest zamierzone). Deduplikacja w tabeli `cl_seen_alerts`. Webhook `cl-telemetry-stats` zwraca dla każdej gry `ads_state_7d`: stany z ostatnich 7 dni według wersji, najnowsza wersja (wg ostatniego zdarzenia) pierwsza (`version`, `status`, `events`, `sessions`, `last_seen`).
- **Backend n8n + Postgres**: schemat tabel i indeksów w [`tools/telemetry.sql`](tools/telemetry.sql), gotowy workflow do importu w [`tools/n8n-telemetry.json`](tools/n8n-telemetry.json) (po imporcie uzupełnij credentiale Postgres i Telegram oraz zmienne środowiskowe `TELEMETRY_PANEL_KEY` i `TELEGRAM_CHAT_ID`). Przy aktualizacji istniejącej bazy uruchom ponownie `tools/telemetry.sql` (same `CREATE … IF NOT EXISTS`, dochodzi tabela `cl_seen_alerts`) i zaimportuj workflow na nowo.
- **Ładunek** (jedyne wysyłane pola): `{ game, version, session, platform, events: [{ t, name, props }] }`. `platform` to `android` / `ios` / `web` z Capacitora. Bez adresu IP (tabele go nie mają, a workflow ma wyłączone zapisywanie danych wykonań, w których n8n trzymałby nagłówki żądania; sprawdź też, czy reverse proxy przed n8n nie loguje IP dłużej niż trzeba), bez e-maila, modelu urządzenia, wersji systemu, języka i identyfikatora reklamowego.
- **Backend n8n + Postgres**: schemat tabel i indeksów w [`tools/telemetry.sql`](tools/telemetry.sql), gotowy workflow do importu w [`tools/n8n-telemetry.json`](tools/n8n-telemetry.json) (po imporcie uzupełnij credentiale Postgres i Telegram oraz zmienne środowiskowe `TELEMETRY_PANEL_KEY` i `TELEGRAM_CHAT_ID`).
- **Migracja do 1.9.2**: uruchom ponownie `tools/telemetry.sql` na istniejącej bazie (idempotentny: `ADD COLUMN IF NOT EXISTS session`, `CREATE INDEX IF NOT EXISTS`) i zaimportuj workflow na nowo. Webhook przejściowo przyjmuje też stare ładunki z `install` (zapis w kolumnie `install`, `session` = `''`), żeby starsze buildy nie dostawały 400.
- **Retencja 90 dni**: gałąź „Daily Retention” (Schedule Trigger, codziennie o 3:00 czasu serwera n8n) usuwa `cl_events` z `ts` starszym niż 90 dni oraz `cl_seen_errors` z `first_seen` starszym niż 90 dni (po sprawdzeniu, że kolumna istnieje). Workflow musi być **aktywny**, inaczej harmonogram nie działa.
- **Statystyki** (`cl-telemetry-stats`): liczą **sesje**, nie instalacje: `dau_7d[].sessions` (sesje dziennie), `level_complete[].sessions`, `top_errors[].sessions`. Wiersze ze starych buildów liczą się po `install`, dopóki nie wygasną po 90 dniach.

#### Telemetria w polityce prywatności i w formularzu „Bezpieczeństwo danych” (Google Play)

Dotyczy gier z włączoną telemetrią (`enabled: true` i ustawiony endpoint).

| Pytanie w formularzu | Odpowiedź |
|---|---|
| Zbierane typy danych | **Aktywność w aplikacji → Interakcje z aplikacją** (zdarzenia: start sesji, poziomy, obejrzane reklamy z nagrodą, zakup bez kwoty); **Informacje o aplikacji i jej wydajności → Logi awarii** (błędy JS: komunikat, stos do 2 KB, plik, linia) i **Diagnostyka** (wersja gry, platforma) |
| Cel | Analityka, działanie aplikacji (wykrywanie i naprawa błędów) |
| Udostępnianie innym firmom | **Nie** (dane trafiają tylko na serwer studia: n8n + Postgres) |
| Przetwarzanie efemeryczne / opcjonalne | Zbieranie automatyczne, bez konta; nie jest wymagane do gry |
| Szyfrowanie w transmisji | **Tak**, HTTPS (endpoint musi być `https://`) |
| Usuwanie danych | Automatycznie po **90 dniach**. Danych nie da się powiązać z osobą ani urządzeniem, więc nie ma czego usuwać na żądanie poza tym okresem |
| Identyfikatory urządzenia / reklamowe | **Brak**. Tylko losowy identyfikator sesji, nowy przy każdym uruchomieniu i niezapisywany na urządzeniu |

Tekst do polityki prywatności (do dostosowania):

> Gra wysyła na nasz serwer anonimowe dane o działaniu aplikacji: zdarzenia z rozgrywki (np. ukończenie poziomu), raporty błędów oraz wersję gry i platformę (Android/iOS/web). Każde uruchomienie gry ma nowy, losowy identyfikator sesji, który nie jest zapisywany na urządzeniu, więc nie łączymy kolejnych uruchomień ani nie identyfikujemy urządzenia czy osoby. Nie zbieramy identyfikatora reklamowego, adresu IP, adresu e-mail ani danych o urządzeniu. Dane są przesyłane przez HTTPS, nie są udostępniane innym firmom i są automatycznie usuwane po 90 dniach. Cel: wykrywanie błędów i ulepszanie gry.

## „Inne gry Cuprum Labs” (`game-kit/crosspromo`)

Od wersji `1.6.0`. Darmowa promocja między grami studia, w całości offline: lista gier leży w paczce (`src/games.json`, import `game-kit/games.json`), ikony to emoji, żadnych obrazków ani zapytań do sieci.

```js
const ui = createUI({
  save, i18n, ads, store,
  game: { name: 'Hexpile', version: '1.2.0', appId: 'pl.cuprumlabs.hexpile' }, // appId WYMAGANY
  crossPromo: true            // albo obiekt opcji, patrz niżej
});
ui.showHome({ ... });         // pod przyciskami mały kafelek: ikona, nazwa, opis, „Zobacz”, „×”
ui.showSettings({ ... });     // wiersz „Nasze gry” → okno z pełną listą (bez bieżącej gry)
```

- **`currentAppId` jest wymagany.** `createUI` bierze go z `crossPromo.currentAppId` albo z `game.appId`. Bez niego moduł nie pokazuje nic (pusty kafelek i brak wiersza „Nasze gry”), żeby gra nigdy nie reklamowała samej siebie.
- **Losowanie**: `pick()` zwraca losową **inną** włączoną grę, nigdy tę samą dwa razy z rzędu (`save.data.crossPromo.lastId`). Gry z `enabled: false` (np. Pasjans przed publikacją) są pomijane. Na ekranie startowym gra jest losowana raz na sesję; powrót do menu pokazuje ten sam kafelek.
- **„×”** ukrywa kafelek na 7 dni (`save.data.crossPromo.dismissedAt`, `CROSS_PROMO_DISMISS_MS`). Lista w Ustawieniach zostaje dostępna.
- **Otwieranie sklepu**: na Androidzie najpierw `market://details?id=<appId>`, potem `https://play.google.com/store/apps/details?id=<appId>`. Poza Androidem od razu adres https. Kolejność openerów: `crossPromo.openUrl` (jeśli podany), potem `Capacitor.Plugins.AppLauncher.openUrl`, na końcu `location.href`. Za sukces uznajemy tylko `true` albo `{ completed: true }`; `undefined`, `null` i `{ completed: false }` uruchamiają fallback na https. Gdy natywny opener jest dostępny, ale nie otworzy żadnego adresu (np. brak Sklepu Play), `open()` zwraca `false` i **nie** przechodzi już do `location.href` (żeby WebView nie pokazał błędu `ERR_UNKNOWN_URL_SCHEME` zamiast gry). Bez natywnego openera, przy `location.href`, sprawdzamy po 1,5 s (`fallbackMs`), czy strona nadal jest widoczna; jeśli tak, otwieramy adres https.
- `openUrl` z `createUI` (używany do `mailto:`) **nie** jest przekazywany do crosspromo, bo nie zwraca wyniku. Własny opener podaj w `crossPromo: { openUrl }`.

Opcje `crossPromo` (obiekt): `currentAppId`, `games` (własna lista), `openUrl(url, urls)`, `android` (wymuszenie platformy), `fallbackMs`, `rng`, `now`. Można też podać gotowy obiekt z `createCrossPromo(...)`. Pojedynczy ekran wyłączysz przez `showHome({ crossPromo: false })` lub `showSettings({ ourGames: false })`.

Nowa gra w sklepie: dopisz wpis do `src/games.json` (`id`, `appId`, `name.pl/en`, `desc.pl/en` do 40 znaków, `accent`, `icon`, `enabled`) i wydaj nową wersję game-kit. Grę przed publikacją oznacz `enabled: false`.

## Samouczek z podświetleniem (`createCoachMark`, `showTutorial`)

Od wersji `1.5.0` moduł `game-kit/ui` udostępnia wspólny samouczek z podświetleniem (coach mark) i przyciemnieniem z zaokrąglonym wycięciem:

- **`createCoachMark({ root, i18n, skipLabel })`**:
  - rysuje przyciemnienie z zaokrąglonym wycięciem (`rect` / `hole` z opcjonalnym `radius`) i opcjonalnym dodatkowym obrysem celu (`target`),
  - blokuje dotyk poza wycięciem (delikatnie pulsuje podświetleniem przy błędnym dotknięciu), a dotyk w wycięciu przepuszcza bezpośrednio do gry,
  - wyświetla animowaną dłoń SVG (`hand: 'tap' | { mode: 'tap', x, y } | { mode: 'drag', from, to } | false`), jednozdaniowy dymek (`role="dialog"`, `aria-live="polite"`) ustawiany w wolnym miejscu wokół celu, opcjonalny licznik kroków oraz przycisk **„Pomiń”** (`tutorial.skip`, który zawsze zamyka overlay, nawet bez `onSkip`),
  - omija przeszkody z `avoidRects` (tablica lub funkcja zwracająca prostokąty `{ x, y, w, h }` albo `DOMRect`/`getBoundingClientRect()`), a dymek trzyma się w granicach `safeTop`/`safeBottom` (domyślnie 12 px) oraz `edge` i `gap` (domyślnie 12 i 14 px); automatyczne omijanie HUD/paska nie jest domyślne — trzeba przekazać `avoidRects` albo zwiększyć `safeTop`/`safeBottom`,
  - aktualizuje położenie wycięcia i dymka przy przewijaniu lub zmianie układu przez `coach.updateRect(rect)` (albo bez argumentów przy `rect: () => ...`),
  - szanuje `prefers-reduced-motion: reduce`.
- **`showTutorial(steps, opts)`** (oraz **`ui.showTutorial(steps, opts)`**):
  - obsługuje kroki z `waitFor: ({ next, skip, updateRect, signal }) => Promise` lub ręcznym `tutorial.next()` z gry,
  - po ukończeniu albo kliknięciu **„Pomiń”** ustawia `save.data.tutorialDone = true` (domyślne pole z `KIT_DEFAULTS` w `game-kit/save`) i wywołuje `save.persist()`.

```js
import { createCoachMark, showTutorial } from 'game-kit/ui';

if (!save.data.tutorialDone) {
  const tour = ui.showTutorial([
    {
      rect: () => getRowRect(1),
      hand: () => ({ mode: 'drag', from: cellCenter(0, 1), to: cellCenter(4, 1) }),
      text: 'Przeciągnij palcem przez podświetlony wiersz.',
      waitFor: ({ signal }) => waitForRowDone(signal)
    },
    {
      rect: () => getToolButtonRect('x'),
      target: () => getCellRect(1, 2),
      text: 'Dotknij narzędzia X, aby oznaczyć puste pole.'
      // przejście przez tour.next() wywołane z gry
    }
  ], {
    onComplete: () => startNormalPlay(),
    onSkip: () => startNormalPlay()
  });

  // przy przewijaniu planszy/kamery:
  onScroll(() => tour.updateRect());
}
```

## Test reklam na emulatorze (`release-smoke`, od 1.10.0)

Job `release-smoke` buduje APK release (R8, testowe reklamy Google) i uruchamia go na emulatorze z Google Play Services. Sprawdza, czy **reklamy z game-kit naprawdę działają**, a nie tylko czy gra się uruchamia. Stan bierze z samego game-kit (`ads.status`), bez osobnego wywołania AdMob. Bez tego błąd „Reklama · demo” z 23.12 przeszedł niezauważony.

| Wiersz w logcat (`Capacitor/Console`) | Wynik |
|---|---|
| `CL_SMOKE ads=admob` | sukces |
| `CL_SMOKE ads=admob, consent: …` | sukces (błąd zgody UMP nie wyłącza reklam, zob. 1.8.2) |
| `CL_SMOKE ads=demo` | porażka (atrapa z przeglądarki zamiast AdMob) |
| `CL_SMOKE ads=unavailable: …` | porażka (np. `no AdMob plugin`, `init: …`) |
| brak wiersza przez `SMOKE_ADS_SECONDS` (120 s) | porażka |

Poza reklamami skrypt [`tools/android-smoke.sh`](tools/android-smoke.sh) (na bazie Hexpile i Pourly) kończy się porażką przy błędzie instalacji, crashu (`FATAL EXCEPTION`), ANR gry, oknie błędu gry albo gdy aplikacja nie działa po 30 s. Przy tym toleruje problemy emulatora, które nie są winą gry:
- czeka, aż PID Google Play Services przestanie się zmieniać po starcie emulatora,
- gdy system zabije grę z powodu `dying proc com.google.android.gms`, uruchamia ją jeszcze raz (tylko raz),
- okno ANR **innej** aplikacji (np. launchera) nad `MainActivity` daje ostrzeżenie i zostaje zamknięte,
- workflow zwalnia miejsce na dysku przed bootem emulatora i ponawia boot raz, gdy emulator nie wstanie (plik `SMOKE_STARTED_MARKER` odróżnia timeout bootu od prawdziwej porażki testu).

Jak to działa:
1. `CL_SMOKE=1 npm run build`: `tools/build.js` ustawia stałą `__CL_SMOKE__ = true` i dopisuje `<meta name="cl-smoke" content="1">`. Odmawia przy `ADS_TESTING=false`, więc smoke nigdy nie ładuje prawdziwych reklam. W każdym innym buildzie (debug APK, AAB do Sklepu Play, przeglądarka) flaga jest `false`, a `smokeReport()` nic nie robi. Flaga nie trafia do wydania, bo AAB buduje osobny job bez `CL_SMOKE`.
2. `smokeReport({ ads })` czeka, aż `ads.init()` się skończy (razem ze zgodą, najwyżej 45 s), i raz wypisuje `CL_SMOKE ads=<ads.status>`.
3. `tools/smoke-prepare.mjs` (po `npx cap sync android`) ustawia `android.loggingBehavior = "production"` w **kopii** `android/app/src/main/assets/capacitor.config.json`. Capacitor domyślnie ukrywa `console.log` w buildzie release, więc bez tego wiersz nie dotarłby do logcat. Skrypt sprawdza też, że `dist/` to build smoke z `smokeReport`.
4. `tools/android-smoke.sh` instaluje APK, uruchamia `appId` z tego configu (albo `SMOKE_PKG`) i czyta logcat.

### Wdrożenie w grze

1. Podbij `game-kit` do commita z 1.10.0 (`https://github.com/cuprumlabs-games/game-kit/archive/<commit>.tar.gz`), odśwież `package-lock.json` i sprawdź, że nie ma w nim `git+ssh`.
2. W kodzie gry, zaraz po `ads.init()`:
   ```js
   import { smokeReport } from 'game-kit/smoke';
   ads.init();
   smokeReport({ ads }); // no-op poza buildem CL_SMOKE=1
   ```
3. Skrypt `build` musi korzystać z `node node_modules/game-kit/tools/build.js`. Gra z własnym `tools/build.js` (Hexpile, Snapblok) dopisuje to samo co game-kit: `__CL_SMOKE__: process.env.CL_SMOKE === '1' ? 'true' : 'false'` w `define`, `<meta name="cl-smoke" content="1">` w `<head>` buildu smoke i odmowę przy `ADS_TESTING=false`.
4. Skopiuj [`ci/release-smoke.yml`](ci/release-smoke.yml) do `.github/workflows/release-smoke.yml`. Działa bez zmian: nazwa artefaktu bierze się z nazwy repo, pakiet z `capacitor.config`, limit czasu wynosi 75 minut, a uruchamiają go `workflow_dispatch` i tagi `v*`. Podpis to jednorazowy klucz z joba, więc nie potrzeba sekretów.
5. Gry, które mają już job `release-smoke` w `android.yml` (Hexpile, Pourly): usuń go razem z własnym `tools/android-smoke.sh`, a w Hexpile także natywny `ADS_SMOKE` / `-PadsSmoke` i `HEXPILE_SMOKE`. Zastępuje je nowy workflow.
6. Uruchom „Release smoke” ręcznie (Actions → Run workflow) i sprawdź w logu `game-kit ads status after …s: admob` oraz `SMOKE OK`.

Zmienne skryptu: `SMOKE_PKG`, `SMOKE_ACTIVITY` (`.MainActivity`), `SMOKE_WATCH_SECONDS` (30), `SMOKE_ADS_SECONDS` (120), `SMOKE_GMS_WAIT_SECONDS` (120), `SMOKE_GMS_STABLE_SECONDS` (30), `SMOKE_CAP_CONFIG`, `SMOKE_STARTED_MARKER`. Testy skryptu na przykładowych logach (sukces, `demo`, `unavailable`, ANR launchera, `dying proc`, crash) są w `tests/androidSmoke.test.js` i używają podstawionego `adb` z `tests/fixtures/fake-adb`.

## CI Android (`templates/android.yml`)

Szablon [`templates/android.yml`](templates/android.yml) używa `actions/upload-artifact@v5`, ogranicza liczbę i czas przechowywania artefaktów (oszczędzając miesięczny limit 500 MB na GitHub Free) oraz nie psuje wyniku buildu przy przepełnieniu magazynu artefaktów.

| Zdarzenie | Debug APK | Release AAB (gdy `HAS_KEYSTORE == 'true'`) |
|---|---|---|
| `pull_request` (`main`) | tak (`retention-days: 2`) | nie |
| `workflow_dispatch` | tak (`retention-days: 2`) | nie |
| `push` na `main` | nie | tak (`retention-days: 7`, używany przez `studio/automation/play-release.sh`) |
| `push` tag `v*` | nie | tak (`retention-days: 7`, `ADS_TESTING=false`) |

- **Odporność na limit miejsca:** oba kroki `actions/upload-artifact@v5` mają `continue-on-error: true`, dzięki czemu o wyniku joba decydują testy i kompilacja, a nie quota artefaktów. Gdy którykolwiek upload nie powiedzie się (`steps.<id>.outcome == 'failure'`), końcowy krok dopisuje ostrzeżenie do `$GITHUB_STEP_SUMMARY` i logu (`::warning::`).
- **Kompilacja na `main`/tagach:** krok `Debug APK` (`./gradlew assembleDebug`) uruchamia się przy `pull_request`, `workflow_dispatch` lub gdy brak keystore (`HAS_KEYSTORE != 'true'`), żeby nie budować nieużywanego APK na `main`/tagach z aktywnym podpisywaniem AAB.

### Jak przenieść zmianę do gry

1. **Porównaj pliki zamiast nadpisywać w ciemno:** zestaw `templates/android.yml` z `.github/workflows/android.yml` w repozytorium gry (np. `diff -u`).
2. **Nie usuwaj dodatkowych jobów i kroków gry:** wiele gier ma własne joby lub kroki (np. stary `release-smoke` w Hexpile, który zastępuje [`ci/release-smoke.yml`](ci/release-smoke.yml), konfigurację `GH_PAT`, własną nazwę artefaktu). Zostaw je bez zmian — jedynie w ich krokach `upload-artifact` dopisz `retention-days` oraz `continue-on-error: true` (i zaktualizuj wersję akcji do `@v5`).
3. **Zaktualizuj kroki w jobie `build`:**
   - przełącz `actions/upload-artifact` na `@v5`,
   - dla kroku uploadu Debug APK dodaj `id: upload-debug-apk`, `if: github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'`, `retention-days: 2` oraz `continue-on-error: true` (a przy `./gradlew assembleDebug` opcjonalnie ten sam warunek `|| env.HAS_KEYSTORE != 'true'`),
   - dla kroków `Release AAB (signed)` oraz uploadu Release AAB ustaw `if: github.event_name == 'push' && env.HAS_KEYSTORE == 'true'` (żeby AAB powstawał tylko z `main` i tagów `v*` dla `play-release.sh`, a nie przy `workflow_dispatch`), do kroku uploadu dodaj `id: upload-release-aab`, `retention-days: 7` oraz `continue-on-error: true`,
   - dopisz na końcu joba krok ostrzegający w `$GITHUB_STEP_SUMMARY`, gdy `steps.upload-debug-apk.outcome == 'failure' || steps.upload-release-aab.outcome == 'failure'`.

## Wersjonowanie

Zmiany łamiące API → nowa wersja główna (`v2.0.0`). Gry przypinają zależność do archiwum commita (`https://github.com/cuprumlabs-games/game-kit/archive/<commit>.tar.gz`) i aktualizują ją świadomie (obecnie `1.11.1`).

Snapblok ma na razie własną kopię tych modułów (nie zmieniamy działającej gry przed publikacją). Po wydaniu przejdzie na `game-kit`.
