using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using Unity.Collections;
using UnityEngine;
using UnityEngine.XR;

namespace Venom.QuestScanner
{
    public sealed class ScannerScene : MonoBehaviour
    {
        public OVRCameraRig Rig;
        public TextMesh Hud;
        public Material OverlayMaterial;
        public EnvironmentObservation Observation;
        private bool observationMenu;
        private EnvironmentObservation.Mode observationMode;
        private ScannerGeometry snapshot;
        private Guid snapshotId;
        private long observedMs;
        private bool busy;
        private bool setupArmed;
        private int trackingEpoch;
        private GameObject overlay;
        private Mesh overlayMesh;
        private ScannerGuide guide;
        private enum HardwarePhase { Ready, Setup, Reading, Verify, Complete }
        private HardwarePhase phase;
        private string runId;
        private string lastSavedMap;
        private float nextPoseSample;
        private int trackedSamples;
        private readonly List<string> poseRows = new();
        private const string PoseHeader = "utc_ms,elapsed_s,epoch,tracked,x,y,z,qx,qy,qz,qw";

        private bool Tracked()
        {
            var head = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            return head.isValid && head.TryGetFeatureValue(CommonUsages.isTracked, out bool tracked) && tracked;
        }

        private void Status(string text)
        {
            Debug.Log("VENOM_SCANNER: " + text);
            if (setupArmed)
            {
                Hud.text = (snapshot == null ? "1/3  POMIESZCZENIE" : "2/3  SPRAWDŹ PRZEDMIOTY") +
                    "\n" + text + "\nB · potwierdź";
                guide?.Highlight("B");
            }
            else if (phase == HardwarePhase.Complete)
            {
                Hud.text = "3/3  ZAPIS MAPY\n" + text + "\nB · ponów przekazanie   A · nowy skan";
                guide?.Highlight("B", "A");
            }
            else if (phase == HardwarePhase.Setup || phase == HardwarePhase.Reading)
            {
                Hud.text = "1/3  POMIESZCZENIE\n" + text;
                guide?.Highlight();
            }
            else if (phase == HardwarePhase.Verify && snapshot != null)
            {
                Hud.text = "2/3  SPRAWDŹ PRZEDMIOTY\n" + text +
                    "\nX · zakończ i zapisz   A · odśwież\nB 2× · popraw skan w Quest";
                guide?.Highlight("X", "A", "B");
            }
            else if (phase == HardwarePhase.Verify)
            {
                Hud.text = "1/3  POMIESZCZENIE\n" + text + "\nA · ponów odczyt\nB 2× · powtórz skan w Quest";
                guide?.Highlight("A", "B");
            }
            else
            {
                Hud.text = "1/3  POMIESZCZENIE\n" + text + "\nA · rozpocznij skan\nY · kamery (PoC)";
                guide?.Highlight("A");
            }
        }

        private void Start()
        {
            if (OVRManager.display != null) OVRManager.display.RecenteredPose += Invalidate;
            Rig.TrackingSpaceChanged += TrackingSpaceChanged;
            guide = new ScannerGuide(Hud.transform);
            Status("Otwórz skan Quest. Zaznacz ściany i podłogę.");
        }

        private void OnDestroy()
        {
            if (OVRManager.display != null) OVRManager.display.RecenteredPose -= Invalidate;
            if (Rig != null) Rig.TrackingSpaceChanged -= TrackingSpaceChanged;
            guide?.Dispose();
            Clear();
        }

        private void Clear()
        {
            snapshot = null;
            if (overlay != null) Destroy(overlay);
            if (overlayMesh != null) Destroy(overlayMesh);
            overlay = null;
            overlayMesh = null;
        }

        private void Invalidate()
        {
            trackingEpoch++;
            Observation?.InvalidateTracking();
            setupArmed = false;
            Clear();
            if (phase == HardwarePhase.Verify)
                Status("Pozycja uległa zmianie. Odczytaj pokój ponownie.");
        }

        private void TrackingSpaceChanged(Transform space) => Invalidate();

