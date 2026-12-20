# XR 5D.5, 5E i 5F — 20 grudnia 2026

Wszystkie próby wykorzystały wirtualny tor i profil `sim`. Nie nawiązywano połączeń z robotami. Okres nadzoru pozostał równy 75 ms, a czas ważności zgody 350 ms. Wymóg powrotu do neutralnej pozycji nadal obowiązuje.

## 5D.5 — długi test USB i czas obsługi MOVE

Quest 3, przeglądarka gogli, IWER, lokalne WebRTC i Venom w trybie deweloperskim. Test bez sztucznych opóźnień i równoległego obciążenia testami PC. Od 14:23:50 do 14:26:19 UTC zapisano 501 kolejnych rekordów bez luk i duplikatów. Wynik **7/8 po 150,065 s**. Nie osiągnięto wymaganych 120 s ciągłego ruchu po wznowieniu.

- Zarejestrowano 2659 klatek, 2353 wspólne próbki obrazu i obu kontrolerów, 2223 próbki ruchu z oboma drążkami, w tym 2208 po powrocie.
- Po wznowieniu odnotowano 1568 aktualnych odpowiedzi nadzoru, maksymalnie 312 ms dla wszystkich typów żądań. Licznik wygaśnięć zgody podczas ruchu wyniósł zero.
- Osiem cofnięć do kroku 6 miało opis „STOP · przerwa XR”. Najdłuższa przerwa wyniosła 2419 ms. W logach systemu gogle przechodziły w tryb czuwania około 15,2 s po wybudzeniu poza głową. Jedno wcześniejsze cofnięcie przy 10,818 s miało opis „Nadzór · blokada serwera”. Sam zapis nie wskazuje jego dokładnej przyczyny.
- Dodatkową próbę z testowym sygnałem założenia przerwał systemowy dialog Guardian. Wyłączono symulację czujnika i przywrócono pierwotne przekierowanie USB. Nie zaliczono tej próby.

### Pięć najwolniejszych skorelowanych MOVE w ms

| Nr pomiaru | Łącznie | Przed wysłaniem | Do pierwszego bajtu | W tym przekaźnik → nagłówki Venoma | Odbiór treści | Od końca odpowiedzi do obsługi w JS |
|---:|---:|---:|---:|---:|---:|---:|
| 774 | 172 | 55 | 34 | 30 | 20 | 62 |
| 945 | 157 | 28 | 37 | 26 | 2 | 91 |
| 261 | 124 | 9 | 19 | 9 | 2 | 95 |
| 334 | 121 | 36 | 35 | 27 | 22 | 29 |
| 1114 | 104 | 5 | 39 | 36 | 39 | 21 |

W najwolniejszym MOVE przeglądarka i klient Next.js zużyły przed wysyłką i po odebraniu treści łącznie 117 z 172 ms (68%). W dwóch kolejnych było to 119 i 104 ms. Ten pomiar lokalizuje opóźnienie po stronie klienta. Nie rozdziela pracy frameworka, oczekiwania na główny wątek i harmonogramu systemu. Różnica pomiędzy czasem do pierwszego bajtu i czasem przekaźnika obejmuje też obsługę protokołu. Nie stanowi pomiaru samego kabla USB.

Czas przekaźnika zawiera się w czasie do pierwszego bajtu. Czasy zaokrąglono niezależnie. Obserwator liczy MOVE z całej próby, również odpowiedzi unieważnione przez STOP. Statystyki wznowienia obejmują tylko aktualne odpowiedzi od ostatniego powrotu. Dla odpowiedzi strumieniowych rozwiązanych przed końcem odbioru ostatnia kolumna wynosi zero.

[W 5D.4](phase-5d3-5e.md) wygaśnięcie miało wiek 364 ms. Po 171 ms od początku ważności pozostawało 179 ms budżetu, a po kolejnych 193 ms nadal oczekiwano na odpowiedź. Nowa próba nie odtworzyła tego zdarzenia. Nie da się przypisać go konkretnej warstwie na podstawie późniejszych próbek.

### Powtarzanie pomiaru

W katalogu modułu uruchom `node tests/web/usb-relay.mjs`. Przekaźnik na lokalnym porcie wypisuje PID i numer portu. Wygasa po 20 minutach. Kieruje ruch strony treningowej do lokalnego Venoma na 3300 i dodaje nagłówek Server-Timing dla oznaczonych MOVE. Zapisz bieżące przekierowania wybranego Questa, podłącz jego port 3300 przez ADB reverse do portu przekaźnika, po próbie odtwórz początkowe mapowanie. Użyj `/xr?training=1#autotest=long`. Tylko ten wariant włącza obserwator MOVE. Pole `resume.moves` jest opcjonalne i zawiera maksymalnie pięć wierszy w kolejności kolumn tabeli. Do pomiaru ciągłości gogle powinny pozostać założone.

## 5E — natywny WebXR i fizyczne Touch

Adres `/xr?training=1#touch` otwiera próbę ręczną. Użyj przycisku „Wejdź do VR”. Na ekranie startowym widnieje informacja o fizycznych kontrolerach na wirtualnym torze. Po wycentrowaniu HUD odznacza cztery warunki osobno. Puść lewy spust, trzymaj prawy, wychyl lewy drążek do przodu, prawy w bok. Dopiero po zaliczeniu kombinacji wciśnij hamulec. Podpowiedzi i zaliczenie używają tych samych progów.

