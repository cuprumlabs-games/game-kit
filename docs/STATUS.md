# Status game-kit

## #18 Play Age Signals (Brazylia, ECA Digital): moduł wieku i blokada zakupów dla nieletnich — [x] zrobione (1.6.0, 2026-12-22)

Zrobione:
- `src/age.js` (`game-kit/age`): `getAgeSignal()` → `{ status, range, supervised }`, czysta logika `normalizeAgeSignal` / `rangeFromBounds` / `agePolicy` z testami (`tests/age.test.js`: brak sygnału, 18+, 13-15, 0-12, konto nadzorowane, błąd API, odrzucenie, timeout).
- Natywny plugin Capacitor `native/android/AgeSignalsPlugin.java` (API z `age-signals:0.0.6`, sprawdzone w klasach biblioteki) i instalator `tools/install-age-signals.mjs` (zależność, minSdk 24, rejestracja w `MainActivity`) z testami na przykładowym folderze `android/`.
- Polityka: zakupy zablokowane („Niedostępne”), reklamy z nagrodą zostają, `npa` + `tagForChildDirectedTreatment`/`tagForUnderAgeOfConsent` w AdMob. Działa w każdym kraju, z którego przyjdzie sygnał.
- README, CHANGELOG (1.6.0), `docs/AGE-SIGNALS.md`, przykład `examples/minimal`.

Zostało (poza tym zadaniem):
- Wdrożenie w grach: podbicie game-kit, `install-age-signals.mjs`, `age` w `createAds`/`createStore`, build CI.
- Test na prawdziwym urządzeniu z kontem testera licencji (wersja z Play, testy wewnętrzne). Pluginu Java nie skompilowano tutaj, bo w tym środowisku nie ma Android SDK. Pierwszy build gry w CI to sprawdzi.
- Po wydaniu nowej wersji biblioteki `age-signals` sprawdzić API i podbić `AGE_SIGNALS_VERSION` w instalatorze.