        private void OnApplicationPause(bool paused)
        {
            if (paused) Invalidate();
        }

        private bool wasTracked;
        private void Update()
        {
            bool tracked = Tracked();
            if (wasTracked && !tracked) Invalidate();
            wasTracked = tracked;
            if (!observationMenu && (phase == HardwarePhase.Setup || phase == HardwarePhase.Reading || phase == HardwarePhase.Verify))
                SamplePose();
            if (busy) return;

            bool chooseSensors = OVRInput.GetDown(OVRInput.Button.Four) || Input.GetKeyDown(KeyCode.F6);
            bool confirmSensors = OVRInput.GetDown(OVRInput.Button.One) || Input.GetKeyDown(KeyCode.F7);
            bool stopSensors = OVRInput.GetDown(OVRInput.Button.Two) || Input.GetKeyDown(KeyCode.F8);
            if (observationMenu)
            {
                if (stopSensors)
                {
                    Observation.StopSession();
                    observationMenu = false;
                    Status("Kamery zatrzymane.");
                    return;
                }
                if (!Observation.Armed)
                {
                    if (chooseSensors) observationMode = (EnvironmentObservation.Mode)(((int)observationMode + 1) % 3);
                    if (confirmSensors) Observation.Begin(observationMode);
                }
                Hud.text = Observation.Armed
                    ? "KAMERY · zdalne sterowanie lokalnego Venoma\n" + Observation.Status + "\nB / F8 · STOP i cofnij zgodę"
                    : "KAMERY · " + observationMode + "\nY / F6 · tryb   A / F7 · udostępnij pomiary i sterowanie\nB / F8 · anuluj\n" + Observation.Status;
                return;
            }
            if (chooseSensors)
            {
                setupArmed = false;
                observationMenu = true;
                observationMode = EnvironmentObservation.Mode.Both;
                guide?.Highlight();
                Hud.text = "KAMERY · " + observationMode + "\nY / F6 · tryb   A / F7 · udostępnij pomiary i sterowanie\nB / F8 · anuluj";
                return;
            }

            if (OVRInput.GetDown(OVRInput.Button.One))
            {
                setupArmed = false;
                if (phase == HardwarePhase.Ready || phase == HardwarePhase.Complete)
                    BeginScan();
                else if (phase == HardwarePhase.Verify)
                    StartCoroutine(AcquireScene());
            }
            else if (phase == HardwarePhase.Complete && OVRInput.GetDown(OVRInput.Button.Two))
            {
                SendToVenom();
            }
            else if (phase == HardwarePhase.Verify && OVRInput.GetDown(OVRInput.Button.Two))
            {
                if (!setupArmed)
                {
                    setupArmed = true;
                    Status("Ponownie naciśnij B, aby otworzyć skan Quest.");
                }
                else
                {
                    setupArmed = false;
                    SpaceSetup();
                }
            }
            else if (phase == HardwarePhase.Verify && OVRInput.GetDown(OVRInput.Button.Three))
            {
                setupArmed = false;
                Export();
            }
        }

        private void SamplePose()
        {
            if (Time.realtimeSinceStartup < nextPoseSample || poseRows.Count >= 7200) return;
            nextPoseSample = Time.realtimeSinceStartup + 0.5f;
            var head = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            bool positionTracked = OVRPlugin.GetNodePositionTracked(OVRPlugin.Node.EyeCenter);
            bool rotationTracked = OVRPlugin.GetNodeOrientationTracked(OVRPlugin.Node.EyeCenter);
            Vector3 position = default;
            Quaternion rotation = default;
            bool valid = Tracked() && positionTracked && rotationTracked &&
                head.TryGetFeatureValue(CommonUsages.devicePosition, out position) &&
                head.TryGetFeatureValue(CommonUsages.deviceRotation, out rotation);
            string prefix = FormattableString.Invariant($"{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()},{Time.realtimeSinceStartup:F3},{trackingEpoch},{(valid ? 1 : 0)}");
            string row = valid
                ? prefix + FormattableString.Invariant($",{position.x:F5},{position.y:F5},{position.z:F5},{rotation.x:F6},{rotation.y:F6},{rotation.z:F6},{rotation.w:F6}")
                : prefix + ",,,,,,,";
            poseRows.Add(row);
            if (valid) trackedSamples++;
            Debug.Log($"VENOM_SCANNER: hardware phase={phase}; position={positionTracked}; rotation={rotationTracked}; pose={row}");
        }

