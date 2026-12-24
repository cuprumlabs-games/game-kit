# Wyświetlanie bez ramki (edge-to-edge) i bezpieczne marginesy (od 1.11.0)

Zgłoszenie #31. Play Console (Miedziak, produkcja): „Wyświetlanie bez ramki może być niedostępne w przypadku niektórych użytkowników”. Od Androida 15 aplikacja z `targetSdk` ≥ 35 jest rysowana pod paskiem stanu, wcięciem aparatu i paskiem nawigacji. Nasze gry mają już `targetSdkVersion = 36` (Snapblok, Hexpile, Pourly).

## Co robi game-kit

| Warstwa | Co | Gdzie |
|---|---|---|
| CSS | `--cl-inset-top/right/bottom/left` = większa z wartości `env(safe-area-inset-*)` i `--safe-area-inset-*` (Capacitor 8 SystemBars, liczone z `WindowInsetsCompat`). Stare nazwy `--safe-top/bottom` działają dalej, doszły `--safe-left/right`. HUD, nakładki (ekran startowy, pauza, koniec gry, sklep, ustawienia, zgłoszenie błędu, „Nasze gry”, aktualizacja), toasty i atrapa reklamy trzymają się marginesów ze wszystkich czterech stron. | `src/styles.css` |
| JS | `readSafeInsets()` → `{ top, right, bottom, left }` w px (do układu planszy na canvasie), `setSafeInsets()` / `clearSafeInsets()` (testy, zrzuty, własny mostek), `patchViewportMeta()`, `hasViewportFitCover()`. | `game-kit/insets` |
| Samouczek | Dymek omija paski: domyślne `safeTop`/`safeBottom` = 12 px + margines, do tego `safeLeft`/`safeRight` (wcięcie w poziomie). Jawne `safeTop`/`safeBottom` dalej wygrywają. | `src/tutorial.js` |
| Build | Ostrzeżenie, gdy `index.html` nie ma `viewport-fit=cover` (bez tego `env()` daje 0). | `tools/build.js` |
| Android | Instalator `install-edge-to-edge.mjs` (niżej). | `tools/` |
| Kontrola | Zrzuty z symulowanymi paskami i automatyczne sprawdzenie, czy nic klikalnego nie wchodzi pod paski. | `tools/screens-edge-to-edge.mjs`, `docs/screens/` |

### Dlaczego bez własnego mostka w Javie

Capacitor 8 ma wbudowaną wtyczkę `SystemBars` (włączoną domyślnie). Słucha `WindowInsetsCompat` (paski systemowe + wcięcie) i:
- na WebView ≥ 140 z `viewport-fit=cover` przekazuje marginesy do WebView (działa `env()`) i wstrzykuje je też jako `--safe-area-inset-*`;
- na starszym WebView albo bez `viewport-fit=cover` dodaje padding do widoku okna (gra nie wchodzi pod paski), a `env()` i `--safe-area-inset-*` są wtedy 0.

W obu przypadkach `max(env(), var(--safe-area-inset-*))` daje poprawną wartość bez podwójnego liczenia. Osobny mostek `WindowInsetsCompat` → `--cl-inset-*` powtarzałby to samo. Gdyby kiedyś był potrzebny (np. `insetsHandling: "disable"`), wystarczy wywołać z Javy `setSafeInsets()` albo ustawić `--cl-inset-*` na `<html>`, CSS już z nich korzysta.

## Instalator w grze

```bash
node node_modules/game-kit/tools/install-edge-to-edge.mjs            # android/ obok package.json
node node_modules/game-kit/tools/install-edge-to-edge.mjs android --bg '#170f38'
node node_modules/game-kit/tools/install-edge-to-edge.mjs --style light   # jasna gra: ciemne ikony
npm run build && npx cap sync android
```

Można go uruchamiać wiele razy.

### Styl pasków: `--style light|dark|auto` (od 1.11.1)

| `--style` | Dla gier | `MainActivity` | `SystemBars.style` |
|---|---|---|---|
| `dark` | z ciemnym tłem (Snapblok `#0d0a24`, Hexpile) — jasne ikony | `SystemBarStyle.dark(Color.TRANSPARENT)` dla obu pasków | `"DARK"` |
| `light` | z jasnym tłem (Pixgrid `#f6f2ea`, Screwtopia) — ciemne ikony | `SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)` dla paska stanu, `SystemBarStyle.light(Color.TRANSPARENT, 0x801b1b1b)` dla nawigacji | `"LIGHT"` |
| `auto` (domyślnie) | wybiera `light` albo `dark` z koloru tła: `--bg`, a bez niego `android.backgroundColor` / `backgroundColor` z `capacitor.config.json` | | |

