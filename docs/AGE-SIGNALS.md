# Play Age Signals: wiek gracza i blokada zakupów dla nieletnich

Od stycznia 2027 Google Play zwraca przedział wieku użytkowników z Brazylii (ECA Digital, ustawa 15.211/2025) przez **Play Age Signals API**. Inne kraje mogą dołączyć. game-kit (od 1.8.0) odbiera ten sygnał i dopasowuje grę **w każdym kraju, w którym sygnał przyjdzie**.

Nie weryfikujemy wieku sami, nie pytamy o datę urodzenia i nie wysyłamy wieku poza urządzenie (nie zapisujemy go w `save`, nie trafia do telemetrii ani logów).

## Co się zmienia w grze

| Sygnał (`range` / `supervised`) | Zakupy w aplikacji | Reklamy z nagrodą | Reklamy spersonalizowane | Flagi AdMob |
|---|---|---|---|---|
| brak sygnału (przeglądarka, iOS, brak pluginu, błąd API, `NOT_SHARED`, `VERIFICATION_REQUIRED`) | jak dziś | jak dziś | jak dziś (UMP/RODO) | bez zmian |
| `18+` (nie nadzorowany) | jak dziś | jak dziś | jak dziś | bez zmian |
| `16-17`, `13-15` | **zablokowane** („Niedostępne”) | zostają | **wyłączone** (`npa: true`) | `tagForUnderAgeOfConsent: true`, `maxAdContentRating: 'Teen'`, UMP `tagForUnderAgeOfConsent` |
| `0-12` | **zablokowane** | zostają | **wyłączone** (`npa: true`) | `tagForChildDirectedTreatment: true`, `maxAdContentRating: 'General'`, UMP `tagForUnderAgeOfConsent` |
| konto nadzorowane przez rodzica (`supervised: true`, każdy przedział) | **zablokowane** | zostają | **wyłączone** | jak wyżej według przedziału (`13-15`, gdy przedział nieznany) |

Flag `tagForChildDirectedTreatment` i `tagForUnderAgeOfConsent` nie ustawiamy naraz. Dzieci (0–12) dostają traktowanie jak w COPPA, a nastolatki flagę „poniżej wieku zgody”. Obie flagi wyłączają personalizację w AdMob, a `npa: true` w każdym żądaniu reklamy dodatkowo to zabezpiecza.

- **Sklep**: zakładka „Monety i dodatki” dalej pokazuje „Darmowe monety” za reklamę z nagrodą. Produkty za prawdziwe pieniądze mają wyłączony przycisk „Niedostępne” i notkę „Zakupy w aplikacji są niedostępne na tym koncie.”. „Przywróć zakupy” działa, bo wcześniejsze zakupy (np. „bez reklam”) zostają u gracza. Motywy za monety z gry działają normalnie.
- **`store.buy(id)`** zwraca `{ ok: false, blocked: true }`, więc własne przyciski zakupu w grze też są bezpieczne.
- Przedział jest liczony od dolnej granicy wieku: własny przedział z Play Console, np. `17+`, **nie** jest traktowany jak dorosły.

## Jak włączyć w grze

### 1. JS (5 linii)

```js
import { getAgeSignal } from 'game-kit/age';

const age = getAgeSignal();                                   // Promise, raz przy starcie, nigdy nie rzuca
const ads = createAds({ config: ADS, save, t: i18n.t, age });  // flagi AdMob: ads.init() czeka na sygnał
const store = createStore({ products: PRODUCTS, keys: REVENUECAT_KEYS, save, age }); // store.buy() też czeka
const ui = createUI({ save, i18n, ads, store, /* ... */ });    // sklep sam czyta store.purchasesBlocked
```

`age` może być obietnicą, gotowym sygnałem albo polityką z `agePolicy()`:

- **gotowy sygnał lub polityka** działa od razu, w chwili `createStore`/`createAds` (`store.purchasesBlocked`, `ads.agePolicy`), bez `init()`;
- **obietnica** (np. `getAgeSignal()`): do czasu odpowiedzi polityka jest neutralna, a zaraz po rozwiązaniu `store.purchasesBlocked` i `ads.agePolicy` same się aktualizują, też bez `init()`. Odrzucona obietnica = brak sygnału. `store.ageReady` / `ads.ageReady` zwracają końcową politykę (np. żeby odświeżyć otwarty sklep).

`store.buy()` zawsze czeka na sygnał, więc nieletni nie kupi nic nawet przed odpowiedzią Play. Wywołuj `ads.init()` jak dotąd **przed** pierwszą reklamą: flagi AdMob (`tagForChildDirectedTreatment` itd.) ustawia się raz w `initialize()`, dlatego `ads.init()` czeka na sygnał (najdłużej 8 s timeoutu).

