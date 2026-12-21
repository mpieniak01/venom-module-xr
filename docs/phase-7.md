# Venom XR 0.4.0 · jazda i kamera Loony

Użyj modułu Loona 0.4.0 i SDK loona-robot 0.3.0. Wersje klienta i pilota muszą być zgodne. Po instalacji pakietów przeładuj API i odśwież kartę XR.

## Sterowanie 7A–7E

| Funkcja | Quest Touch | Emulator PC |
| --- | --- | --- |
| Przyspieszenie | Prawy spust wskazujący | U |
| Hamulec | Lewy spust wskazujący | Q |
| Przód i tył | Lewy drążek ↑ lub ↓ | W lub S |
| Łuk w obie strony | Podczas jazdy odchyl lewy drążek po skosie | Dodaj A lub D |
| Obrót w miejscu | Przy wycentrowanym lewym drążku wychyl prawy drążek ← lub → | ← lub → |
| Kamera w ruchu i na postoju | Prawy drążek ↑ lub ↓ | ↑ lub ↓ |
| Wycentrowanie kamery | Klik prawego drążka | M |
| STOP, zakończenie sesji | B zatrzymuje, X kończy sesję | B, następnie X lub Esc |

Przy pełnym wychyleniu drążka prędkość zadana wynosi 24 bez gazu, 32 przy połowie gazu i 40 przy pełnym gazie. Shift w emulatorze zmniejsza oba wejścia. Łuk ma zakres do 45° na stronę. Po puszczeniu prawego drążka kamera zachowuje cel. HUD pokazuje kierunek, prędkość zadaną, cel serwa 300–550 ze środkiem 400 oraz powód zatrzymania. Rzeczywistej prędkości i kąta głowy nie mierzymy.

Po wejściu do sterowania puść wszystko, wycentruj drążki i zaczekaj na „Gotowy”. Sam kierunek uruchamia jazdę lub obrót. Gaz można dodać przed wychyleniem drążka lub po nim. Puszczenie gazu przywraca prędkość bazową. Aby się zatrzymać, wycentruj oba drążki lub zahamuj lewym spustem.

Jazda wymaga świeżych danych. Przy zmianie między jazdą w przód, cofaniem i obrotem możesz trzymać gaz. XR wysyła pośredni STOP i czeka, aż pilot przyjmie neutralne polecenie. Jeśli zmiana trwa zbyt długo, a także po hamowaniu, użyciu B lub utracie sterowania, puść wszystkie przyciski i spusty, wycentruj drążki i zaczekaj na „Gotowy”. Klient może ponowić wyłącznie neutralną próbkę po przejściowym błędzie TELEOP_NEUTRAL podczas kończenia STOP. Po trwałym błędzie wyjdź przez X i usuń przyczynę.

Pilot pilnuje ważności polecenia przez maksymalnie 350 ms i w trybie kamery wymaga postępu licznika obrazu w ciągu 300 ms. Na PC można przed jazdą wybrać [obserwację bezpośrednią](../README_PL.md). Bateria musi mieć co najmniej 20% i odczyt sprzed najwyżej 30 s. Są to progi programowe. Wysłanie STOP wymaga działającego sterownika i połączenia z robotem.

## 7F · odtworzenie offline

Z katalogu Venoma z zainstalowanymi pakietami, zależnościami JS modułu i Chromium Playwright uruchom

```bash
ENV_FILE=/dev/null .venv/bin/python -m pytest -q -s modules/venom-module-xr/tests/course_7f.py
```

Test otwiera panel z emulowanym Questem 3 w Chromium, syntetycznym obrazem i przechwyconymi żądaniami. Następnie odtwarza te żądania przez FastAPI i SDK z wirtualnym zegarem i atrapą transportu. Sprawdza prędkości, kąty, położenie głowy oraz STOP. Nie mierzy opóźnień sieci ani reakcji silników.

## 7G · próba fizyczna

