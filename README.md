# game-kit

Wspólne moduły gier Cuprum Labs, wydzielone ze [Snapbloka](https://github.com/cuprumlabs-games/snapblok). Każda nowa gra korzysta z nich zamiast pisać to samo od nowa. Zasady całego studia: [studio/STUDIO.md](https://github.com/cuprumlabs-games/studio/blob/main/STUDIO.md).

| Moduł | Import | Co daje |
|---|---|---|
| save | `game-kit/save` | `createSave({ key, defaults })`: profil w localStorage, monety, dzienny prezent |
| i18n | `game-kit/i18n` | `createI18n({ dicts })`: PL/EN + wspólne teksty sklepu, ustawień i reklam (`src/strings.js`) |
| ads | `game-kit/ads` | `createAds({ config, save, t })`: AdMob + RODO (UMP), pacing reklam, rewarded, mock w przeglądarce |
| iap | `game-kit/iap` | `createStore({ products, keys, save })`: RevenueCat, consumable/non-consumable, przywracanie |
| ui | `game-kit/ui` | `createUI(...)`: HUD z licznikiem, ekran startowy, pauza, koniec gry, sklep (motywy + produkty), ustawienia, zgłoszenie błędu, toasty |
| update | `game-kit/update` | `createUpdater({ ui, i18n, save })`: okno „Dostępna nowa wersja” (Google Play In-App Updates, tryb *flexible*) |
| review | `game-kit/review` | `createReview({ save, plugin, ui, isPlaying })`: prośba o ocenę w Sklepie Play (Google Play In-App Review) |
| audio | `game-kit/audio` | `Sound` (WebAudio, bez plików), `makeHaptics` (Capacitor Haptics / vibrate) |
| fx | `game-kit/fx` | cząsteczki, konfetti, napisy, błyski, fale, shake, easing |
| gfx | `game-kit/gfx` | błyszczące sprite'y klocków, kolory, `roundRect`, cache |
| telemetry | `game-kit/telemetry` | `createTelemetry(...)`: błędy JS + zdarzenia postępu, kolejka offline, paczki |
| styles | `game-kit/styles.css` | wygląd overlayów, przycisków, sklepu, czcionka Baloo 2 (OFL) |
| build | `node node_modules/game-kit/tools/build.js` | jeden plik `dist/index.html` (JS, CSS, czcionki inline); `ADS_TESTING=false` dla wydania |
| CI | `templates/android.yml` | GitHub Actions: APK do testów + podpisany AAB, prawdziwe reklamy tylko z tagu `v*` |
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
import { InAppReview } from '@capacitor-community/in-app-review';
import { createSave } from 'game-kit/save';
import { createI18n } from 'game-kit/i18n';
import { createAds } from 'game-kit/ads';
import { createStore } from 'game-kit/iap';
import { createUI } from 'game-kit/ui';
import { createUpdater } from 'game-kit/update';
import { createReview } from 'game-kit/review';

const save = createSave({ key: 'mojagra.v1', defaults: { best: 0, theme: 'neon', themes: ['neon'] } });
const i18n = createI18n({ dicts: { pl, en } });
i18n.setLang(save.data.settings.lang || i18n.detect());
const ads = createAds({ config: ADS, save, t: i18n.t });
const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save });
const ui = createUI({
  save, i18n, ads, store, sound, themes: THEMES, renderThemePreview,
  game: { name: 'MojaGra', appId: 'pl.cuprumlabs.mojagra', context: () => `level=${level}` }
});
const updater = createUpdater({ ui, i18n, save });
const review = createReview({ save, plugin: InAppReview, ui, isPlaying: () => playing });
// po pokazaniu ekranu startowego (ui.showHome):
updater.check(); // przy domyślnym autoCheck: true w createUI uruchamia się też automatycznie
// po pozytywnym momencie (wygrany poziom, nowy rekord), poza rozgrywką i bez otwartego okna:
function onLevelWin() {
  playing = false;
  review.maybeAsk({ reason: 'win' });
}
```

## Zgłaszanie błędów (e-mail)

Od wersji `1.1.0` ekran ustawień (`ui.showSettings`) ma przycisk **„Zgłoś błąd”** (nad „Prywatność i reklamy”), który otwiera okno `ui.showBugReport`:

- **`createUI({ ..., game, supportEmail, bugReport })`**:
  - `game`: `{ name, version, appId, context }` — `context` może być stringiem, obiektem prostym lub funkcją `() => ...` (np. numer poziomu).
  - **Wersja gry**: **nie importuj `package.json`** w kodzie gry (cały plik trafiłby do `dist/index.html`). `tools/build.js` definiuje stałą `__APP_VERSION__` (`process.env.VERSION_NAME` z CI, a jeśli brak — `version` z `package.json` gry), której `createUI` używa jako domyślnej `game.version`. Na Androidzie, gdy w grze dostępne jest `@capacitor/app` (np. `import '@capacitor/app'`), `createUI` dodatkowo nadpisuje ją wartością `App.getInfo().version`.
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
  - Okno pojawia się **wyłącznie wtedy, gdy ekran startowy (`ui.showHome`) jest nadal otwarty** (`ui.isHomeVisible()`). Jeśli gracz zdążył już wejść do gry przed odpowiedzią Google Play, okno pokaże się dopiero przy kolejnym `showHome`.
  - **„Aktualizuj”** uruchamia pobieranie w tle w trybie *flexible*, pokazuje postęp, a po pobraniu zmienia przycisk na **„Uruchom ponownie”** (`completeFlexibleUpdate()`). Gracz może też ukryć okno przyciskiem **„Później”** w trakcie pobierania i wrócić do niego po zakończeniu pobierania.
  - **„Później”** wycisza okno dla tej konkretnej wersji (`availableVersionCode`) na **24 h** (zapis w `save.data.updateDismissed`). Nowsza wersja lub upływ 24 h ponownie pokaże okno.
  - **Web, brak wtyczki, brak internetu, błąd API**: `check()` nic nie robi, nie pokazuje okna i nie rzuca błędów.
- **Ograniczenie**: Google Play In-App Updates działa **wyłącznie dla instalacji ze Sklepu Play** (produkcja, test otwarty, test zamknięty, test wewnętrzny). **Nie zadziała** dla debugowego APK pobranego z GitHub Actions ani ręcznie wgranego przez `adb install`, ponieważ aplikacja musi być zainstalowana przez Sklep Play i mieć w Sklepie wyższy `versionCode`.
- **Jak sprawdzić na telefonie (test zamknięty)**:
  1. Zainstaluj grę na telefonie z aktywnej ścieżki **testu zamkniętego** w Google Play (z niższym `versionCode`).
  2. Wgraj do tej samej ścieżki testu zamkniętego nowy podpisany AAB z wyższym `versionCode` i poczekaj, aż aktualizacja będzie dostępna dla testerów.
  3. Uruchom wcześniej zainstalowaną wersję gry — po pojawieniu się ekranu startowego powinno wyświetlić się okno „Dostępna nowa wersja”.
  4. Zweryfikuj **„Później”** (brak ponownego okna przez 24 h) oraz **„Aktualizuj”** → **„Uruchom ponownie”** (pobranie w tle i restart do nowej wersji).

## Prośba o ocenę w Sklepie Play (`game-kit/review`)

Od wersji `1.3.0` gra może prosić o ocenę w Sklepie Play systemowym oknem **Google Play In-App Review** po pozytywnych momentach (wygrany poziom, nowy rekord), bez męczenia gracza.

- **Wybór wtyczki — `@capacitor-community/in-app-review`**: oficjalna wtyczka społeczności Capacitora (zastąpiła wycofane `capacitor-rate-app`), aktywnie rozwijana dla aktualnego Capacitora (v8), wywołująca natywne API `InAppReview.requestReview()` (Google Play In-App Review na Androidzie i StoreKit na iOS) bez własnego UI i bez dodatkowych uprawnień.
- **Instalacja w grze**:
  ```bash
  npm i @capacitor-community/in-app-review
  npx cap sync android
  ```
- **Wpięcie w `src/main.js`** (`tools/build.js` buduje w formacie `iife`, więc bez top-level `await`):
  ```js
  import { InAppReview } from '@capacitor-community/in-app-review';
  import { createReview } from 'game-kit/review';

  const ui = createUI({
    save, i18n, ads, store, sound,
    game: { name: 'MojaGra', appId: 'pl.cuprumlabs.mojagra' }
  });
  const review = createReview({
    save,
    plugin: InAppReview,
    ui,
    isPlaying: () => state === 'playing'
    // opcjonalne progi (wartości domyślne):
    // minDays: 3, minMoments: 5, cooldownDays: 30, maxPrompts: 3
  });

  // Po wygranym poziomie / nowym rekordzie (gdy nie trwa już rozgrywka i nie ma otwartego okna):
  function onWin() {
    state = 'idle';
    review.maybeAsk({ reason: 'win' });
  }
  ```
  Uwaga: `ui.hasOpenOverlay()` blokuje prośbę także wtedy, gdy otwarte jest okno końca gry (`ui.showGameOver`). Wywołuj `maybeAsk` przed pokazaniem overlayu albo po jego zamknięciu (np. w `onAgain` / `onHome`).
- **Kiedy wyświetla się prośba** (`review.maybeAsk({ reason })` wywołuje `requestReview()` tylko gdy spełnione są wszystkie warunki naraz):
  - gra była uruchomiona w co najmniej **3 różnych dniach** (`minDays: 3`),
  - gracz ukończył co najmniej **5 pozytywnych momentów** (`minMoments: 5`, licznik w `save.data.review.moments`),
  - od ostatniej prośby minęło **≥ 30 dni** (`cooldownDays: 30`) i było ich łącznie **≤ 3** (`maxPrompts: 3`),
  - nie trwa właśnie rozgrywka (`isPlaying`) ani nie jest otwarte inne okno `game-kit` (`ui.hasOpenOverlay()` / `.overlay`).
- **Zasady Google Play**: moduł **nie wyświetla** własnego okna „Czy podoba Ci się gra?” (Google zabrania filtrowania ocen). Wywoływane jest wyłącznie systemowe okno Google Play; brak informacji zwrotnej, czy gracz ocenił lub czy okno się pojawiło, jest normalny.
- **Web, brak wtyczki, offline, błąd API**: `maybeAsk()` nic nie robi, nie zużywa limitu próśb i nie rzuca błędów.
- **Przycisk „Oceń grę” w Ustawieniach**: gdy podasz `game: { appId: '...' }` w `createUI`, na ekranie Ustawień pojawia się opcjonalny wiersz **„Oceń grę”**, który otwiera `market://details?id=<appId>` z fallbackiem na `https://play.google.com/store/apps/details?id=<appId>` (można go wyłączyć przez `rate: false`).
- **Jak sprawdzić na telefonie**:
  1. **In-App Review działa wyłącznie dla aplikacji zainstalowanych ze Sklepu Play** (test wewnętrzny, zamknięty, otwarty lub produkcja) — nie zadziała w debugowym APK z GitHub Actions ani wgranym przez `adb install`.
  2. Wgraj podpisany AAB na ścieżkę **testu wewnętrznego** w Google Play Console i zainstaluj grę na telefonie z linku testowego (kontem testera, które nie wystawiło jeszcze oceny ani nie wyczerpało limitu Google).
  3. Osiągnij progi (w buildzie testowym można tymczasowo ustawić `minDays: 1, minMoments: 1`) i wywołaj pozytywny moment poza rozgrywką i bez otwartego okna. **Uwaga:** nawet w teście wewnętrznym okno systemowe może się nie pokazać (Google Play stosuje limity kwotowe i buforowanie) — to normalne zachowanie API.
  4. W Ustawieniach sprawdź przycisk **„Oceń grę”** — powinien otworzyć kartę gry w aplikacji Sklep Play (`market://`) lub w przeglądarce (`https://`).

