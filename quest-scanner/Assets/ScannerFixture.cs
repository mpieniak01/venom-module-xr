using System;
using System.IO;
using UnityEngine;

namespace Venom.QuestScanner
{
    // Shared by the Editor build and the independent compiler fixture.
    public static class ScannerFixture
    {
        private static void CheckCameraInputs()
        {
            var actions = new[]
            {
                ScannerCameraInput.Resolve(false, false, false, true, false, false),
                ScannerCameraInput.Resolve(false, false, true, true, false, false),
                ScannerCameraInput.Resolve(true, false, false, true, false, false),
                ScannerCameraInput.Resolve(true, false, false, false, false, true),
                ScannerCameraInput.Resolve(true, false, true, false, false, false),
                ScannerCameraInput.Resolve(true, true, false, true, false, true),
                ScannerCameraInput.Resolve(true, true, false, true, true, false)
            };
            var expected = new[]
            {
                ScannerCameraInput.Action.Room, ScannerCameraInput.Action.Open,
                ScannerCameraInput.Action.Confirm, ScannerCameraInput.Action.Select,
                ScannerCameraInput.Action.Select, ScannerCameraInput.Action.Stay, ScannerCameraInput.Action.Stop
            };
            for (int i = 0; i < actions.Length; i++)
                if (actions[i] != expected[i])
                    throw new InvalidOperationException("Camera input fixture failed at " + i);
        }

        public static void Write(string path)
        {
            var window = new TrackingWindow();
            for (int i = 0; i <= 4; i++)
                if (window.Observe(i * 0.5f, 1, true) != (i == 4))
                    throw new InvalidOperationException("Unstable tracking accepted.");
            if (window.Observe(2.1f, 2, true) || window.Observe(3f, 2, true) ||
                window.Observe(3.5f, 2, true) || window.Observe(4f, 2, false) ||
                window.Observe(4.5f, 2, true) || window.Observe(5f, 2, true) ||
                window.Observe(7f, 2, true))
                throw new InvalidOperationException("Tracking continuity was not reset.");
            CheckCameraInputs();
            if (!ScannerTracking.HasFullTracking(UnityEngine.XR.InputTrackingState.Position | UnityEngine.XR.InputTrackingState.Rotation) ||
                ScannerTracking.HasFullTracking(UnityEngine.XR.InputTrackingState.Rotation) ||
                !ScannerTracking.ValuesValid(Vector3.zero, Quaternion.identity) ||
                ScannerTracking.ValuesValid(Vector3.zero, new Quaternion(0, 0, 0, 0)) ||
                ScannerTracking.ValuesValid(new Vector3(float.NaN, 0, 0), Quaternion.identity))
                throw new InvalidOperationException("Tracking fixture failed.");
            var geometry = new ScannerGeometry();
            var vertices = new[] { new Vector3(0, 0, 2), new Vector3(1, 0, 2), new Vector3(0, 1, 2) };
            if (!geometry.TryAdd(vertices, semantic: "floor") || !geometry.TryAdd(vertices, new[] { 0, 1, 2 }) ||
                geometry.TryAdd(vertices, new[] { 0, 1, 3 }) || geometry.TryAdd(vertices, new[] { 0, 0, 1 }) ||
                geometry.TryAdd(vertices, semantic: "bad/label") ||
                geometry.TryAdd(new[] { Vector3.zero, Vector3.zero, Vector3.zero }) ||
                geometry.TryAdd(new[] { Vector3.zero, Vector3.right, Vector3.up, Vector3.right }) ||
                geometry.TryAdd(new[] { Vector3.zero, Vector3.right, 2 * Vector3.right }) ||
                geometry.TryAdd(new[] { new Vector3(float.NaN, 0, 0), Vector3.right, Vector3.up }))
                throw new InvalidOperationException("Geometry fixture failed.");
            string json = geometry.Export(Guid.Empty, 1234);
            if (!json.Contains("[0,0,-2]") || !json.Contains("[0,2,1]") || geometry.VertexCount != 6)
                throw new InvalidOperationException("Coordinate conversion failed.");
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path)));
            File.WriteAllText(path, json);
        }
    }
}