        private void BeginScan()
        {
            if (!OVRPermissionsRequester.IsPermissionGranted(OVRPermissionsRequester.Permission.Scene))
            {
                OVRPermissionsRequester.Request(new[] { OVRPermissionsRequester.Permission.Scene });
                Status("Po zamknięciu okna ponów A.");
                return;
            }
            if (!Tracked())
            {
                Status("Rozejrzyj się, aby odzyskać pozycję.");
                return;
            }
            runId = Guid.NewGuid().ToString("N");
            poseRows.Clear();
            trackedSamples = 0;
            nextPoseSample = 0;
            SpaceSetup();
        }

        private async void SpaceSetup()
        {
            phase = HardwarePhase.Setup;
            busy = true;
            Invalidate();
            Status("Wykonaj skan ścian i przedmiotów w panelu Quest.");
            bool success = false;
            try
            {
                success = await OVRScene.RequestSpaceSetup();
            }
            catch (Exception ex) { Debug.LogWarning(ex); }
            finally { busy = false; }
            Debug.Log("VENOM_SCANNER: hardware setup returned=" + success);
            if (!success)
            {
                phase = HardwarePhase.Ready;
                Status("Skan Quest przerwany. Spróbuj ponownie.");
                return;
            }
            StartCoroutine(AcquireScene());
        }

        private IEnumerator AcquireScene()
        {
            phase = HardwarePhase.Reading;
            busy = true;
            Status("Odczyt mapy pokoju…");
            float deadline = Time.realtimeSinceStartup + 20f;
            while (!Tracked() && Time.realtimeSinceStartup < deadline) yield return null;
            if (Tracked())
            {
                ReadScene();
                while (busy) yield return null;
            }
            busy = false;
            phase = HardwarePhase.Verify;
            if (snapshot == null)
                Status("Brak aktualnej mapy. Odśwież odczyt lub powtórz skan.");
            else
                Status("Obejdź pokój. Sprawdź obrysy przedmiotów.\nJeśli czegoś brakuje, popraw skan w Quest.");
        }

        private async void ReadScene()
        {
            Clear();
            busy = true;
            Hud.text = "1/3  POMIESZCZENIE\nOdczyt mapy pokoju…";
            guide?.Highlight();
            int epoch = trackingEpoch;
            var candidate = new ScannerGeometry();
            var owned = new HashSet<OVRAnchor>();
            var processed = new HashSet<OVRAnchor>();
            int skipped = 0;
            try
            {
                var rooms = new List<OVRAnchor>();
                var result = await OVRAnchor.FetchAnchorsAsync(rooms,
                    new OVRAnchor.FetchOptions { SingleComponentType = typeof(OVRRoomLayout) });
                foreach (var room in rooms) owned.Add(room);
                if (!result.Success)
                {
                    Debug.LogWarning("Scene query failed: " + result.Status);
                    Status("Nie udało się odczytać pokoju. Spróbuj ponownie.");
                    return;
                }
                foreach (var room in rooms)
                {
                    if (room.TryGetComponent(out OVRAnchorContainer container))
                    {
                        var children = new List<OVRAnchor>();
                        var childResult = await container.FetchAnchorsAsync(children);
                        foreach (var child in children) owned.Add(child);
                        if (!childResult.Success) { skipped++; continue; }
                        foreach (var child in children)
                        {
                            if (!processed.Add(child)) continue;
                            if (!child.TryGetComponent(out OVRLocatable locatable)) { skipped++; continue; }
                            if (!locatable.IsEnabled) await locatable.SetEnabledAsync(true);
                            if (epoch != trackingEpoch || !Tracked())
                            {
                                Status("Rozejrzyj się i ponów odczyt pokoju.");
                                return;
                            }
                            if (!locatable.TryGetSceneAnchorPose(out var pose) ||
                                !pose.Position.HasValue || !pose.Rotation.HasValue ||
                                !pose.IsPositionTracked || !pose.IsRotationTracked)
                            {
                                skipped++;
                                continue;
                            }

                            if (!ReadGeometry(candidate, child, pose.Position.Value, pose.Rotation.Value))
                                skipped++;
                        }
                    }
                    else skipped++;
                }
                if (epoch != trackingEpoch || !Tracked() || candidate.Layers.Count == 0)
                {
                    Status("Brak mapy pokoju. Uruchom skan w Quest.");
                    return;
                }
                snapshot = candidate;
                snapshotId = Guid.NewGuid();
                observedMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                ShowOverlay();
                Debug.Log($"Scene layers: {snapshot.Layers.Count}; skipped anchors: {skipped}");
                Debug.Log($"VENOM_SCANNER: geometry ready layers={snapshot.Layers.Count}");
            }
            catch (Exception ex)
            {
                Clear();
                Debug.LogWarning(ex);
                Status("Nie udało się odczytać pokoju. Spróbuj ponownie.");
            }
            finally
            {
                foreach (var anchor in owned) anchor.Dispose();
                busy = false;
            }
        }

