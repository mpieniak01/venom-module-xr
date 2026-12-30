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

With both the current Venom XR launcher and the separate native Quest scanner
APK installed, choose **Room scanner** from the app. In Vision on the PC
create a Quest geometry scan and generate its transfer token. In the native
scanner use A to start Quest Space Setup, inspect the overlay, X to save and B
to open the pairing activity. Enter the session ID and Quest token, and select
**Send saved map**. A confirmed transfer displays the staged map identity;
review and finish it in Vision. Select Venom XR menu to return to the launcher
or Back to return to the scanner. The scanner retains the local JSON and
diagnostic pose CSV. Only the JSON is transferred. A missing scanner is
reported in the launcher. See [the scanner build and qualification steps](../quest-scanner/README.md).

### Natywny skaner pomieszczeń

Po zainstalowaniu aktualnego launchera Venom XR i osobnego APK skanera wybierz
**Skaner pomieszczeń**. Na PC utwórz sesję skanu geometrii Quest w Vision i
wygeneruj token transferu. W goglach naciśnij A (systemowy skan), sprawdź
geometrię, X (zapis), B (przekazanie do Venom). Wpisz ID sesji oraz token,
następnie wybierz **Wyślij zapisaną mapę**. Po potwierdzeniu sprawdź mapę
w Vision i zakończ sesję na PC. Przycisk Menu Venom XR prowadzi do launchera,
a Wróć do skanera. Mapa pozostaje w stanie pending, w lokalnym
układzie skanera. Lokalny CSV z pozycjami służy do diagnostyki.

## Quest cameras with Camera2

To add the headset to the camera grid, choose **Share with Vision** while the cameras are running and enter the private code on the Vision page. Stop sharing or leave the camera window to end updates. The last view expires after a few seconds.

In Venom XR 1.2 select **Vision · Quest cameras** and allow the headset camera permission. Use a textured, well-lit scene. The native window shows the rectified left image, detected objects, confidence, processing round-trip time and a center dot. Distances appear only for valid stereo depth. An empty distance means insufficient evidence at that location. Treat values as estimates. Select **Stop cameras** or **Back** to close both streams. Pausing the window also stops capture. Use **Start cameras** to resume.

The app selects two passthrough cameras by their Meta source and position metadata. The Quest 3 profile requires 1280 × 1280 input and factory Camera2 poses relative to the gyroscope. It samples the entire field at 640 × 640 and sends at most one pair at a time over HTTPS to the configured Venom host. It prefers timestamps within 5 ms. If the first candidate is 5–15 ms apart, it looks for a better match for 150 ms, then accepts a fresh pair up to 15 ms apart for RGB preview. Larger offsets are always discarded. The VenomVision log includes the timestamp gap (`skew_ms`) and the likely `reason` whenever center depth is missing. The server independently checks geometry and synchronization before assigning distance. The app keeps images in memory only. It never uses the robot service, a browser session or automation credentials for this mode. The Vision server needs the Camera2 packet contract. HTTP 422 may indicate an older server.

### Kamery gogli

Aby dodać gogle do siatki kamer, przy działających kamerach wybierz **Udostępnij w Vision** i wpisz prywatny kod w zakładce Vision. Zakończenie udostępniania lub wyjście z okna kamer zatrzymuje aktualizacje. Ostatni obraz wygasa po kilku sekundach.

W Venom XR 1.2 wybierz **Vision · kamery Questa** i zezwól na dostęp do kamer. Skieruj wzrok na dobrze oświetlone przedmioty o widocznej fakturze. Okno pokazuje skorygowany obraz lewej kamery, wykryte obiekty, pewność rozpoznania, czas analizy z przesłaniem obrazu i punkt na środku kadru. Odległość w metrach jest przybliżona. Brak wyniku oznacza, że w danym miejscu nie ma wiarygodnego pomiaru stereo. Wybierz **Zatrzymaj kamery** lub **Wróć**. Przejście w tło również wyłącza obie kamery. Po powrocie wybierz **Włącz kamery**.

Obrazy z obu kamer trafiają przez HTTPS do lokalnego Venoma z włączonym modułem Vision. Aplikacja przetwarza je w pamięci i wybiera pary z różnicą czasu do 5 ms. Gdy różnica przekracza 5 ms i nie przekracza 15 ms, przez 150 ms szuka lepiej zsynchronizowanej pary. Później dopuszcza świeżą parę do 15 ms do samego podglądu RGB. Zawsze odrzuca większe różnice. Przy braku odległości w środku kadru dziennik VenomVision podaje różnicę czasu (`skew_ms`) i prawdopodobną przyczynę (`reason`). W tym trybie nie uruchamia przeglądarki, połączenia z robotem ani automatyzacji. Przy błędzie HTTP 422 sprawdź wersję serwera i obsługę metadanych Camera2.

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
java -m jdk.compiler/com.sun.tools.javac.Main -d build/quest/tests quest/src/Relay.java quest/src/Stereo.java quest/src/CatalogLabel.java quest/src/ScanTransfer.java quest/tests/*.java
java -cp build/quest/tests pl.venom.xr.RelayTest
java -cp build/quest/tests pl.venom.xr.StereoTest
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
