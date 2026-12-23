# Status game-kit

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
