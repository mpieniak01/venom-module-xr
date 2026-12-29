using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using UnityEngine;

namespace Venom.QuestScanner
{
    // Geometry is retained in Unity tracking-space coordinates. Export reflects Z
    // and reverses the winding, yielding a right-handed local frame (right, up, back).
    public sealed class ScannerGeometry
    {
        public const int MaxLayers = 128;
        public const int MaxVertices = 100000;
        public const int MaxFaces = 100000;
        public readonly List<Layer> Layers = new();
        public int VertexCount { get; private set; }
        public int FaceCount { get; private set; }

        public sealed class Layer
        {
            public Vector3[] Vertices;
            public int[] Indices;
            public string Semantic;
        }

        public bool TryAdd(Vector3[] vertices, int[] indices = null, string semantic = null)
        {
            if (vertices == null || vertices.Length < 3 || Layers.Count >= MaxLayers ||
                vertices.Length > MaxVertices - VertexCount)
                return false;
            foreach (var vertex in vertices)
                if (!Finite(vertex.x) || !Finite(vertex.y) || !Finite(vertex.z))
                    return false;
            int distinct = new HashSet<Vector3>(vertices).Count;
            if (distinct < 3 || (indices == null && (distinct != vertices.Length || !HasArea(vertices))))
                return false;
            if (indices != null)
            {
                if (indices.Length == 0 || indices.Length % 3 != 0 ||
                    indices.Length / 3 > MaxFaces - FaceCount)
                    return false;
                for (int i = 0; i < indices.Length; i += 3)
                {
                    int a = indices[i], b = indices[i + 1], c = indices[i + 2];
                    if (a < 0 || b < 0 || c < 0 || a >= vertices.Length ||
                        b >= vertices.Length || c >= vertices.Length || a == b || a == c || b == c)
                        return false;
                }
            }
            if (semantic != null && (semantic.Length == 0 || semantic.Length > 64)) return false;
            if (semantic != null)
                foreach (char c in semantic)
                    if ((c < 'a' || c > 'z') && c != '_') return false;
            Layers.Add(new Layer { Vertices = vertices, Indices = indices, Semantic = semantic });
            VertexCount += vertices.Length;
            FaceCount += (indices?.Length ?? 0) / 3;
            return true;
        }

        private static bool HasArea(Vector3[] vertices)
        {
            // Use relative double-precision coordinates to avoid cancellation
            // from a translated tracking-space origin.
            Vector3 origin = vertices[0];
            double areaX = 0, areaY = 0, areaZ = 0, extentSquared = 0;
            for (int i = 0; i < vertices.Length; i++)
            {
                Vector3 a = vertices[i];
                Vector3 b = vertices[(i + 1) % vertices.Length];
                double ax = (double)a.x - origin.x, ay = (double)a.y - origin.y, az = (double)a.z - origin.z;
                double bx = (double)b.x - origin.x, by = (double)b.y - origin.y, bz = (double)b.z - origin.z;
                areaX += ay * bz - az * by;
                areaY += az * bx - ax * bz;
                areaZ += ax * by - ay * bx;
                extentSquared = Math.Max(extentSquared, ax * ax + ay * ay + az * az);
            }
            return Math.Sqrt(areaX * areaX + areaY * areaY + areaZ * areaZ) > extentSquared * 1e-10;
        }

        private static bool Finite(float value) =>
            !float.IsNaN(value) && !float.IsInfinity(value) && Math.Abs(value) <= 10000;

        private static void Number(StringBuilder json, float value) =>
            json.Append(value.ToString("R", CultureInfo.InvariantCulture));

        public string Export(Guid snapshotId, long observedMs)
        {
            if (Layers.Count == 0 || observedMs < 0)
                throw new InvalidOperationException("Nothing captured.");
            string suffix = snapshotId.ToString("N");
            string id = "quest-native-" + suffix;
            string frame = "local-" + suffix;
            var json = new StringBuilder();
            json.Append("{\"schema_version\":1,\"map_id\":\"").Append(id)
                .Append("\",\"revision\":\"r1\",\"created_ms\":").Append(observedMs)
                .Append(",\"status\":\"pending\",\"frame\":{\"id\":\"").Append(frame)
                .Append("\",\"unit\":\"m\",\"handedness\":\"right\",\"axes\":[\"right\",\"up\",\"back\"]},")
                .Append("\"sources\":[{\"source_id\":\"quest\",\"revision\":\"r1\",\"captured_ms\":null,")
                .Append("\"metadata\":{\"producer\":\"native-scene-poc\",\"observation_ms\":").Append(observedMs)
                .Append("}}],\"layers\":[");
            for (int l = 0; l < Layers.Count; l++)
            {
                if (l > 0) json.Append(',');
                var layer = Layers[l];
                json.Append("{\"layer_id\":\"geometry-").Append(l)
                    .Append("\",\"source_id\":\"quest\",\"source_revision\":\"r1\",\"frame_id\":\"")
                    .Append(frame).Append("\",\"status\":\"pending\",\"kind\":\"")
                    .Append(layer.Indices == null ? "polygon" : "mesh").Append('"');
                if (layer.Semantic != null)
                    json.Append(",\"semantic\":\"").Append(layer.Semantic).Append('"');
                json.Append(",\"vertices\":[");
                for (int i = 0; i < layer.Vertices.Length; i++)
                {
                    if (i > 0) json.Append(',');
                    var vertex = layer.Vertices[i];
                    json.Append('['); Number(json, vertex.x); json.Append(',');
                    Number(json, vertex.y); json.Append(',');
                    Number(json, -vertex.z); json.Append(']');
                }
                json.Append(']');
                if (layer.Indices != null)
                {
                    json.Append(",\"triangles\":[");
                    for (int i = 0; i < layer.Indices.Length; i += 3)
                    {
                        if (i > 0) json.Append(',');
                        json.Append('[').Append(layer.Indices[i]).Append(',')
                            .Append(layer.Indices[i + 2]).Append(',').Append(layer.Indices[i + 1]).Append(']');
                    }
                    json.Append(']');
                }
                json.Append('}');
            }
            return json.Append("]}").ToString();
        }
    }
}