- 14:28:44 UTC — kliknięcie, zgoda WebXR i pierwsza klatka. 232 klatki toru, wykryto lewy Touch. Brak prawego zatrzymał symulację.
- 14:29:40 UTC — ponowne natywne wejście. 198 kolejnych rekordów w 117,718 s. Odnotowano 1496 klatek, 1262 wspólne próbki obu Touch ze świeżym obrazem, dwa wznowienia i 760 wspólnych próbek po ostatnim powrocie. Oba drążki były jednocześnie wychylone w 1018 klatkach wejścia XR. W 14 zapisanych próbkach oba spusty były wciśnięte naraz. Hamulec ma pierwszeństwo. Liczba wspólnych próbek ruchu wyniosła zero. Osiągnięto krok 1/8, ukrycie sesji wyzerowało postęp.
- Po próbach zmieniono instrukcję i wskaźniki HUD. W emulatorze oba warianty, automatyczny i prowadzony, osiągnęły 8/8. Wymagają osobnego potwierdzenia na fizycznych kontrolerach.

`node tests/web/native-report.mjs 2026-12-20T14:27:15Z` analizuje jeden dzień UTC. Pomija oznaczone emulacje, sprawdza kolejność wejścia, jednoznaczne powiązanie czasowe z sesją w oknie ±2 s, ciągłość sekwencji, ruch, wznowienie i zakończenie. Kod 1 sygnalizuje brak pełnego potwierdzenia. Identyfikacja bazuje na metadanych i telemetrii aplikacji.

## 5F — odporność na powtarzające się awarie

Chromium i IWER na PC, rzeczywisty kod sceny i odbiornika nadzoru. Obraz generowany przez tor, żadnych żądań do urządzeń. Każdy cykl obejmuje zamrożenie obrazu, odcięcie komunikacji z odbiornikiem oraz utratę lewego, prawego i obu Touch. Po każdej awarii test weryfikuje blokadę przy wciśniętym gazie, przy samym jego puszczeniu z wychylonymi drążkami i przy ponownym wciśnięciu. Dopiero pełny powrót do pozycji neutralnej pozwala ruszyć ponownie.

| Próba | Czas | Cykle | Blokady | Przedwczesne wznowienia | Rekordy | Obraz i oba Touch | Ruch z oboma drążkami |
|---|---:|---:|---:|---:|---:|---:|---:|
| Bezpośredni strumień canvas | 135,183 s | 9 | 45 | 0 | 473 | 2015 | 1430 |
| Lokalne WebRTC | 121,481 s | 8 | 40 | 0 | 425 | 1732 | 1210 |

| Od wprowadzenia usterki do zatrzymania odbiornika | Canvas | WebRTC |
|---|---:|---:|
| Zamrożenie obrazu | 281–313 ms | 308–360 ms |
| Brak komunikacji | 246–263 ms | 179–265 ms |
| Utrata lewego Touch | 6–21 ms | 6–16 ms |
| Utrata prawego Touch | 5–21 ms | 11–19 ms |
| Utrata obu Touch | 5–21 ms | 6–16 ms |

Przy odcięciu komunikacji czas od ostatniej zgody wyniósł 267–270 ms i 263–275 ms. Zamrożenie obrazu mierzymy od zatrzymania źródła. W tym czasie odbiornik może jeszcze prezentować zakodowane klatki. Próg 300 ms dotyczy wieku obrazu w aplikacji. Limit 350 ms dotyczy zgody nadzoru. W testach celowo odrzucono 72 i 64 sygnały, a każdy kontroler zniknął i wrócił odpowiednio 18 i 16 razy.

Uruchom `node tests/web/endurance.mjs` oraz `node tests/web/endurance.mjs --webrtc`. W obu wariantach test blokuje zewnętrzne żądania HTTP i WebSocket. W drugim wariancie lokalne połączenie WebRTC działa wewnątrz strony bez serwerów ICE. Tryb offline całej przeglądarki blokował również lokalny ICE, dlatego tylko wariant canvas włącza tę opcję.

## Walidacja

- `node_modules/.bin/tsc -p tsconfig.json` i `node --experimental-strip-types --test tests/web/*.test.*` — 45/45 testów.
- `node tests/web/immersive.mjs` — oba scenariusze 8/8, walidacja rekordów czasowych, STOP i odtworzenie obrazu.
- `make pr-fast` w repozytorium hosta — bramka zaliczona, 5714 testów przeszło, 14 pominięto, 5 ostrzeżeń. Pokrycie zmienionych linii N/A. Bramka nie wykryła mierzalnych linii, a moduł XR ma osobne repozytorium.
- `git diff --check` w obu repozytoriach i porównanie kopii modułu z katalogiem źródłowym — bez różnic formatowania ani rozbieżności kopii. Przywrócono przekierowanie USB 3300 → 3300. Po aktualizacji gogle zgłosiły gotowość o 14:32:30 UTC.

## Co pozostało

Dokończyć osiem kroków fizycznymi kontrolerami oraz powtórzyć długą próbę w założonych, aktywnych goglach. Obie próby dotyczą wyłącznie wirtualnego toru. Zachować limity i nie zaliczać przerw w renderowaniu jako ciągłego ruchu.
