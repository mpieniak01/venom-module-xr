# Venom XR from the Quest library

[Polska instrukcja](#uruchamianie-na-queście) · [XR controls](../README.md)

## Daily use

1. Keep the PC signed in and Venom running with XR enabled. Connect Quest to the same private Wi-Fi network. The headset does not need a USB cable for normal use.
2. Open **Library → Unknown sources → Venom XR** (`pl.venom.xr`). Look under the library's filter for sideloaded apps. Select **Robot controls** to open the robot picker or **Vision · Quest cameras** to use the headset cameras. Launching the app alone does not open a robot connection.
3. For Rider select **Rider-Pi · wejdź do VR**. For Loona select **Loona · otwórz kamerę**, then **Steruj Looną w VR** when the preview is ready. Allow immersive VR if Quest prompts. Until immersive mode opens, the sticks interact with the browser.
4. Check both controllers and wait for **Gotowy** with sticks centered and triggers released. A stick starts motion. The right trigger boosts speed. Center both sticks to stop or brake with the left trigger. After braking release both triggers and center both sticks. B stops, X exits. Disconnecting the cable is independent of robot control. [Full controls](../README.md).

## Uruchamianie na Queście

1. Zostaw włączony komputer z zalogowanym użytkownikiem, uruchomionym Venomem i aktywnym modułem XR. Połącz gogle z tą samą prywatną siecią Wi-Fi. Kabel USB służy do instalacji, aktualizacji i diagnostyki.
2. W bibliotece aplikacji wybierz filtr **Nieznane źródła** i **Venom XR** (`pl.venom.xr`). Wybierz **Sterowanie robotami**, aby przejść do wyboru robota w przeglądarce Meta. Do samodzielnej analizy obrazu służy **Vision · kamery Questa**. Samo otwarcie aplikacji nie łączy się z robotami.
3. Wskaż przednim spustem **Rider-Pi · wejdź do VR** lub **Loona · otwórz kamerę**. Przy Loonie poczekaj na podgląd i wybierz **Steruj Looną w VR**. Jeżeli Quest wyświetli systemowe pytanie o wejście do VR, zaakceptuj je. Dopiero w VR drążki sterują robotem.
4. Sprawdź obie strony HUD, puść spusty i wycentruj drążki. Po „Gotowy” sam drążek uruchamia ruch. Prawy spust przyspiesza. Wycentruj oba drążki, aby się zatrzymać, albo zahamuj lewym spustem. Po hamowaniu puść oba spusty i wycentruj drążki. B zatrzymuje, X kończy sesję. [Pełna mapa](../README_PL.md).
5. Po długiej przerwie uruchom Venom XR ponownie z biblioteki. Stara karta może mieć wygasłą sesję. Przy „Brak połączenia” sprawdź Wi-Fi i działanie Venoma, następnie wybierz **Spróbuj ponownie**.

## Native room scanner with Vision

With both the current Venom XR launcher and separate native Quest scanner APK
installed, choose **Room scanner**. Create a Quest geometry scan in Vision on
the PC. Use A to start Quest Space Setup, inspect the overlay, X to save and B
to hand the saved map to Venom XR. Approve the matching connection code on the
PC. The app transfers the map automatically and reports successful receipt.
Review and finish the scan in Vision. If pairing fails, retry from the app or
recover the saved JSON using the documented ADB procedure. Manual session and
token entry was removed from the native app; the browser retains its recovery
connection. The scanner preserves the local JSON and diagnostic pose CSV.
Only the JSON is transferred. A missing scanner is reported in the launcher.
See [scanner build and recovery steps](../quest-scanner/README.md).

### Natywny skaner pomieszczeń

Po zainstalowaniu aktualnego launchera Venom XR i osobnego APK skanera wybierz
**Skaner pomieszczeń**. Na PC utwórz skan geometrii Quest w Vision.
W goglach naciśnij A (systemowy skan), sprawdź geometrię, X (zapis),
B (przekazanie do Venom). Zatwierdź połączenie z tym samym oznaczeniem na PC.
Mapa zostanie wysłana automatycznie. Sprawdź ją w Vision i zakończ skan na PC.
W razie błędu ponów połączenie lub odzyskaj lokalny JSON przez ADB zgodnie
z instrukcją skanera. Ręczne wpisywanie ID i tokenu w aplikacji natywnej zostało
usunięte; przeglądarka zachowuje połączenie awaryjne. Lokalny CSV z pozycjami
służy do diagnostyki.

## Native scanner remote sensor control

In the scanner's observation menu choose RGB, Environment Depth or both,
then explicitly grant operator access. Vision and Smart Life can stop and
restart the granted modalities independently while the foreground scanner
retains a valid grant. Pose publication is also controllable. Stopping every
modality closes Camera2, disables Environment Depth and stops optional
pose publication and diagnostics, leaving a small two-second control poll.
Local STOP, app pause or an expired control lease require new local consent.
System tracking, Boundary and sleep remain managed by Horizon OS.
The separate Camera2 RGB/stereo activity keeps its local stop and profile selection.

### Zdalne sterowanie czujnikami skanera

W menu obserwacji natywnego skanera wybierz RGB, Environment Depth lub oba
źródła, następnie jawnie udziel zgody operatorowi. Vision i Smart Life mogą
niezależnie zatrzymać i ponownie uruchomić udostępnione czujniki, w tym
publikowanie pozy, dopóki skaner pozostaje na pierwszym planie i zachowuje
ważną zgodę. Wyłączenie wszystkich opcji zamyka Camera2, dezaktywuje
Environment Depth i zatrzymuje opcjonalne publikowanie pozy oraz jej
diagnostykę. Co dwie sekundy pozostaje tylko lekkie zapytanie o polecenia.
Lokalny STOP, przejście aplikacji w tło lub wygaśnięcie sesji sterowania
wymagają ponownego udzielenia zgody w goglach. Śledzenie systemowe, Boundary
i uśpienie gogli pozostają zarządzane przez Horizon OS. Osobny tryb Camera2
RGB/stereo w launcherze zachowuje lokalny STOP oraz wybór profilu.

## Quest cameras with Camera2

In Venom XR 1.3 select **Vision · Quest cameras**, grant camera permission if requested, choose a camera profile and audience, then select **Start cameras**. Opening this view alone keeps the cameras off. The default **Only here · analysis on Venom** displays the result on the headset. Choose **Private access code** to view the same active session in Vision with a new code, or **Share with the Venom operator** to make its preview available to the authenticated operator on the LAN.

Select stereo (640 × 640 or 1280 × 1280 per eye) for two-camera analysis with depth when valid, or RGB (640 × 640 or 1280 × 1280) for a single left-camera view without distances. Full resolution is available for stationary-camera testing. Use a well-lit, textured scene. The native window shows detected objects, confidence, processing round-trip time and a center dot. Treat stereo distances as estimates.

During an active stereo operator session, Vision's camera settings can switch between Stereo 640 and Stereo 1280. The headset closes the current capture and starts a new session with the same operator audience. The panel confirms the actual capture profile from the new stream. **Stop cameras**, **Back**, pausing the activity or switching off the screen ends the session and requests server-side revocation. A fresh explicit Start is required on return. Changing the audience or manually changing the profile requires stopping first. The last view expires after a few seconds. A brief network interruption in an active foreground session can recover automatically within 20 seconds, with fresh frames only. The app checks server capabilities before opening the cameras and uses the versioned Quest endpoint. A server without this contract is reported as incompatible.

The Quest 3 profile selects passthrough cameras by their Meta source and position metadata, uses native 1280 × 1280 input, and keeps factory Camera2 poses for stereo. At most one frame or pair is sent at a time over HTTPS. Stereo prefers timestamp gaps within 5 ms, waits up to 150 ms for a better match when the gap is 5–15 ms, and then accepts fresh pairs up to 15 ms for preview only. Greater gaps are discarded. The server independently validates geometry and timing before assigning depth. Camera images stay in memory.

### Kamery gogli

W Venom XR 1.3 wybierz **Vision · kamery Questa**, udziel zgody na dostęp do kamer, jeśli aplikacja o nią poprosi, wybierz profil i odbiorcę, a potem **Włącz kamery**. Otwarcie samego widoku pozostawia kamery wyłączone. Domyślna opcja **Tylko tutaj · analiza w Venomie** pokazuje wynik na goglach. Wybierz kod dostępu prywatnego, aby oglądać tę samą aktywną sesję w Vision z nowym kodem, albo udostępnienie operatorowi Venoma, aby podgląd był dostępny dla uwierzytelnionego operatora w sieci lokalnej.

Wybierz stereo (640 × 640 lub 1280 × 1280 na oko), aby uzyskać analizę z dwóch kamer i wiarygodną głębię, lub RGB (640 × 640 lub 1280 × 1280), by korzystać z jednej lewej kamery bez pomiarów odległości. Pełna rozdzielczość jest dostępna do testów kamery stacjonarnej. Okno pokazuje obiekty, pewność rozpoznania, czas analizy z przesłaniem obrazu i punkt na środku kadru. Odległości stereo są przybliżone.

Podczas aktywnej sesji stereo operatora w ustawieniach kamery Vision można przełączać Stereo 640 i Stereo 1280. Gogle zamykają bieżące przechwytywanie i rozpoczynają nową sesję z tym samym odbiorcą. Panel potwierdza rzeczywisty profil na podstawie nowego strumienia. **Zatrzymaj kamery**, **Wróć**, przejście w tło lub wyłączenie ekranu kończy sesję i zleca jej unieważnienie na serwerze. Po powrocie trzeba jawnie włączyć kamery. Przed zmianą odbiorcy lub ręczną zmianą profilu trzeba zatrzymać poprzednią sesję. Ostatni podgląd wygasa po kilku sekundach. Krótką przerwę w sieci aktywna sesja na pierwszym planie może automatycznie nadrobić w ciągu 20 sekund, wysyłając świeże klatki. Aplikacja sprawdza możliwości serwera przed otwarciem kamer i korzysta z wersjonowanej ścieżki Quest. Zgłasza niezgodność, gdy serwer nie obsługuje tego kontraktu.

Profil Questa 3 wybiera kamery na podstawie metadanych Meta, korzysta z natywnego obrazu 1280 × 1280 i zachowuje fabryczną geometrię Camera2 dla stereo. Przez HTTPS trafia najwyżej jedna klatka lub para w danej chwili. Stereo preferuje różnicę znaczników czasu do 5 ms, a przy różnicy 5–15 ms przez 150 ms szuka lepiej zsynchronizowanej pary. Później dopuszcza świeżą parę do 15 ms do samego podglądu. Większe różnice są odrzucane. Serwer niezależnie weryfikuje geometrię i synchronizację przed przypisaniem głębi. Obrazy kamer pozostają w pamięci.

## Local room scene export

The XR module provides an [offline scene and pose adapter](spatial-scene.md) for a future Quest scene producer. An SDK-neutral local export can be converted into Vision's versioned spatial map. Real room geometry and camera/world poses require separate physical validation.

## Venom Vision in WebXR

Choose Vision before entering a live Rider-Pi or Loona session to see detections on the HUD. The default is off. Vision samples the current robot image and sends JPEG frames to the Venom host. It opens no second camera and issues no drive commands. Stale results disappear when the picture or analysis stops. The host needs the Vision module enabled. Rebuild and install the Quest app to include the new UI and its relay route for `POST /api/vision/v1/live`.

The HUD shows the class, tracking ID and confidence next to each detection. The header lists up to three moving IDs and warns about poor lighting when the host reports it. Motion describes changes in the image and can also reflect camera movement. An expired or missing analysis clears all tracks. A count of zero means the latest analysis returned no detections.

Włącz **Vision** przed wejściem do VR z Riderem lub Looną. Przy ramce zobaczysz klasę obiektu, numer śledzenia i pewność rozpoznania. Nagłówek pokazuje do trzech numerów obiektów w ruchu i ostrzega o złym oświetleniu, jeśli serwer ocenia jakość obrazu. Ruch w kadrze może wynikać również z obrotu kamery. Gdy wynik wygasa lub analiza przestaje działać, ramki i numery znikają. „Obiekty 0” oznacza, że ostatnia analiza nie wykryła obiektów.

**Vision · headset camera without a robot** is a separate, opt-in AR preview. It requests WebXR Raw Camera Access and sends one camera view to the same host for analysis. Use a trigger to exit. If the browser lacks this feature or access is denied, the panel reports it and stops. Robot sessions never request headset camera access.

## How it works

In robot mode the sideloaded Android launcher uses the headset's Meta browser to render immersive WebXR. It packages the same XRPanel React component and scene as the Venom web module. The UI starts without loading the desktop shell, a dev server websocket or the PC emulator. The Android service checks the Venom XR status endpoint over HTTPS, then opens a single-use link on headset loopback. A fixed local origin keeps browser permissions stable across launches. The app does not set browser permissions.

Only the app trusts the supplied public Caddy CA for its HTTPS connection to the configured private IPv4 address. Certificate and IP verification stay enabled. The relay binds to 127.0.0.1:39463 on the headset, allows only XR routes, the Vision frame upload and the robot endpoints used by the panel, requires a session cookie and checks same-origin writes. It stops after about ten minutes without authenticated API requests. The headset's browser handles Loona WebRTC media. The PC must still run Venom and its HTTPS service.

## Installation and maintenance

The Windows setup uses Node, Python with pythonw, the Android SDK and a signed-in private Wi-Fi profile. Reserve both addresses in DHCP. On this installation the PC uses 192.168.1.179 and Quest uses 192.168.1.34. The Windows relay listens on the PC Wi-Fi address on TCP 3443 for the configured Quest IP and passes TLS to Caddy on 127.0.0.1:3443. An existing Windows portproxy can own the same listener instead and has its own access rules. The installer does not change Windows Firewall or portproxy.

Copy the two script pairs from `scripts/` to a Windows directory before running them in PowerShell. Use the actual IPs and headset serial. The optional USB helper restores only the authorized headset's port 3300 on connection. The Wi-Fi APK does not use it.

```powershell
.\quest_wifi.ps1 -WifiAddress 192.168.1.179 -QuestAddress 192.168.1.34
.\install_quest_usb.ps1 -Serial YOUR_QUEST_SERIAL -Start
```

If only the Quest IP changes, rerun the Wi-Fi installer with the new Quest address. If the PC address changes, also update the Caddy site and build the APK with the new PC address. The same applies to rebuilding after replacing the Caddy CA or changing the bundled XR client. To remove the startup helpers use `quest_wifi.ps1 -Remove` and `install_quest_usb.ps1 -Uninstall`. Removing the helpers leaves the APK installed.

With Vision on, aim the right Touch at a detection and tap Y on the left Touch. A white ring marks the pointer. The smallest box under the pointer becomes the pink target. Tap Y on that target again or on empty video to clear it. A, B, the brake, loss of a controller or a closed stream clear the selection. The simulated following direction in the header is display only. Its STOP applies to the simulation. Use B to stop manual driving.

### Building on Ubuntu-Venom in WSL

Use a JDK with the compiler module and keytool, Windows Android SDK platform 35 and build-tools 35.0.1, the module's frontend dependencies from CI and the sibling Loona module. The default SDK location comes from Windows LOCALAPPDATA. Set ANDROID_SDK_ROOT to a WSL path to override it. Run from the XR repository.

```bash
VENOM_WIFI_ADDRESS=192.168.1.179 ../../.venv/bin/python quest/build.py
node tests/web/rider-device-mock.mjs --apk
node tests/web/quest-modes.mjs
node --test tests/web/quest-wifi.test.mjs
../../.venv/bin/python -m pytest -q tests/test_quest_usb_restore.py
mkdir -p build/quest/tests
java -m jdk.compiler/com.sun.tools.javac.Main -d build/quest/tests quest/src/Relay.java quest/src/QuestSession.java quest/src/Stereo.java quest/src/CatalogLabel.java quest/src/ScanTransfer.java quest/tests/*.java
java -cp build/quest/tests pl.venom.xr.RelayTest
java -cp build/quest/tests pl.venom.xr.StereoTest
java -cp build/quest/tests pl.venom.xr.QuestSessionTest
java -cp build/quest/tests pl.venom.xr.CatalogLabelTest
java -cp build/quest/tests pl.venom.xr.ScanTransferTest
```

The build embeds only the public root certificate from `~/.config/venom/https/data/caddy/pki/authorities/local/root.crt`. Keep the signing key and password under `~/.local/share/venom-xr/` private and backed up to retain upgrade compatibility. The APK fixture uses unzip and Playwright, intercepts every request and runs with emulated Touch. It never drives a robot.

Copy `build/quest/VenomXR.apk` to a local Windows directory. With the paired Quest connected for installation, run from that directory in PowerShell.

```powershell
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb -s YOUR_QUEST_SERIAL install -r .\VenomXR.apk
& $adb -s YOUR_QUEST_SERIAL shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p pl.venom.xr
```

The second command checks the same launcher intent without picking a robot. A successful launch, WebXR support and a connected controller are distinct observations. Only an immersive frame confirms rendering in VR.