        private static bool ReadGeometry(ScannerGeometry candidate, OVRAnchor anchor,
            Vector3 position, Quaternion rotation)
        {
            bool added = false;
            string semantic = null;
            if (anchor.TryGetComponent(out OVRSemanticLabels labels) && labels.IsEnabled)
            {
                var classes = new List<OVRSemanticLabels.Classification>();
                try
                {
                    labels.GetClassifications(classes);
                    if (classes.Count == 1 && classes[0] != OVRSemanticLabels.Classification.Unknown &&
                        Enum.IsDefined(typeof(OVRSemanticLabels.Classification), classes[0]))
                        semantic = classes[0].ToString().ToLowerInvariant();
                }
                catch (Exception) { /* Geometry can be useful with absent semantics. */ }
            }
            if (anchor.TryGetComponent(out OVRBounded2D plane) && plane.IsEnabled &&
                plane.TryGetBoundaryPointsCount(out int count) && count >= 3 && count <= 4096)
            {
                using var buffer = new NativeArray<Vector2>(count, Allocator.Temp);
                if (plane.TryGetBoundaryPoints(buffer))
                {
                    if (count > 3 && buffer[0].Equals(buffer[count - 1])) count--;
                    var vertices = new Vector3[count];
                    for (int i = 0; i < count; i++)
                        vertices[i] = position + rotation * new Vector3(buffer[i].x, buffer[i].y, 0);
                    added = candidate.TryAdd(vertices, semantic: semantic);
                }
            }
            if (anchor.TryGetComponent(out OVRTriangleMesh mesh) && mesh.IsEnabled &&
                mesh.TryGetCounts(out int n, out int triangles) && n >= 3 &&
                n <= ScannerGeometry.MaxVertices - candidate.VertexCount &&
                triangles > 0 && triangles <= ScannerGeometry.MaxFaces - candidate.FaceCount)
            {
                using var vertices = new NativeArray<Vector3>(n, Allocator.Temp);
                using var indices = new NativeArray<int>(triangles * 3, Allocator.Temp);
                if (mesh.TryGetMesh(vertices, indices))
                {
                    var transformed = vertices.ToArray();
                    for (int i = 0; i < n; i++) transformed[i] = position + rotation * transformed[i];
                    added = candidate.TryAdd(transformed, indices.ToArray(), semantic) || added;
                }
            }
            return added;
        }

