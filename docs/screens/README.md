# Zrzuty: bezpieczne marginesy (edge-to-edge)

Wygenerowane przez `node tools/screens-edge-to-edge.mjs` z przykładu `examples/minimal` (Chromium, game-kit 1.11.0).

**To nie są zrzuty z emulatora.** W środowisku agenta nie ma Android SDK ani KVM. Paski systemowe są narysowane na wierzchu (paski w czerwone ukośne pasy), a marginesy trafiają do CSS przez te same zmienne `--cl-inset-*`, które na telefonie liczy `env()` / Capacitor `SystemBars`. Skrypt sprawdza też, czy żaden przycisk, przełącznik ani pole nie zachodzi na pasek (wynik: brak kolizji we wszystkich 12 scenach).

| Profil | Marginesy (px CSS) |
|---|---|
| `gestures-cutout`: gesty + punch-hole, 412×915 | góra 52, dół 24 |
| `3button-notch`: 3 przyciski + notch, 412×915 | góra 48, dół 48 |
| `landscape-3button`: poziomo, wcięcie z lewej, przyciski z prawej, 915×412 | góra 24, lewo 52, prawo 48 |

Sceny: `home` (ekran startowy z kafelkiem „Inne gry”), `shop`, `settings`, `hud` (HUD z pauzą i monetami, toast na dole i u góry).

Zrzuty z emulatora API 35 trzeba zrobić przy wdrożeniu w pierwszej grze (instrukcja w [../EDGE-TO-EDGE.md](../EDGE-TO-EDGE.md#jak-sprawdzić)).
