using System;
using System.Collections.Generic;
using System.IO;
using Unity.Collections;
using UnityEngine;
using UnityEngine.XR;
using UnityEngine.XR.OpenXR;

namespace Venom.QuestScanner
{
    public sealed class ScannerScene : MonoBehaviour
    {
        public OVRCameraRig Rig;
        public TextMesh Hud;
        public Material OverlayMaterial;
        private ScannerGeometry snapshot;
        private Guid snapshotId;
        private long observedMs;
        private bool busy;
        private bool setupArmed;
        private int trackingEpoch;
        private GameObject overlay;
        private Mesh overlayMesh;

        private bool Tracked()
        {
            var head = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            return head.isValid && head.TryGetFeatureValue(CommonUsages.isTracked, out bool tracked) && tracked;
        }

        private void Status(string text) => Hud.text =
            "Venom Quest Scan PoC\nA: read scene / permission\nB twice: Space Setup\nX: local JSON export  Y: probes\n" + text;

        private void Start()
        {
            if (OVRManager.display != null) OVRManager.display.RecenteredPose += Invalidate;
            Rig.TrackingSpaceChanged += TrackingSpaceChanged;
            Status("Waiting for operator.");
        }

        private void OnDestroy()
        {
            if (OVRManager.display != null) OVRManager.display.RecenteredPose -= Invalidate;
            if (Rig != null) Rig.TrackingSpaceChanged -= TrackingSpaceChanged;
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
            Clear();
            Status("Tracking origin changed. Read scene again.");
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
            if (busy) return;

            if (OVRInput.GetDown(OVRInput.Button.One))
            {
                setupArmed = false;
                if (!OVRPermissionsRequester.IsPermissionGranted(OVRPermissionsRequester.Permission.Scene))
                {
                    OVRPermissionsRequester.Request(new[] { OVRPermissionsRequester.Permission.Scene });
                    Status("Grant Scene permission, then press A.");
                }
                else if (tracked)
                    ReadScene();
                else Status("Head tracking unavailable.");
            }
            else if (OVRInput.GetDown(OVRInput.Button.Two))
            {
                if (!setupArmed)
                {
                    setupArmed = true;
                    Status("Press B again to open system Space Setup.");
                }
                else
                {
                    setupArmed = false;
                    SpaceSetup();
                }
            }
            else if (OVRInput.GetDown(OVRInput.Button.Three))
            {
                setupArmed = false;
                Export();
            }
            else if (OVRInput.GetDown(OVRInput.Button.Four))
            {
                setupArmed = false;
                Probe();
            }
        }

        private async void SpaceSetup()
        {
            busy = true;
            Invalidate();
            try
            {
                await OVRScene.RequestSpaceSetup();
                Status("Space Setup returned. Press A to query actual anchors.");
            }
            catch (Exception ex) { Status("Space Setup error: " + ex.GetType().Name); }
            finally { busy = false; }
        }

        private async void ReadScene()
        {
            Clear();
            busy = true;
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
                    Status("Scene query failed: " + result.Status);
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
                                Status("Tracking lost. Scene discarded.");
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
                    Status("No usable tracked scene geometry. Use Space Setup / retry.");
                    return;
                }
                snapshot = candidate;
                snapshotId = Guid.NewGuid();
                observedMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                ShowOverlay();
                Status($"Layers: {snapshot.Layers.Count}; vertices: {snapshot.VertexCount}\nSkipped anchors: {skipped}\nLocal frame; geometry pending verification.");
            }
            catch (Exception ex)
            {
                Clear();
                Status("Scene read error: " + ex.GetType().Name);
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
                Status("Read a tracked scene first.");
                return;
            }
            try
            {
                string file = "quest-" + snapshotId.ToString("N") + ".json";
                File.WriteAllText(Path.Combine(Application.persistentDataPath, file),
                    snapshot.Export(snapshotId, observedMs));
                Status("Saved locally:\n" + file);
            }
            catch (Exception ex) { Status("Export error: " + ex.GetType().Name); }
        }

        private void Probe()
        {
            string depth = OpenXRRuntime.IsExtensionEnabled("XR_META_environment_depth")
                ? "extension enabled; no depth samples" : "extension unavailable or not enabled";
            if (!OVRPermissionsRequester.IsPermissionGranted(OVRPermissionsRequester.Permission.PassthroughCameraAccess))
            {
                OVRPermissionsRequester.Request(new[] { OVRPermissionsRequester.Permission.PassthroughCameraAccess });
                Status("Camera permission requested. Retry Y.\nDepth: " + depth);
                return;
            }
#if UNITY_ANDROID && !UNITY_EDITOR
            try
            {
                using var activityClass = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = activityClass.GetStatic<AndroidJavaObject>("currentActivity");
                using var manager = activity.Call<AndroidJavaObject>("getSystemService", "camera");
                var ids = manager.Call<string[]>("getCameraIdList");
                Status($"Camera IDs visible: {ids.Length}; no frames\nDepth: {depth}");
            }
            catch (Exception ex) { Status("Camera probe error: " + ex.GetType().Name + "\nDepth: " + depth); }
#else
            Status("Camera probe requires Android.\nDepth: " + depth);
#endif
        }
    }
}