### Prywatne repo a GitHub Actions

`game-kit` jest prywatny, więc `npm ci` w Actions innego repo nie pobierze go bez tokenu. Do wyboru:
1. **Ustawić `game-kit` jako publiczny.** Najprościej. Nie ma tu nic tajnego: identyfikatory reklam i klucze są w repo gier.
2. Albo dodać w każdej grze sekret `GH_PAT` (token tylko do odczytu `game-kit`) i przed `npm ci` w workflow:
   ```yaml
   - run: git config --global url."https://x-access-token:${{ secrets.GH_PAT }}@github.com/".insteadOf "https://github.com/"
   ```

### Telemetria (`game-kit/telemetry`)

Anonimowe zdarzenia postępu oraz wyłapywanie błędów JS (`window.onerror`, `unhandledrejection`) bez danych osobowych i bez identyfikatora reklamowego (tylko losowy UUID instalacji w `localStorage`).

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
- **Limity i kolejka**: maks. 8 pól w `props` (wyłącznie skończone liczby i krótkie napisy do 128 znaków), kolejka offline w `localStorage` (maks. 200 zdarzeń), paczki po maks. 50 zdarzeń, maks. 500 zdarzeń dziennie na instalację.
- **Wysyłka**: co 30 s oraz przy `visibilitychange=hidden` (`navigator.sendBeacon` z fallbackiem na `fetch(..., { keepalive: true })`).
- **Backend n8n + Postgres**: schemat tabel i indeksów w [`tools/telemetry.sql`](tools/telemetry.sql), gotowy workflow do importu w [`tools/n8n-telemetry.json`](tools/n8n-telemetry.json) (po imporcie uzupełnij credentiale Postgres i Telegram oraz zmienne środowiskowe `TELEMETRY_PANEL_KEY` i `TELEGRAM_CHAT_ID`).

## Wersjonowanie

Zmiany łamiące API → nowa wersja główna (`v2.0.0`). Gry przypinają wersję (`#v1.0.0`) i aktualizują ją świadomie.

Snapblok ma na razie własną kopię tych modułów (nie zmieniamy działającej gry przed publikacją). Po wydaniu przejdzie na `game-kit`.
