# 5I i 5J — próby bez robota, 20.12.2026

## 5I — automatyczny tor WebXR

Na hoście Venoma z ADB i ANDROID_SERIAL ustawionymi jak w [5H](phase-5h.md) uruchom `node tests/web/quest-usb.mjs --native`. Wyłącznie lokalny panel `/xr?training=1#bench` na 127.0.0.1 obsługuje start F8. Skrypt wymaga potwierdzenia aktywnej karty i sprawdza fokus przed wysłaniem klawisza. W tym trybie przeglądarka dostarcza sesję XR i pozycję głowy. Scenariusz generuje wejścia Touch oraz przerwę widoczności na 650 ms. Rekordy są oznaczone jako emulowane. Próba nie potwierdza fizycznych Touch, faktycznego uśpienia ani ciągłej pracy przez 120 s.

- PC, Chromium z IWER, `node tests/web/immersive.mjs` — 8/8, oba drążki po wznowieniu, brak żądań kamery w teście.
- Quest 3, USB — niezaliczone. W czasie próby fokus miał GuardianDialogActivity, przeglądarka nie potwierdziła aktywnej karty do startu. Nie zarejestrowano odpowiedzi na requestSession w tym przebiegu. Po zakończeniu potwierdzono STANDBY, DISABLED i czas uśpienia 15 s. Ponowić po rozwiązaniu dialogu systemowego w goglach.

## 5J — odporność transmisji

`node tests/web/endurance.mjs --webrtc --extended` na PC, lokalny WebRTC, syntetyczny obraz i kontrolery. 301,160 s, 20 rund po 5 zakłóceń. 5518 klatek, w tym 4303 z oboma kontrolerami i 3042 z oboma drążkami. Każdy kontroler zniknął i wrócił 40 razy.

| Zakłócenie | Czas do STOP w symulacji |
| --- | --- |
| Zamrożony obraz | 323–370 ms |
| Brak komunikacji z nadzorem | 191–268 ms |
| Utrata lewego kontrolera | 5–23 ms |
| Utrata prawego kontrolera | 5–22 ms |
| Utrata obu | 6–22 ms |

Od ostatniej zgody do wygaśnięcia upłynęło 266–273 ms. Wyniki opisują blokadę programową. Fizyczna droga hamowania i opóźnienie rzeczywistej kamery pozostają poza zakresem.