`auto` liczy jasność (luma Rec. 601 na wartościach sRGB: `0.299·R + 0.587·G + 0.114·B`, kanał alfa pomijany). Powyżej 0.5 → `light`. Przy tle z gradientem albo obrazkiem, gdzie kolor tła nie oddaje tego, co jest pod paskami, podaj `--style` wprost.

Ponowne uruchomienie z innym stylem podmienia wywołanie `EdgeToEdge.enable(this, SystemBarStyle…, SystemBarStyle…);` w miejscu (bez dublowania) i przełącza `SystemBars.style`. Wywołania w innej postaci (np. `EdgeToEdge.enable(this)` albo rozbite na kilka linii) i podwójne wywołania instalator zostawia i wypisuje ostrzeżenie z gotową linią do wklejenia. Inną wartość `SystemBars.style` (np. `DEFAULT`) zastępuje i też ostrzega.

Kroki:
1. `MainActivity.java`: `EdgeToEdge.enable(…)` w wybranym stylu (tabela wyżej) zaraz po `super.onCreate` (po `setContentView` z `BridgeActivity`, więc motyw go nie nadpisze). Dzięki temu Android 10–14 wygląda jak 15+: przezroczyste paski i ikony w kolorze pasującym do gry. Jednolinijkowe wywołania wycofanych API (`setStatusBarColor`, `setNavigationBarColor`, `setDecorFitsSystemWindows`, `layoutInDisplayCutoutMode`, `SYSTEM_UI_FLAG_*`, `FLAG_TRANSLUCENT_*`, `FLAG_LAYOUT_NO_LIMITS`) zakomentowuje, o pozostałych wypisuje ostrzeżenie z numerem linii. Działa razem z `install-age-signals.mjs` (`registerPlugin` przed `super.onCreate`, `EdgeToEdge` po).
2. `app/build.gradle`: `implementation "androidx.activity:activity:$androidxActivityVersion"` (Capacitor ma tę bibliotekę jako `implementation`, więc gra jej nie widzi przy kompilacji).
3. `res/values/styles.xml`: usuwa `android:statusBarColor`, `android:navigationBarColor`, `android:navigationBarDividerColor`, `android:windowTranslucentStatus/Navigation`, `android:windowLayoutInDisplayCutoutMode`, `android:windowOptOutEdgeToEdgeEnforcement`. W `AppTheme.NoActionBar` ustawia `android:windowBackground` na kolor gry (`res/values/game_kit_edge_to_edge.xml`, kolor z `capacitor.config.json` → `android.backgroundColor` albo `--bg`). Ten kolor widać pod paskami, gdy Capacitor dodaje padding (stary WebView). Wcześniej był tam biały albo czarny kolor motywu DayNight.
4. `AndroidManifest.xml`: `android:appCategory="game"` w `<application>`. Ostrzega przy `android:resizeableActivity="false"`.
5. `capacitor.config.json`: `plugins.SystemBars.style = "DARK"` albo `"LIGHT"` zgodnie ze stylem (domyślne `DEFAULT` zależy od motywu telefonu, więc ikony mogły zlewać się z grą) i `initialViewportFitValueHint = "cover"` (bez przeskoku układu przy starcie). Pozostałych własnych wartości nie nadpisuje. Ostrzega przy `insetsHandling: "disable"`.
6. `index.html`: dopisuje `viewport-fit=cover` do `<meta name="viewport">`.

## Czego nie da się zmienić (biblioteki zewnętrzne)

Sprawdzone w źródłach w `node_modules` Hexpile (Capacitor 8.6.3, `@capacitor-community/admob` 8.5.1). Biblioteki zamknięte opisane z dokumentacji, bez dekompilacji.

