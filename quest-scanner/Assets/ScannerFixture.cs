using System;
using System.IO;
using UnityEngine;

namespace Venom.QuestScanner
{
    // Shared by the Editor build and the independent compiler fixture.
    public static class ScannerFixture
    {
        public static void Write(string path)
        {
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