1. Ustaw Loonę poza ładowarką na płaskiej podłodze, z dala od schodów i przeszkód. Przy robocie pozostaje obserwator, który może go zatrzymać.
2. Zamknij inne podglądy. Na Queście otwórz zakładkę Venom XR i wybierz **Robot fizyczny → Loona · panel sterowania**. XR rezerwuje wolnego pilota lub korzysta z istniejącej rezerwacji Venoma. Sprawdź stan STOP i świeży odczyt baterii w panelu Loony. Zaczekaj na płynny obraz.
3. Wybierz **Steruj Looną w VR**. Zwolnij spusty i wycentruj drążki. Przy „Gotowy” sprawdź na postoju kamerę góra, dół i klik do środka. Jeśli obraz się zatrzyma albo cel nie odpowiada ruchowi, zakończ próbę.
4. Lekko wychyl lewy drążek do przodu bez gazu, wykonaj oba łuki i zmień pozycję kamery. Zahamuj lewym spustem. Przytrzymanie gazu po puszczeniu hamulca nie powinno wznowić jazdy. Puść wszystko.
5. Przy wolnej przestrzeni sprawdź cofanie i oba obroty. Obserwuj STOP przy zmianie kierunku. Sprawdź zwolnienie po puszczeniu gazu oraz zatrzymanie po wycentrowaniu obu drążków i przez B. Wyjdź przez X, sprawdź postój i zamknij podgląd. Przy niepotwierdzonym STOP obserwator od razu zatrzymuje robota.
6. Porównaj w tej samej sesji czas i kierunek ruchów z wpisami pilota „Wysłano 100” i „Wysłano STOP” oraz obserwacją ruchu kół i głowy. Sam obraz lub status „Pilot przyjął ruch” nie potwierdza wysyłki do napędu.

### Zmiana urządzenia podczas jednej rezerwacji

Zamknij podgląd na pierwszym urządzeniu i wybierz **Loona · panel sterowania** na drugim. Pilot czeka do 2 s na potwierdzenie zamknięcia WebRTC. W tym czasie panel odczytuje stan, a zamknięcie panelu anuluje oczekiwanie. Przy braku potwierdzenia pilot zapisuje zdarzenie i pozwala na nową negocjację. Poprzedni identyfikator klienta traci dostęp natychmiast. Nowy podgląd dostaje własny identyfikator i wymaga akceptacji Loony. To nie zwalnia rezerwacji i nie wznawia ruchu.

### Wynik próby z 20.12.2026

Przed poprawką pilot wysłał z emulatora komendy jazdy przód i tył, łuków, obu obrotów i STOP. Cele głowy na postoju wyniosły 465, 363 i 400. Brakuje niezależnego potwierdzenia toru kół i kąta głowy. Po zamknięciu kamery z PC fizyczny Quest dostał HTTP 409. Brak ST_STOPPED pozostawiał blokadę bez terminu końcowego.

Po poprawce w ramach jednej rezerwacji sprawdzono PC → Quest 3 → PC → Quest 3 → Quest 3. Wszystkie pięć otwarć dostarczyło obraz 800 × 600. Przy każdym z czterech przełączeń pilot odnotował brak potwierdzenia zamknięcia. W ostatniej próbie po 350 ms od zamknięcia ponownie wybrano otwarcie w goglach. Po negocjacji licznik zdekodowanych klatek wzrósł z 18 do 37 w 950 ms. W całej serii po restarcie API pilot wysłał STOP przy rezerwacji i zero komend jazdy. Test dotyczył obrazu w przeglądarce Questa. Próbę jazdy przeprowadzono w osobnej sesji poniżej.

### Jazda z fizycznego Questa 3 i Touch · 20.12.2026

W sesji od 20:06:02 do 20:08:13 UTC operator korzystał z natywnego WebXR. Obserwator potwierdził jazdę, obroty, ruch głowy w obu kierunkach i końcowy postój. Pilot zarejestrował przód, cofanie, łuki i oba kierunki obrotu. Telemetria XR obejmuje 2396 klatek 800 × 600, 1922 wspólne próbki obrazu i obu kontrolerów oraz hamowanie lewym spustem. Nie ma potwierdzenia kliknięcia prawego drążka do centrum ani B i X. Sesję zakończono z PC.

W logach API jest 1047 odpowiedzi 200 i 35 odpowiedzi 409 na żądania sterowania oraz 56 przyjętych żądań STOP. Zapis XR wskazuje m.in. przerwę w komunikacji i utratę śledzenia Touch. Sam kod HTTP nie pozwala określić przyczyny każdego odrzucenia. Po zamknięciu podglądu pilot pozostał zarezerwowany w stanie stop_sent, a oczekiwanie na zamknięcie mediów wygasło.
