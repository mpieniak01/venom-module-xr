using System;
using System.Collections;
using Meta.XR.BuildingBlocks.AIBlocks;
using Meta.XR.EnvironmentDepth;
using UnityEngine;
using UnityEngine.XR;

namespace Venom.QuestScanner
{
    // Independent sensor records. A shared envelope is not a synchronization claim.
    public sealed class EnvironmentObservation : MonoBehaviour
    {
        [Serializable] private sealed class Stamp
        {
            public string ns, clock_domain, kind, uncertainty_ns;
        }
        [Serializable] private sealed class DepthRecord
        {
            public Stamp timestamp;
            public bool valid;
            public int width, height;
            public string encoding, data_base64, frame_id;
            public Calibration calibration;
            public DepthGeometry geometry;
        }
        [Serializable] private sealed class Calibration
        {
            public float fx, fy, cx, cy;
            public string frame_id;
        }
        [Serializable] private sealed class DepthGeometry
        {
            public string depth_kind, projection_source, tracking_frame_id;
            public float[] position_m, orientation_xyzw, view_projection_row_major;
            public Stamp sample_timestamp;
        }
        [Serializable] private sealed class PoseRecord
        {
            public Stamp timestamp;
            public bool valid;
            public string frame_id;
            public float[] position_m, orientation_xyzw;
        }

        public GameObject DepthObject;
        public DepthTextureAccess DepthAccess;
        public enum Mode { Depth, Rgb, Both }
        public bool Active { get; private set; }
        public bool Armed { get; private set; }
        public string Status { get; private set; } = "Zatrzymano";

