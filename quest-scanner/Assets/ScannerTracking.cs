using UnityEngine;
using UnityEngine.XR;

namespace Venom.QuestScanner
{
    // Measure continuity of tracking, not stillness of the user's head.
    public sealed class TrackingWindow
    {
        private int epoch;
        private float start;
        private float last;
        private bool continuous;

        public bool Observe(float now, int currentEpoch, bool valid)
        {
            if (!continuous || currentEpoch != epoch || now - last > 0.75f || now < last)
                start = now;
            continuous = valid;
            last = now;
            epoch = currentEpoch;
            return valid && now - start >= 2f;
        }
    }

    public static class ScannerTracking
    {
        private const InputTrackingState FullTracking = InputTrackingState.Position | InputTrackingState.Rotation;

        public static bool HasFullTracking(InputTrackingState state) => (state & FullTracking) == FullTracking;

        private static bool Finite(float value) => !float.IsNaN(value) && !float.IsInfinity(value);

        public static bool ValuesValid(Vector3 p, Quaternion q)
        {
            float norm = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
            return Finite(p.x) && Finite(p.y) && Finite(p.z) && Mathf.Abs(norm - 1f) < 0.001f;
        }

        public static bool TryUnityPose(out Vector3 p, out Quaternion q)
        {
            p = default;
            q = Quaternion.identity;
            var head = InputDevices.GetDeviceAtXRNode(XRNode.Head);
            return head.isValid && head.TryGetFeatureValue(CommonUsages.isTracked, out bool tracked) && tracked &&
                head.TryGetFeatureValue(CommonUsages.trackingState, out InputTrackingState state) && HasFullTracking(state) &&
                head.TryGetFeatureValue(CommonUsages.devicePosition, out p) &&
                head.TryGetFeatureValue(CommonUsages.deviceRotation, out q) && ValuesValid(p, q);
        }

        public static bool NativeTracked() => OVRPlugin.GetNodePositionTracked(OVRPlugin.Node.EyeCenter) &&
            OVRPlugin.GetNodeOrientationTracked(OVRPlugin.Node.EyeCenter);
    }
}
