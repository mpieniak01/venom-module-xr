# XR 4C.1–5A · próby 20 grudnia 2026

W trakcie prób XR korzystał z obrazu i lokalnej symulacji sterowania. Pilot pozostał zarezerwowany. W dwóch uzgodnionych przełączeniach po konflikcie kamery wysłano STOP. Nie wysyłano poleceń jazdy, obrotu ani pozy głowy.

## 4C.1 · rzeczywiste wideo na PC

Po uzgodnieniu testu, przy aktywnej rezerwacji i wolnej kamerze, polecenie `node scripts/test-live.mjs --camera-only --optical` otwiera okno z wolno zmieniającymi się polami jasnymi i ciemnymi. Monitor musi być w kadrze. Po kalibracji następują pomiary opóźnienia, co najmniej 120 s transmisji i cztery próby zaniku. Skrypt nie odnawia pilota. Pliki w `~/.local/state/venom-xr/tests/` zawierają statystyki bez obrazu.

W przebiegu `2026-12-20T12-06-59.616Z.json` monitor był poza kadrem. Z tego powodu cały przebieg ma wynik negatywny, mimo ukończenia pomiarów stabilności i prób zaniku. Brak próbek optycznych nie oznacza zerowego opóźnienia.

| Pomiar PC | Wynik |
| --- | --- |
| Obraz 800 × 600, 120,67 s | 19,28 kl./s, pierwsza klatka po 1,37 s |
| Pominięte prezentacje | 86 z 2413 (3,56%) |
| Najdłuższa przerwa | 116,3 ms, bez przerw ≥ 300 ms |
| WebRTC | 0 utraconych z 51 864 pakietów, 0 zamrożeń |
| Ostatni pakiet klatki → przewidywana prezentacja | mediana 68,2 ms, p95 89,5 ms |
| Emulowane Touch | 1152 z 1152 zmian przy świeżym obrazie |
| Wciśnięcie → wizualizacja na PC, mediana / p95 | lewy drążek 15,8 / 32,6 ms, prawy 11,8 / 29,8 ms, hamulec 6,5 / 25,9 ms, gaz 16,4 / 35,3 ms |

[Konflikt kamery](camera-reopen.md) został odtworzony offline i na działającym pilocie. Raport `2026-12-20T12-05-57.427Z.json` wskazuje brak potwierdzenia zamknięcia. Dopóki pilot czeka na potwierdzenie, może zwracać HTTP 409 mimo braku aktywnego obrazu w statusie. Panel zachowuje jeden podgląd przy wejściach i wyjściach z VR. Nie omijamy blokady kamery.

## 4D i 4E · fizyczny Quest 3

Pierwszy start WebXR o 12:15:26 UTC. Zapis trwał 87,57 s, w tym uśpienie. Otrzymano 1415 klatek 800 × 600 i 1200 próbek, w których licznik klatek wzrósł przy śledzeniu obu Touch. Oba drążki były równocześnie wychylone w 261 iteracjach WebXR. W 11 zapisach z wychyleniem obu drążków wzrósł też licznik wspólnych próbek obrazu. Oba spusty osiągnęły 100%. Wystąpiły stany aktywnego gazu i STOP po hamulcu. Operator pozytywnie ocenił próbę.

Licznik `dualStickSamples` wymaga jednocześnie świeżej klatki, ruchu symulacji i obu drążków. Wyniósł 0. Przy wspólnych wychyleniach w zapisanych próbkach prawy spust był zwolniony. Pełną kombinację z ruchem potwierdził emulator (848 próbek). Na goglach do powtórzenia od pozycji neutralnej, najpierw prawy spust, potem lewy drążek do przodu i prawy w bok, bez lewego spustu.

- O 12:16:14 UTC nastąpiła utrata obu Touch z komunikatem STOP, a po 281 ms ponownie zapisano gotowość. Zapis nie rozstrzyga osobnej utraty pojedynczego kontrolera na sprzęcie.
- Przy ukryciu XR o 12:16:31 UTC zapisano STOP. System Android potwierdził uśpienie przez 15,135 s. Po pierwszym zdarzeniu widoczności minęło 609 ms do zapisu gotowości z nowym obrazem i obiema dłońmi. Po krótkim ponownym ukryciu nastąpił kolejny powrót. Licznik wspólnych próbek wzrósł z 1112 do 1200. Nie było samoczynnego wznowienia ruchu. X zakończył sesję. Kolejne krótkie wejście dało jeszcze 30 próbek i wyjście przez X.
- Kamera na goglach zwróciła po kolei 409 i po odnowieniu 202. Po próbach kamera została zamknięta. Odczyt pilota wskazywał aktywną rezerwację, `stop_sent` i brak mediów.

### Granice pomiaru optycznego

Dwie dodatkowe próby na Queście poza trybem immersyjnym użyły 17 wolnych zmian jasności na monitorze PC oraz czasów przewidywanej prezentacji z przeglądarki gogli. W każdej próbie do kalibracji służyło pierwszych pięć pól. Kamera dostarczyła 598 i 603 klatki. W siatce 80 × 60 żadne pole nie osiągnęło minimalnej różnicy 18 poziomów kanału zielonego między jasnymi i ciemnymi odcinkami. Maksima wyniosły 1,71 oraz 1,92. Mimo potwierdzenia ustawienia przez operatora w kontrolnych miniaturach widoczne były podłoga i okno. Nie ma wiarygodnego czasu przejścia bodźca przez kamerę i WebRTC. Do potwierdzenia czasu rzeczywistego zaświecenia wyświetlacza gogli potrzebny jest również zewnętrzny pomiar optyczny przy soczewce.

## 4E · blokady przy rzeczywistym obrazie na PC

Wstrzyknięte usterki podczas odbioru WebRTC dały następujące czasy do wskazania postoju w symulacji. Zamrożenie licznika klatek zajęło 355 ms, utrata prawego Touch 14 ms, utrata połączenia 26 ms i pauza odtwarzacza 54 ms. We wszystkich czterech przypadkach powrót sygnału przy przytrzymanym gazie nie wznowił ruchu. Powrót wymagał neutralnej pozycji.

Poprawka w ścieżce kamery wymaga świeżych klatek do symulacji ruchu. Po zmianie widoczności sesji panel wznawia wideo i sprawdza jego postęp. [Test offline WebXR](quest-loss.md) dodatkowo sprawdza utratę każdej dłoni z osobna, ukrycie i wznowienie sesji. Zmierzone czasy dotyczą interfejsu.

## 5A · warunki włączenia jazdy

[Audyt istniejącego pilota](safety-5a.md) wykazał w testach z atrapą transportu rozpoczęcie wykonywania polecenia po 35 s oczekiwania, drugi impuls po powtórzeniu żądania oraz opóźnienie STOP z 300 do 900 ms po zablokowaniu odbioru. Potwierdzenie wysłania STOP nie dowodzi fizycznego postoju. Jazda z XR pozostaje wyłączona. Przed kolejną decyzją trzeba sprawdzić w istniejącym pilocie ważność poleceń tuż przed wykonaniem, odrzucanie duplikatów i zatrzymanie niezależne od pętli odbioru.