        private void ShowOverlay()
        {
            var positions = new List<Vector3>();
            const int MaxLineVertices = 100000;
            foreach (var layer in snapshot.Layers)
            {
                if (layer.Indices == null)
                {
                    for (int i = 0; i < layer.Vertices.Length && positions.Count + 2 <= MaxLineVertices; i++)
                    {
                        positions.Add(layer.Vertices[i]);
                        positions.Add(layer.Vertices[(i + 1) % layer.Vertices.Length]);
                    }
                }
                else
                {
                    int stride = Math.Max(1, layer.Indices.Length / 3 / 10000);
                    for (int i = 0; i < layer.Indices.Length && positions.Count + 6 <= MaxLineVertices; i += stride * 3)
                        for (int edge = 0; edge < 3; edge++)
                        {
                            positions.Add(layer.Vertices[layer.Indices[i + edge]]);
                            positions.Add(layer.Vertices[layer.Indices[i + (edge + 1) % 3]]);
                        }
                }
            }
            overlay = new GameObject("Local scene lines");
            overlay.transform.SetParent(Rig.trackingSpace, false);
            overlayMesh = new Mesh { indexFormat = UnityEngine.Rendering.IndexFormat.UInt32 };
            overlayMesh.SetVertices(positions);
            var indices = new int[positions.Count];
            for (int i = 0; i < indices.Length; i++) indices[i] = i;
            overlayMesh.SetIndices(indices, MeshTopology.Lines, 0);
            overlay.AddComponent<MeshFilter>().sharedMesh = overlayMesh;
            overlay.AddComponent<MeshRenderer>().sharedMaterial = OverlayMaterial;
        }

        private void Export()
        {
            if (snapshot == null || !Tracked())
            {
                Status("Najpierw odczytaj pokój.");
                return;
            }
            try
            {
                string file = "quest-" + snapshotId.ToString("N") + ".json";
                File.WriteAllText(Path.Combine(Application.persistentDataPath, file),
                    snapshot.Export(snapshotId, observedMs));
                string poses = "quest-hardware-" + runId + ".csv";
                File.WriteAllText(Path.Combine(Application.persistentDataPath, poses), PoseHeader + "\n" + string.Join("\n", poseRows));
                lastSavedMap = file;
                phase = HardwarePhase.Complete;
                Status("Mapa i pozycje zapisane w goglach.");
                Debug.Log($"VENOM_SCANNER: hardware complete map={file}; poses={poses}; layers={snapshot.Layers.Count}; tracked_samples={trackedSamples}");
                SendToVenom();
            }
            catch (Exception ex) { Debug.LogWarning(ex); Status("Nie udało się zapisać mapy. Spróbuj ponownie."); }
        }

        private void SendToVenom()
        {
            if (string.IsNullOrEmpty(lastSavedMap)) return;
#if UNITY_ANDROID && !UNITY_EDITOR
            try
            {
                using var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = player.GetStatic<AndroidJavaObject>("currentActivity");
                using var uriClass = new AndroidJavaClass("android.net.Uri");
                using var uri = uriClass.CallStatic<AndroidJavaObject>("parse",
                    "content://pl.venom.xr.scan.maps/" + lastSavedMap);
                using var intent = new AndroidJavaObject("android.content.Intent", "android.intent.action.SEND");
                intent.Call<AndroidJavaObject>("setClassName", "pl.venom.xr", "pl.venom.xr.ScanImportActivity")?.Dispose();
                intent.Call<AndroidJavaObject>("setDataAndType", uri, "application/json")?.Dispose();
                intent.Call<AndroidJavaObject>("addFlags", 1)?.Dispose(); // FLAG_GRANT_READ_URI_PERMISSION
                activity.Call("startActivity", intent);
                Status("Mapa zapisana. Sprawdź odbiór w Vision na komputerze.");
            }
            catch (Exception ex)
            {
                Debug.LogWarning("VENOM_SCANNER: handoff unavailable " + ex.GetType().Name);
                Status("Nie można otworzyć Venom XR. Mapa pozostaje zapisana.");
            }
#else
            Status("Przekazanie do Venom jest dostępne w goglach.");
#endif
        }

    }
}
