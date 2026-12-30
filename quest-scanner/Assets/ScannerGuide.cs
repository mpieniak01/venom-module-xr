using System.Collections.Generic;
using UnityEngine;

namespace Venom.QuestScanner
{
    // Head-locked controller diagrams, matching the button placement on Quest Touch.
    public sealed class ScannerGuide
    {
        private readonly Sprite disc;
        private readonly Texture2D texture;
        private readonly GameObject root;
        private readonly Dictionary<string, SpriteRenderer> buttons = new();
        private readonly Dictionary<string, TextMesh> letters = new();
        private static readonly Color Accent = new Color(0.38f, 0.95f, 0.81f);
        private static readonly Color Dark = new Color(0.08f, 0.13f, 0.18f);

        public ScannerGuide(Transform parent)
        {
            texture = new Texture2D(64, 64, TextureFormat.RGBA32, false);
            for (int y = 0; y < 64; y++)
                for (int x = 0; x < 64; x++)
                    texture.SetPixel(x, y, (new Vector2(x, y) - new Vector2(31.5f, 31.5f)).sqrMagnitude <= 31f * 31f
                        ? Color.white : Color.clear);
            texture.Apply();
            disc = Sprite.Create(texture, new Rect(0, 0, 64, 64), new Vector2(.5f, .5f), 64);
            root = new GameObject("Touch controller guide");
            root.transform.SetParent(parent, false);
            DrawPad(true, -.31f);
            DrawPad(false, .31f);
        }

        private SpriteRenderer Shape(Transform parent, string name, float x, float y, float width, float height, Color color, int order)
        {
            var item = new GameObject(name);
            item.transform.SetParent(parent, false);
            item.transform.localPosition = new Vector3(x, y, -.001f * order);
            item.transform.localScale = new Vector3(width, height, 1);
            var renderer = item.AddComponent<SpriteRenderer>();
            renderer.sprite = disc;
            renderer.color = color;
            renderer.sortingOrder = order;
            return renderer;
        }

        private TextMesh Label(Transform parent, string value, float x, float y, float size)
        {
            var item = new GameObject(value);
            item.transform.SetParent(parent, false);
            item.transform.localPosition = new Vector3(x, y, -.006f);
            var text = item.AddComponent<TextMesh>();
            text.GetComponent<MeshRenderer>().sortingOrder = 6;
            text.text = value;
            text.anchor = TextAnchor.MiddleCenter;
            text.alignment = TextAlignment.Center;
            text.fontSize = 48;
            text.characterSize = size;
            text.color = Color.white;
            return text;
        }

        private void DrawPad(bool left, float x)
        {
            var pad = new GameObject(left ? "Left Touch" : "Right Touch").transform;
            pad.SetParent(root.transform, false);
            pad.localPosition = new Vector3(x, -.19f, 0);
            var shell = new Color(.78f, .84f, .89f);
            var handle = Shape(pad, "Handle", left ? -.025f : .025f, -.041f, .076f, .15f, shell, 1);
            handle.transform.localRotation = Quaternion.Euler(0, 0, left ? -24f : 24f);
            Shape(pad, "Body", 0, .027f, .15f, .124f, shell, 2);
            Shape(pad, "Face", 0, .03f, .129f, .091f, Dark, 3);
            Shape(pad, "Joystick", left ? -.031f : .031f, .035f, .045f, .045f, Color.gray, 4);
            Shape(pad, "Stick", left ? -.031f : .031f, .035f, .025f, .025f, Dark, 5);
            AddButton(pad, left ? "X" : "A", left ? .022f : -.022f, .016f);
            AddButton(pad, left ? "Y" : "B", left ? .034f : -.034f, .05f);
            Label(pad, left ? "L" : "R", left ? -.03f : .03f, -.078f, .0028f).color = Dark;
        }

        private void AddButton(Transform pad, string key, float x, float y)
        {
            buttons[key] = Shape(pad, key, x, y, .028f, .028f, Dark, 4);
            letters[key] = Label(pad, key, x, y, .0027f);
        }

        public void Highlight(params string[] active)
        {
            foreach (var button in buttons)
            {
                bool selected = System.Array.IndexOf(active, button.Key) >= 0;
                button.Value.color = selected ? Accent : new Color(.22f, .3f, .37f);
                letters[button.Key].color = selected ? Dark : Color.white;
            }
        }

        public void Dispose()
        {
            Object.Destroy(root);
            Object.Destroy(disc);
            Object.Destroy(texture);
        }
    }
}