        [Serializable] private sealed class Sensors
        {
            public bool rgb, depth, pose;
            public bool Any => rgb || depth || pose;
            public bool Allows(Sensors value) =>
                (!value.rgb || rgb) && (!value.depth || depth) && (!value.pose || pose);
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        [Serializable] private sealed class Command
        {
            public int revision = 0;
            public float lease_seconds = 0;
            public bool can_control = false;
            public Sensors desired = null;
        }

        private string grant, session;
        private Sensors allowed, desired, capturing;
        private int revision, failedRevision, sequence;
        private double nextPoll, pollSentAt, leaseUntil;
#endif
        private int trackingEpoch;
        private double next, depthRequestedAt;
        private double batchDeadline;
        private bool depthPending, batchPending, resettingDepth;
        private string depthJson;
        private Stamp depthStamp, depthSampleStamp;
        private int depthSourceSize;
        private Matrix4x4 depthTrackingLocalToWorld;
        private bool depthTrackingValid;
        private int generation, depthGeneration, depthEpoch;
#if UNITY_ANDROID && !UNITY_EDITOR
        private AndroidJavaObject transport, closingTransport, control, retiringControl;
        private string retiredSession;
        private int retiredRevision;
        private bool closingDepth;

#endif

        private static Stamp Now(string kind) => new Stamp {
            ns = ((long)(Time.realtimeSinceStartupAsDouble * 1e9)).ToString(),
            // Unity monotonic process clock, not a sensor exposure time.
            clock_domain = "unity_realtime", kind = kind
        };

        // A new grant always requires a local confirmation. It is intentionally
        // ephemeral, and the selected mode sets the maximum remotely allowed sensors.
        public bool Begin(Mode selected)
        {
            if (Armed || Active || depthPending || resettingDepth) return false;
#if UNITY_ANDROID && !UNITY_EDITOR
            if (closingTransport != null) return false;
#endif
            var sensors = new Sensors { rgb = selected != Mode.Depth, depth = selected != Mode.Rgb, pose = true };
            if (!CheckSensors(sensors, true)) return false;
#if UNITY_ANDROID && !UNITY_EDITOR
            try
            {
                grant = Guid.NewGuid().ToString("N");
                using var unity = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = unity.GetStatic<AndroidJavaObject>("currentActivity");
                control = new AndroidJavaObject("pl.venom.xr.scan.EnvironmentControl", activity, grant,
                    sensors.rgb, sensors.depth, sensors.pose);
                allowed = sensors;
                desired = null;
                revision = 0;
                failedRevision = 0;
                session = null;
                nextPoll = Time.realtimeSinceStartupAsDouble;
                leaseUntil = nextPoll + 10.0;
                Armed = true;
                Status = "Łączenie z lokalnym Venomem…";
                return true;
            }
            catch (Exception ex)
            {
                StopSession();
                Status = "Brak zaufanego transportu lokalnego: " + ex.GetType().Name;
                return false;
            }
#else
            Status = "Pomiary dostępne tylko na urządzeniu Android.";
            return false;
#endif
        }

        private bool CheckSensors(Sensors sensors, bool interactive)
        {
            if (sensors.rgb && !OVRPermissionsRequester.IsPermissionGranted(
                    OVRPermissionsRequester.Permission.PassthroughCameraAccess))
            {
                if (interactive) OVRPermissionsRequester.Request(new[] {
                    OVRPermissionsRequester.Permission.PassthroughCameraAccess });
                Status = "Udostępnij uprawnienie kamery, potem potwierdź ponownie.";
                return false;
            }
            if (sensors.depth && !OVRPermissionsRequester.IsPermissionGranted(OVRPermissionsRequester.Permission.Scene))
            {
                if (interactive) OVRPermissionsRequester.Request(new[] { OVRPermissionsRequester.Permission.Scene });
                Status = "Udostępnij uprawnienie przestrzeni, potem potwierdź ponownie.";
                return false;
            }
            if (sensors.depth && !EnvironmentDepthManager.IsSupported)
            {
                Status = "Environment Depth niedostępne.";
                return false;
            }
            return true;
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private void BeginCapture()
        {
            if (!CheckSensors(desired, false))
            {
                failedRevision = revision;
                return;
            }
            session = Guid.NewGuid().ToString("N");
            sequence = 0;
            ++generation;
            trackingEpoch = 0;
            batchPending = false;
            next = Time.realtimeSinceStartupAsDouble;
            try
            {
                using var unity = new AndroidJavaClass("com.unity3d.player.UnityPlayer");
                using var activity = unity.GetStatic<AndroidJavaObject>("currentActivity");
                transport = new AndroidJavaObject("pl.venom.xr.scan.EnvironmentTransport", activity, session,
                    desired.rgb, desired.depth, grant, revision);
                capturing = desired;
                Active = true;
                DepthAccess.OnDepthTextureUpdateCPU = ReceiveDepth;
                DepthObject.SetActive(capturing.depth);
                Status = "Uruchamianie pomiarów.";
            }
            catch (Exception ex)
            {
                EndSession(false);
                failedRevision = revision;
                Status = "Błąd pomiarów: " + ex.GetType().Name;
            }
        }

        private bool Releasing => closingTransport != null || (!Active && (depthPending || resettingDepth));

        private Sensors ActualSensors()
        {
            if (Active)
                return new Sensors {
                    rgb = capturing.rgb && transport.Call<bool>("isRgbRunning"),
                    depth = capturing.depth && DepthObject.activeSelf &&
                        DepthObject.GetComponent<EnvironmentDepthManager>().IsDepthAvailable,
                    pose = capturing.pose
                };
            // During asynchronous Camera2/GPU teardown, report a held sensor
            // until the device confirms release. An idle ACK must be truthful.
            return new Sensors {
                rgb = closingTransport != null && closingTransport.Call<bool>("isRgbHeld"),
                depth = closingDepth && (depthPending || resettingDepth),
                pose = false
            };
        }

        private string ControlState(Sensors actual)
        {
            if (Releasing) return "stopping";
            if (revision > 0 && failedRevision == revision) return "error";
            if (Active)
                return (actual.rgb == capturing.rgb && actual.depth == capturing.depth &&
                    actual.pose == capturing.pose) ? "active" : "starting";
            if (desired != null && desired.Any) return "starting";
            return "idle";
        }

        private void UpdateControl(double now)
        {
            if (closingTransport != null && closingTransport.Call<bool>("isReleased"))
            {
                closingTransport.Dispose();
                closingTransport = null;
                session = null;
            }
            if (!Releasing)
            {
                closingDepth = false;
                if (retiringControl != null)
                {
                    try { retiringControl.Call("confirmRelease", retiredSession ?? "", retiredRevision); }
                    catch (Exception ex) { Debug.LogWarning("VENOM_ENV: release ack " + ex.GetType().Name); }
                    finally
                    {
                        retiringControl.Dispose();
                        retiringControl = null;
                    }
                }
            }
            if (!Armed) return;
            if (now >= leaseUntil)
            {
                StopSession();
                Status = "Wygasła zgoda Venoma. Potwierdź ponownie na goglach.";
                return;
            }
            string response = control.Call<string>("takeResponse");
            if (!string.IsNullOrEmpty(response) && !response.StartsWith("!", StringComparison.Ordinal))
            {
                var command = JsonUtility.FromJson<Command>(response);
                if (command == null || !command.can_control || command.revision < 1 ||
                    command.revision < revision || command.desired == null || !allowed.Allows(command.desired) ||
                    command.lease_seconds <= 0 || command.lease_seconds > 10)
                {
                    StopSession();
                    Status = "Nieprawidłowa lub cofnięta zgoda Venoma.";
                    return;
                }
                // Count the lease from request dispatch, rather than accepting a late response as fresh.
                leaseUntil = pollSentAt + command.lease_seconds;
                if (now >= leaseUntil)
                {
                    StopSession();
                    Status = "Wygasła zgoda Venoma.";
                    return;
                }
                if (command.revision != revision)
                {
                    if (Active) EndSession(false);
                    revision = command.revision;
                    desired = command.desired;
                    Status = desired.Any ? "Zmiana konfiguracji pomiarów." : "Pomiary wyłączone przez Venom.";
                    failedRevision = 0;
                }
            }
            else if (response == "!403" || response == "!404" || response == "!409" ||
                response == "!410" || response == "!protocol")
            {
                StopSession();
                Status = "Zgoda lokalnego Venoma została zakończona.";
                return;
            }

            if (Active && capturing.rgb && transport.Call<bool>("isRgbFailed"))
            {
                EndSession(false);
                failedRevision = revision;
                Status = "Kamera RGB niedostępna.";
            }
            if (revision > 0 && desired != null && desired.Any && !Active &&
                !Releasing && failedRevision != revision)
                BeginCapture();

            if (now >= nextPoll)
            {
                nextPoll = now + 2.0;
                var actual = ActualSensors();
                if (control.Call<bool>("poll", session ?? "", actual.rgb, actual.depth, actual.pose,
                        ControlState(actual), revision))
                    pollSentAt = now;
            }
        }
#endif

        public void InvalidateTracking()
        {
            ++trackingEpoch;
            depthJson = null;
#if UNITY_ANDROID && !UNITY_EDITOR
            if (Active && transport != null)
            {
                try { transport.Call("invalidateTracking"); }
                catch (Exception) { StopSession(); }
            }
#endif
        }

        private void Update()
        {
            double now = Time.realtimeSinceStartupAsDouble;
            try
            {
#if UNITY_ANDROID && !UNITY_EDITOR
                UpdateControl(now);
#endif
                if (!Active) return;
                if (now >= next && !batchPending)
                {
                    next = now + 1.0; // At most one observation and one GPU request per second.
                    batchPending = true;
                    batchDeadline = now + 0.4;
                    if (depthPending && now - depthRequestedAt > 6.0)
                    {
                        StopSession();
                        Status = "Przekroczono czas odczytu GPU; sesja zatrzymana.";
                        return;
                    }
                    var depthTexture = Shader.GetGlobalTexture("_EnvironmentDepthTexture") as RenderTexture;
                    var depthManager = DepthObject.GetComponent<EnvironmentDepthManager>();
                    if (DepthObject.activeSelf && depthManager.IsDepthAvailable &&
                        depthTexture != null && depthTexture.IsCreated() && !depthPending && depthJson == null)
                    {
                        depthPending = true;
                        depthGeneration = generation;
                        depthEpoch = trackingEpoch;
                        depthRequestedAt = now;
                        // SDK does not expose a sensor capture timestamp here.
                        depthStamp = new Stamp { clock_domain = "quest_environment_depth", kind = "unknown" };
                        depthSampleStamp = Now("sample");
                        depthSourceSize = depthTexture.width;
                        depthTrackingLocalToWorld = depthManager.CustomTrackingSpace != null
                            ? depthManager.CustomTrackingSpace.localToWorldMatrix : Matrix4x4.identity;
                        depthTrackingValid = IsHeadTracked();
                        DepthAccess.RequestDepthSample();
                    }
                }
                if (!batchPending) return;
#if UNITY_ANDROID && !UNITY_EDITOR
                bool ready = (!capturing.depth || depthJson != null) &&
                    (!capturing.rgb || transport.Call<bool>("hasFreshRgb"));
                // In Both mode allow a short collection window without claiming aligned captures.
                if (!ready && now < batchDeadline) return;
                string result = transport.Call<string>("publish", ++sequence, trackingEpoch, depthJson ?? "",
                    capturing.pose ? Pose() : "");
                Status = result;
                Debug.Log("VENOM_ENV: " + Status);
#endif
                batchPending = false;
                depthJson = null;
            }
            catch (Exception ex)
            {
                StopSession();
                Status = "Sesja zakończona: " + ex.GetType().Name;
            }
        }

        private void ReceiveDepth(DepthTextureAccess.DepthFrameData frame)
        {
            depthPending = false;
            if (!Active || depthGeneration != generation || depthEpoch != trackingEpoch) return;
            int size = DepthAccess.TextureSize;
            if (frame.DepthTexturePixels.Length < size * size) return;
            // SDK linearizes native texture to axial Z. Its row zero is the bottom of the view;
            // publish top-first rows to match the optical coordinates x-right/y-down/z-forward.
            var floats = new float[size * size];
            int validCount = 0;
            for (int y = 0; y < size; ++y)
            for (int x = 0; x < size; ++x)
            {
                int i = y * size + x;
                float d = frame.DepthTexturePixels[(size - 1 - y) * size + x];
                floats[i] = d > 0 && !float.IsInfinity(d) && !float.IsNaN(d) ? d : 0f;
                if (floats[i] > 0) ++validCount;
            }
            var bytes = new byte[floats.Length * sizeof(float)];
            Buffer.BlockCopy(floats, 0, bytes, 0, bytes.Length);
            Calibration calibration = null;
            DepthGeometry geometry = null;
            if (validCount > 0 && depthTrackingValid && IsHeadTracked() && frame.ViewProjectionMatrix?.Length > 0)
                DescribeDepth(frame.ViewProjectionMatrix[0], size, out calibration, out geometry);
            depthJson = JsonUtility.ToJson(new DepthRecord {
                timestamp = depthStamp, valid = validCount > 0, width = size, height = size,
                encoding = "float32-le-meters", data_base64 = validCount > 0 ? Convert.ToBase64String(bytes) : null,
                frame_id = "quest_environment_depth_left", calibration = calibration, geometry = geometry
            });
        }

        private void DescribeDepth(Matrix4x4 sdkViewProjection, int size,
            out Calibration calibration, out DepthGeometry geometry)
        {
            calibration = null;
            geometry = null;
            // The SDK matrix maps Unity world points to the depth camera. Remove the
            // world transform and reflect Unity's tracking-space Z before decomposing it.
            Matrix4x4 vp = sdkViewProjection * depthTrackingLocalToWorld * Matrix4x4.Scale(new Vector3(1, 1, -1));
            var packedMatrix = new float[16];
            for (int row = 0; row < 4; ++row)
            for (int col = 0; col < 4; ++col)
            {
                float value = vp[row, col];
                if (!Finite(value)) return;
                packedMatrix[row * 4 + col] = value;
            }
            var forward = new Vector3(vp.m30, vp.m31, vp.m32);
            if (Mathf.Abs(forward.magnitude - 1f) > 0.001f) return;
            var rowX = new Vector3(vp.m00, vp.m01, vp.m02);
            var rowY = new Vector3(vp.m10, vp.m11, vp.m12);
            float cX = Vector3.Dot(rowX, forward), cY = Vector3.Dot(rowY, forward);
            var rightScaled = rowX - cX * forward;
            var upScaled = rowY - cY * forward;
            float fxN = rightScaled.magnitude, fyN = upScaled.magnitude;
            if (fxN <= 0.001f || fyN <= 0.001f) return;
            Vector3 right = rightScaled / fxN, up = upScaled / fyN;
            if (Mathf.Abs(Vector3.Dot(right, up)) > 0.001f ||
                Vector3.Dot(Vector3.Cross(right, -up), forward) < 0.999f) return;
            Vector3 position = -vp.m33 * forward - ((vp.m03 - cX * vp.m33) / fxN) * right
                - ((vp.m13 - cY * vp.m33) / fyN) * up;
            Quaternion orientation = Quaternion.LookRotation(forward, -up);
            geometry = new DepthGeometry {
                depth_kind = "axial_z_m", projection_source = "meta_depth_view_projection",
                tracking_frame_id = "quest_tracking", position_m = new[] { position.x, position.y, position.z },
                orientation_xyzw = new[] { orientation.x, orientation.y, orientation.z, orientation.w },
                view_projection_row_major = packedMatrix, sample_timestamp = depthSampleStamp
            };

            // SDK compute shader samples integer source texels, not interpolated pixels.
            // An uneven resampling grid does not have an exact pinhole calibration.
            if (depthSourceSize < size || depthSourceSize % size != 0) return;
            float scale = (float)depthSourceSize / size;
            float cx = ((1f + cX) * depthSourceSize / 2f - .5f) / scale;
            float cy = size - 1 - ((1f + cY) * depthSourceSize / 2f - .5f) / scale;
            if (cx < 0 || cx >= size || cy < 0 || cy >= size) return;
            calibration = new Calibration {
                fx = fxN * size / 2f, fy = fyN * size / 2f, cx = cx, cy = cy,
                frame_id = "quest_environment_depth_left"
            };
        }

        private static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);

        private static bool IsHeadTracked()
        {
            // Depth projection uses Meta's tracking space, so retain its native tracking gate.
            return ScannerTracking.NativeTracked();
        }

        private string lastTrackingReport;

        private void ReportTracking(string provider)
        {
            var head = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            head.TryGetFeatureValue(CommonUsages.isTracked, out bool tracked);
            head.TryGetFeatureValue(CommonUsages.trackingState, out InputTrackingState state);
            string report = $"native_position={OVRPlugin.GetNodePositionTracked(OVRPlugin.Node.EyeCenter)}; native_rotation={OVRPlugin.GetNodeOrientationTracked(OVRPlugin.Node.EyeCenter)}; unity_valid={head.isValid}; unity_tracked={tracked}; unity_state={state}; provider={provider}";
            if (report == lastTrackingReport) return;
            lastTrackingReport = report;
            Debug.Log("VENOM_ENV: tracking " + report);
        }

        private string Pose()
        {
            if (ScannerTracking.NativeTracked())
            {
                var native = OVRPlugin.GetNodePoseStateRaw(OVRPlugin.Node.EyeCenter, OVRPlugin.Step.Render);
                var position = native.Pose.Position;
                var orientation = native.Pose.Orientation;
                float norm = orientation.x * orientation.x + orientation.y * orientation.y +
                    orientation.z * orientation.z + orientation.w * orientation.w;
                if (native.Time > 0 && native.Time < long.MaxValue / 1e9 && Mathf.Abs(norm - 1f) < 0.001f &&
                    Finite(position.x) && Finite(position.y) && Finite(position.z))
                {
                    ReportTracking("native");
                    return JsonUtility.ToJson(new PoseRecord {
                        timestamp = new Stamp { ns = ((long)(native.Time * 1e9)).ToString(),
                            clock_domain = "ovr_runtime", kind = "predicted" }, valid = true,
                        frame_id = "quest_tracking_eye_center",
                        position_m = new[] { position.x, position.y, position.z },
                        orientation_xyzw = new[] { orientation.x, orientation.y, orientation.z, orientation.w }
                    });
                }
            }
            bool valid = ScannerTracking.TryUnityPose(out Vector3 p, out Quaternion q);
            ReportTracking(valid ? "unity" : "none");
            if (!valid) { p = default; q = Quaternion.identity; }
            // Reflect the Unity left-handed coordinates into right-handed x-right/y-up/z-back.
            return JsonUtility.ToJson(new PoseRecord {
                timestamp = Now("sample"), valid = valid, frame_id = "quest_tracking_head",
                position_m = new[] { p.x, p.y, -p.z }, orientation_xyzw = new[] { -q.x, -q.y, q.z, q.w }
            });
        }

        public void StopSession()
        {
            Armed = false;
            EndSession(false);
#if UNITY_ANDROID && !UNITY_EDITOR
            RevokeControl();
#endif
            Status = "Zatrzymano · STOP";
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private void RevokeControl()
        {
            if (control == null) return;
            try
            {
                var actual = ActualSensors();
                bool released = !Releasing;
                control.Call("revoke", session ?? "", actual.rgb, actual.depth, actual.pose, revision, released);
                if (!released)
                {
                    retiringControl?.Dispose();
                    retiringControl = control;
                    retiredSession = session;
                    retiredRevision = revision;
                    control = null;
                }
            }
            catch (Exception ex) { Debug.LogWarning("VENOM_ENV: revoke " + ex.GetType().Name); }
            finally
            {
                control?.Dispose();
                control = null;
            }
        }
#endif

        private void EndSession(bool destroying)
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            if (Active && capturing != null) closingDepth = capturing.depth;
#endif
            Active = false;
            batchPending = false;
            ++generation;
            depthJson = null;
            if (DepthObject != null) DepthObject.SetActive(false);
            if (depthPending && !destroying && DepthAccess != null && !resettingDepth)
            {
                resettingDepth = true;
                // A failed SDK GPU request does not emit its consumer callback.
                // Destroy that sampler (the SDK drains its own readback) before reusing a session.
                DepthAccess.OnDepthTextureUpdateCPU = null;
                Destroy(DepthAccess);
                StartCoroutine(ResetDepthAccess());
            }
#if UNITY_ANDROID && !UNITY_EDITOR
            if (transport != null)
            {
                try { transport.Call("stop"); }
                catch (Exception ex) { Debug.LogWarning("VENOM_ENV: STOP transport " + ex.GetType().Name); }
                finally
                {
                    closingTransport = transport;
                    transport = null;
                }
            }
#endif
            Debug.Log("VENOM_ENV: STOP");
        }

        private IEnumerator ResetDepthAccess()
        {
            yield return null;
            DepthAccess = DepthObject.AddComponent<DepthTextureAccess>();
            depthPending = false;
            resettingDepth = false;
        }

        private void OnApplicationPause(bool paused) { if (paused && (Armed || Active)) StopSession(); }

        private void OnDestroy()
        {
            Armed = false;
            EndSession(true);
#if UNITY_ANDROID && !UNITY_EDITOR
            RevokeControl();
            closingTransport?.Dispose();
            closingTransport = null;
            retiringControl?.Dispose();
            retiringControl = null;
#endif
        }
    }
}
