# 4D i 4E — zaniki obrazu i wznowienie WebXR

W katalogu `venom-module-xr` z zainstalowanymi zależnościami testów webowych i Chromium dla Playwright uruchom `node tests/web/quest-loss.mjs`. Test sam tworzy panel XR w pamięci. Nie uruchamiaj serwera ani pilota.

Podczas budowania testu esbuild podmienia klienta multimediów Loony. Klatki dostarcza lokalny `canvas.captureStream(0)` z ręcznym wyzwalaniem co 40 ms. IWER emuluje Quest 3 i oba kontrolery Touch. Chromium działa offline, z zablokowanymi service workerami, WebSocket i RTCPeerConnection. Playwright zwraca stronę testową z pamięci i zgłasza błąd przy innych żądaniach. Telemetria pozostaje w pamięci testu.

## Co sprawdza test

| Próba | Oczekiwane zachowanie |
| --- | --- |
| Oba drążki i prawy spust przy świeżym obrazie | HUD pokazuje ruch wirtualny. Rośnie licznik próbek obu drążków z nową klatką. |
| Zamrożenie klatek bez zerwania połączenia | HUD pokazuje postój i przyczynę zatrzymania, potem ukrywa ostatnią klatkę. Powrót obrazu przy wciśniętym gazie nie wznawia ruchu. |
| Odłączenie kolejno lewego i prawego Touch | Obraz pozostaje dostępny. HUD wskazuje brak konkretnego kontrolera i postój. Po powrocie pada trzeba zwolnić gaz i wycentrować drążki. |
| Ukrycie sesji, pauza wideo i wznowienie | Zdarzenie `hidden` zapisuje „STOP · ukrycie XR” i brak śledzenia obu rąk. Po `visible` panel wznawia odtwarzanie i czeka na świeże klatki. Dopiero po ponownym uzbrojeniu rośnie licznik jednoczesnych próbek obrazu i obu drążków. |
| Wyjście przyciskiem X i zamknięcie podglądu | Telemetria zapisuje przyczynę wyjścia, utraty i powroty każdego Touch w tej samej sesji. Ścieżka wideo kończy pracę. |

Przed poprawką po zamrożeniu strumienia HUD wyświetlał jednocześnie „BRAK WIDEO”, „RUCH WIRTUALNY” i „Gaz aktywny”. Po poprawce test przeszedł. W jednym z przebiegów od wstrzymania generatora do odczytu postoju z HUD upłynęły 343 ms, do ukrycia obrazu 1577 ms. Progi w kodzie to 300 ms dla blokady ruchu i 1500 ms dla ukrycia obrazu od ostatniej wykrytej zmiany licznika klatek. Na pomiar wpływają harmonogram renderowania, odświeżanie HUD i obciążenie komputera.

Test odczytuje etykiety rysowane na płótnie HUD i sprawdza rekordy telemetrii. Symuluje zmianę widoczności sesji WebXR. Fizyczne uśpienie gogli, rzeczywisty transport obrazu i czas hamowania robota pozostają poza zakresem.