Wynik `await getAgeSignal()`:

```js
{ status: 'shared' | 'no_signal' | 'not_shared' | 'verification_required' | 'unavailable' | 'error',
  range: '0-12' | '13-15' | '16-17' | '18+' | null,
  supervised: boolean,
  errorCode?: number | null }   // przy status 'error' (kody AGE_ERROR_CODE, np. -9 APP_NOT_OWNED)
```

Czysta logika (bez DOM, testowana `node:test`): `normalizeAgeSignal(raw)`, `rangeFromBounds(lower, upper)`, `agePolicy(signal)` → `{ restricted, purchases, personalizedAds, rewardedAds, admob }`.

### 2. Android: natywny most (plugin Capacitor `AgeSignals`)

W repo gry, po `npm install` z nowym game-kit:

```bash
node node_modules/game-kit/tools/install-age-signals.mjs   # domyślnie folder android/
npx cap sync android
```

Skrypt (można go uruchamiać wielokrotnie):

1. kopiuje [`native/android/AgeSignalsPlugin.java`](../native/android/AgeSignalsPlugin.java) do `android/app/src/main/java/com/cuprumlabs/agesignals/`,
2. dopisuje do `android/app/build.gradle` (blok `dependencies`): `implementation 'com.google.android.play:age-signals:0.0.6'` (oficjalna biblioteka Google, zgoda właściciela z 23.12.2026),
3. podnosi `minSdkVersion` do **24** w `android/variables.gradle` (wymóg biblioteki: Android 7.0+),
4. rejestruje plugin w `MainActivity.java`:

```java
import com.cuprumlabs.agesignals.AgeSignalsPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(AgeSignalsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
```

Jeśli `MainActivity` ma nietypową postać, skrypt kończy się błędem i trzeba zrobić te 4 kroki ręcznie. Zmiany w `android/` commitujemy razem z grą.

Plugin wywołuje `requestAgeSignalsAccess()` (z aktywnością, żeby Play mógł pokazać własne okno udostępnienia wieku, gdy jest wymagane), a przy statusie `SHARED` wywołuje `checkAgeSignals()`. Do JS przekazuje tylko `ageLower`, `ageUpper`, `ageRangeSource` i `significantChangeStatus`. Nie przekazuje `installId` ani dat. Każdy błąd (`AgeSignalsException` z kodem, brak Play Store, brak sieci, aplikacja nie z Play) kończy się wynikiem `{ status: 'ERROR', errorCode }`, a JS po 8 s kończy czekanie (timeout). W obu przypadkach gra działa jak dziś.

Aby Play nie zadawał pytania o wiek, wywołaj `getAgeSignal({ prompt: false })` (bez aktywności).

### 3. Play Console i test

- **Formularz Data safety**: biblioteka Google nie zbiera danych, a my nie wysyłamy wieku, więc nic nie dochodzi.
- **Kompilacja pluginu Java**: game-kit nie ma własnego buildu Androida. `npm test` kompiluje `AgeSignalsPlugin.java` z atrapami API (`tests/nativeJava.test.js`, gdy jest `javac` albo `$JAVAC`; bez JDK test jest pominięty). Z prawdziwymi klasami: `AGE_SIGNALS_CLASSPATH=age-signals-0.0.6.jar:play-services-tasks-18.2.0.jar:play-services-basement-18.9.0.jar JAVAC=… npm test` (`classes.jar` z plików AAR z `dl.google.com/dl/android/maven2`). Sprawdzone tak 23.12.2026 z JDK 21. Pełny build z Capacitorem robi CI gry (`./gradlew assembleDebug` w `templates/android.yml`). **Przy wdrożeniu do pierwszej gry** trzeba sprawdzić, że ten krok przechodzi po `install-age-signals.mjs`.
- **Test na urządzeniu**: konto testera licencji w Play Console, aplikacja zainstalowana z Play (wewnętrzne testy). Inaczej API zwraca `APP_NOT_OWNED` (-9), czyli brak sygnału.
- **Test w przeglądarce**: brak sygnału. Aby zobaczyć blokadę, przekaż politykę ręcznie, np. `createStore({ ..., age: { range: '13-15' } })` (tylko lokalnie, nie commitować).

## Zasady Google (skrót)

Sygnał wolno użyć tylko do dopasowania treści i doświadczenia do wieku zgodnie z prawem. Nie wolno go używać do reklam, marketingu, profilowania ani analityki, dlatego nie trafia do `game-kit/telemetry`.