| Biblioteka | Co wywołuje | Co z tym robimy |
|---|---|---|
| Capacitor 8 (`@capacitor/android`, `SystemBars`, `BridgeActivity`) | Brak `setStatusBarColor`/`setNavigationBarColor`/trybu wcięcia. Używa `WindowInsetsCompat`, `WindowInsetsControllerCompat` i `decorView.setBackgroundColor(windowBackground)`. | Nic, to właściwe API. Konfiguracja przez `capacitor.config.json` (instalator). |
| `androidx.activity` `EdgeToEdge.enable` | Na API < 35 sam ustawia przezroczyste paski przez `setStatusBarColor`/`setNavigationBarColor` (z kontrolą wersji). Play Console potrafi wtedy wskazać `androidx.activity.EdgeToEdgeApi2x`. | To rozwiązanie zalecane przez Google, na Androidzie 15+ te wywołania są pomijane. Wpis można zignorować. |
| `@capacitor-community/admob` 8.5.1 | `BannerExecutor` czyta `FLAG_FULLSCREEN` (tylko banery, których nie używamy) i ma własny listener `WindowInsetsCompat`. | Nic. Kod jest w bibliotece, ale bez banerów się nie wykonuje. Podbijać wtyczkę razem z Capacitorem. |
| Google Mobile Ads SDK (`play-services-ads`, `AdActivity`) i Unity Ads (mediacja) | Pełnoekranowe aktywności reklam same ustawiają paski i tryb wcięcia (kod zamknięty). | Nic poza aktualizacją SDK. Reklama pełnoekranowa i tak zasłania grę. |
| `androidx.core:core-splashscreen` (motyw `Theme.SplashScreen`) | Na API < 31 może kolorować paski w czasie ekranu startowego. | Nic. Po starcie obowiązuje `AppTheme.NoActionBar`. |
| `@capacitor/status-bar`, `@capacitor/splash-screen` | `StatusBar.setBackgroundColor` / `setOverlaysWebView` korzystają z wycofanych API i na Androidzie 15+ nic nie robią. | Gry ich nie mają i nie powinny dodawać. Do stylu pasków służy `SystemBars` z Capacitora. |

W szczegółach zalecenia Play Console wypisuje klasy, które wywołują wycofane API. Jeśli są to tylko `com.google.android.gms.ads.*`, `com.unity3d.*`, `androidx.activity.*` albo `androidx.core.splashscreen.*`, w grze nie ma nic więcej do zrobienia.

## Duże ekrany (Android 16) i pozostałe zalecenia

- **Orientacja i zmiana rozmiaru**: przy `targetSdk 36` Android 16 na ekranach ≥ 600 dp (tablety, rozłożone składaki) ignoruje `screenOrientation`, `resizeableActivity`, `minAspectRatio`/`maxAspectRatio`. **Gry są z tego wyłączone** na podstawie `android:appCategory="game"`, który dodaje instalator. Play Console może dalej pokazywać zalecenie „Usuń ograniczenia orientacji i zmiany rozmiaru”, ale dla gier jest ono tylko informacją. `portrait` na telefonach dalej działa. Mimo to układ powinien znosić poziomy ekran i zmianę rozmiaru: `configChanges` w szablonie Capacitora obejmuje `screenSize|smallestScreenSize|screenLayout`, więc aktywność się nie odtwarza, a WebView dostaje zwykły `resize`.
- **Wycofane API**: tabela wyżej. W naszym kodzie natywnym (MainActivity Snapbloka, Hexpile, Pourly, `AgeSignalsPlugin.java`) nie ma żadnego z nich.

## Jak sprawdzić

- `npm test` w game-kit: CSS, `game-kit/insets`, instalator na przykładowym projekcie (`tests/edgeToEdge.test.js`), dymek samouczka (`tests/tutorial.test.js`).
- Zrzuty i automatyczna kontrola: `node tools/screens-edge-to-edge.mjs --playwright <ścieżka do node_modules/playwright>` (Chromium, symulowane paski: gesty + punch-hole, 3 przyciski + notch, poziomo z wcięciem). Wyniki w `docs/screens/`. To **nie** emulator, tylko te same zmienne `--cl-inset-*`, których używa CSS.
- Na emulatorze API 35 (w każdej grze po wdrożeniu): Opcje programisty → „Wycięcie w ekranie” (punch-hole, wysokie), Ustawienia → System → Nawigacja (gesty / 3 przyciski), obrót na tablecie API 36. Pauza, monety, „Zamknij” w sklepie i przyciski na dole nie mogą wchodzić pod paski, a ikony paska stanu mają być jasne na ciemnej grze i ciemne na jasnej.
