# game-kit

Wspólne moduły gier Cuprum Labs, wydzielone ze [Snapbloka](https://github.com/cuprumlabs-games/snapblok). Każda nowa gra korzysta z nich zamiast pisać to samo od nowa. Zasady całego studia: [studio/STUDIO.md](https://github.com/cuprumlabs-games/studio/blob/main/STUDIO.md).

| Moduł | Import | Co daje |
|---|---|---|
| save | `game-kit/save` | `createSave({ key, defaults })`: profil w localStorage, monety, dzienny prezent |
| i18n | `game-kit/i18n` | `createI18n({ dicts })`: PL/EN + wspólne teksty sklepu, ustawień i reklam (`src/strings.js`) |
| ads | `game-kit/ads` | `createAds({ config, save, t })`: AdMob + RODO (UMP), pacing reklam, rewarded, mock w przeglądarce |
| iap | `game-kit/iap` | `createStore({ products, keys, save })`: RevenueCat, consumable/non-consumable, przywracanie |
| ui | `game-kit/ui` | `createUI(...)`: HUD z licznikiem, ekran startowy, pauza, koniec gry, sklep (motywy + produkty), ustawienia, zgłoszenie błędu, toasty |
| audio | `game-kit/audio` | `Sound` (WebAudio, bez plików), `makeHaptics` (Capacitor Haptics / vibrate) |
| fx | `game-kit/fx` | cząsteczki, konfetti, napisy, błyski, fale, shake, easing |
| gfx | `game-kit/gfx` | błyszczące sprite'y klocków, kolory, `roundRect`, cache |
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
"dependencies": { "game-kit": "github:cuprumlabs-games/game-kit#v1.1.0" },
"devDependencies": { "esbuild": "^0.28.0" }
```

```js
import 'game-kit/styles.css';
import { createSave } from 'game-kit/save';
import { createI18n } from 'game-kit/i18n';
import { createAds } from 'game-kit/ads';
import { createStore } from 'game-kit/iap';
import { createUI } from 'game-kit/ui';

const save = createSave({ key: 'mojagra.v1', defaults: { best: 0, theme: 'neon', themes: ['neon'] } });
const i18n = createI18n({ dicts: { pl, en } });
i18n.setLang(save.data.settings.lang || i18n.detect());
const ads = createAds({ config: ADS, save, t: i18n.t });
const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save });
const ui = createUI({
  save, i18n, ads, store, sound, themes: THEMES, renderThemePreview,
  game: { name: 'MojaGra', version: '1.0.0', context: () => `level=${level}` }
});
```

## Zgłaszanie błędów (e-mail)

Od wersji `1.1.0` ekran ustawień (`ui.showSettings`) ma przycisk **„Zgłoś błąd”** (nad „Prywatność i reklamy”), który otwiera okno `ui.showBugReport`:

- **`createUI({ ..., game, supportEmail, bugReport })`**:
  - `game`: `{ name, version, context }` — `context` może być stringiem, obiektem prostym lub funkcją `() => ...` (np. numer poziomu).
  - `supportEmail`: domyślnie `'games@cuprumlabs.pl'`.
  - `bugReport`: domyślnie `true`; ustaw `false` w `createUI` lub w `ui.showSettings({ onClose, bugReport: false })`, aby ukryć przycisk w ustawieniach.
- **`ui.showBugReport({ gameName, version, context, onClose })`**: otwiera overlay bezpośrednio (można podać inne dane niż w `createUI`).
- **Format `mailto:`**: temat `[<gameName> <version>] Zgłoszenie błędu`, treść z opisem gracza, opcjonalnym urządzeniem i danymi technicznymi pod kreską (`Gra`, `Wersja`, `Język`, `Platforma`, skrócony `userAgent`, rozmiar ekranu, opcjonalny `context`). Adres, temat i treść są kodowane przez `encodeURIComponent`, a opis jest przycinany tak, by cały URL nie przekroczył ok. 1800 znaków. Nie dołącza zapisu gry (`save`), ID reklamowych ani danych osobowych.
- **Otwieranie w przeglądarce i Capacitor (Android WebView)**: domyślnie wywołuje `window.location.href = url`, co w przeglądarce oraz w standardowym `BridgeWebViewClient` Capacitora przechwytuje schemat `mailto:` i uruchamia natywną intencję `Intent.ACTION_VIEW` bez dokładania wtyczek czy `<queries>` w `AndroidManifest.xml`. Jeśli gra ma zarejestrowany `Capacitor.Plugins.AppLauncher.openUrl` (`@capacitor/app-launcher`) lub `App.openUrl`, `ui.js` używa go w pierwszej kolejności i w razie niepowodzenia wraca do `window.location.href`. Przy aktualizacji gry warto potwierdzić otwarcie klienta poczty w debugowym APK na urządzeniu.

### Prywatne repo a GitHub Actions

`game-kit` jest prywatny, więc `npm ci` w Actions innego repo nie pobierze go bez tokenu. Do wyboru:
1. **Ustawić `game-kit` jako publiczny.** Najprościej. Nie ma tu nic tajnego: identyfikatory reklam i klucze są w repo gier.
2. Albo dodać w każdej grze sekret `GH_PAT` (token tylko do odczytu `game-kit`) i przed `npm ci` w workflow:
   ```yaml
   - run: git config --global url."https://x-access-token:${{ secrets.GH_PAT }}@github.com/".insteadOf "https://github.com/"
   ```

## Wersjonowanie

Zmiany łamiące API → nowa wersja główna (`v2.0.0`). Gry przypinają wersję (`#v1.0.0`) i aktualizują ją świadomie.

Snapblok ma na razie własną kopię tych modułów (nie zmieniamy działającej gry przed publikacją). Po wydaniu przejdzie na `game-kit`.
