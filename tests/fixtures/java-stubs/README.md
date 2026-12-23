# Atrapy API do testu kompilacji `AgeSignalsPlugin.java`

Minimalne klasy z sygnaturami, których używa plugin: Capacitor (`Plugin`, `PluginCall`, `JSObject`, adnotacje),
`com.google.android.gms.tasks.Task` i `com.google.android.play:age-signals:0.0.6`.
Używa ich `tests/nativeJava.test.js` (`javac`, gdy jest w systemie albo w `$JAVAC`).

To tylko kontrola składni i typów. Prawdziwa kompilacja z bibliotekami jest w CI gry
(`./gradlew assembleDebug` w `templates/android.yml`) po `install-age-signals.mjs`.
Po podbiciu `AGE_SIGNALS_VERSION` porównaj te sygnatury z nową wersją biblioteki.
