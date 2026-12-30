using System;
using System.IO;
using System.Xml;
using UnityEditor.Android;
using UnityEngine;

// Add a private content provider to the generated Unity Android library. The
// runtime passes just a granted URI to the separately signed Venom launcher.
public sealed class ScannerAndroidBridge : IPostGenerateGradleAndroidProject
{
    private const string Android = "http://schemas.android.com/apk/res/android";
    private const string Provider = "pl.venom.xr.scan.ScanMapProvider";
    public int callbackOrder => 100;

    public void OnPostGenerateGradleAndroidProject(string path)
    {
        string main = Path.Combine(path, "src", "main");
        string java = Path.Combine(main, "java", "pl", "venom", "xr", "scan");
        Directory.CreateDirectory(java);
        File.Copy(Path.Combine(Application.dataPath, "AndroidBridge", "ScanMapProvider.java.txt"),
            Path.Combine(java, "ScanMapProvider.java"), true);
        string manifest = Path.Combine(main, "AndroidManifest.xml");
        var xml = new XmlDocument();
        xml.Load(manifest);
        var app = xml.SelectSingleNode("/manifest/application");
        if (app == null) throw new InvalidOperationException("Unity Android application manifest unavailable");
        var element = xml.CreateElement("provider");
        element.SetAttribute("name", Android, Provider);
        element.SetAttribute("authorities", Android, "pl.venom.xr.scan.maps");
        element.SetAttribute("exported", Android, "false");
        element.SetAttribute("grantUriPermissions", Android, "true");
        foreach (XmlElement existing in app.SelectNodes("provider"))
            if (existing.GetAttribute("name", Android) == Provider)
            {
                app.RemoveChild(existing);
                break;
            }
        app.AppendChild(element);
        xml.Save(manifest);
    }
}
