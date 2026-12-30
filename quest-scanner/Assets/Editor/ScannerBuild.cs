using System;
using System.Collections.Generic;
using System.IO;
using Meta.XR;
using Meta.XR.EnvironmentDepth;
using Meta.XR.BuildingBlocks.AIBlocks;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEditor.XR.Management;
using UnityEditor.XR.Management.Metadata;
using UnityEditor.XR.OpenXR.Features;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.XR.Management;
using UnityEngine.XR.OpenXR;
using UnityEngine.XR.OpenXR.Features;
using UnityEngine.XR.OpenXR.Features.Interactions;
using UnityEngine.XR.OpenXR.Features.MetaQuestSupport;
using UnityEngine.XR.OpenXR.Features.Meta;
using Venom.QuestScanner;

public static class ScannerBuild
{
    private const string Generated = "Assets/Generated";
    private const string ScenePath = Generated + "/Scanner.unity";

    private static void Enable<T>(OpenXRSettings settings) where T : OpenXRFeature
    {
        var feature = settings.GetFeature<T>();
        if (feature == null) throw new InvalidOperationException("Missing OpenXR feature: " + typeof(T));
        feature.enabled = true;
        EditorUtility.SetDirty(feature);
    }

    private static void Configure()
    {
        Directory.CreateDirectory(Generated);
        var target = BuildTargetGroup.Android;
        PlayerSettings.companyName = "Venom";
        PlayerSettings.productName = "Venom Quest Scan PoC";
        PlayerSettings.bundleVersion = "0.1.0";
        PlayerSettings.Android.bundleVersionCode = 1;
        PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, "pl.venom.xr.scan");
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
        PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel32;
        PlayerSettings.Android.targetSdkVersion = AndroidSdkVersions.AndroidApiLevel34;
        PlayerSettings.Android.useCustomKeystore = false;
        PlayerSettings.Android.forceInternetPermission = true;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.Vulkan });
        PlayerSettings.colorSpace = ColorSpace.Linear;
        EditorUserBuildSettings.buildAppBundle = false;

        if (!EditorBuildSettings.TryGetConfigObject(XRGeneralSettings.k_SettingsKey,
                out XRGeneralSettingsPerBuildTarget general))
        {
            general = ScriptableObject.CreateInstance<XRGeneralSettingsPerBuildTarget>();
            AssetDatabase.CreateAsset(general, Generated + "/XRGeneralSettings.asset");
            EditorBuildSettings.AddConfigObject(XRGeneralSettings.k_SettingsKey, general, true);
        }
        if (!general.HasSettingsForBuildTarget(target)) general.CreateDefaultSettingsForBuildTarget(target);
        if (!general.HasManagerSettingsForBuildTarget(target)) general.CreateDefaultManagerSettingsForBuildTarget(target);
        var manager = general.ManagerSettingsForBuildTarget(target);
        if (!XRPackageMetadataStore.AssignLoader(manager, "UnityEngine.XR.OpenXR.OpenXRLoader", target)
            && manager.activeLoaders.Count == 0)
            throw new InvalidOperationException("OpenXR loader unavailable.");

        FeatureHelpers.RefreshFeatures(target);
        var settings = OpenXRSettings.GetSettingsForBuildTargetGroup(target);
        Enable<MetaQuestFeature>(settings);
        Enable<MetaXRFeature>(settings);
        Enable<OculusTouchControllerProfile>(settings);
        Enable<ARSessionFeature>(settings);
        Enable<AROcclusionFeature>(settings);
        settings.renderMode = OpenXRSettings.RenderMode.SinglePassInstanced;
        EditorUtility.SetDirty(settings);

        var config = OVRProjectConfig.CachedProjectConfig;
        config.targetDeviceTypes = new List<OVRProjectConfig.DeviceType> { OVRProjectConfig.DeviceType.Quest3 };
        config.sceneSupport = OVRProjectConfig.FeatureSupport.Supported;
        config.handTrackingSupport = OVRProjectConfig.HandTrackingSupport.ControllersAndHands;
        config.insightPassthroughSupport = OVRProjectConfig.FeatureSupport.Supported;
        config.isPassthroughCameraAccessEnabled = true;
        OVRProjectConfig.CommitProjectConfig(config);
        AssetDatabase.SaveAssets();
    }

    private static void GenerateScene()
    {
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(
            "Packages/com.meta.xr.sdk.core/Prefabs/OVRCameraRig.prefab");
        if (prefab == null) throw new InvalidOperationException("Meta camera rig prefab unavailable.");
        var gameObject = (GameObject)PrefabUtility.InstantiatePrefab(prefab);
        var rig = gameObject.GetComponent<OVRCameraRig>();
        var manager = gameObject.GetComponent<OVRManager>();
        if (manager == null) manager = gameObject.AddComponent<OVRManager>();
        manager.trackingOriginType = OVRManager.TrackingOrigin.EyeLevel;
        manager.isInsightPassthroughEnabled = true;
        foreach (var camera in gameObject.GetComponentsInChildren<Camera>(true))
        {
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Color.clear;
        }
        var scanner = new GameObject("Quest Scanner");
        scanner.AddComponent<OVRPassthroughLayer>(); // SDK default: background underlay
        var logic = scanner.AddComponent<ScannerScene>();
        logic.Rig = rig;

        var hudObject = new GameObject("Operator HUD");
        var eye = gameObject.transform.Find("TrackingSpace/CenterEyeAnchor");
        if (eye == null) throw new InvalidOperationException("Center eye anchor unavailable.");
        hudObject.transform.SetParent(eye, false);
        hudObject.transform.localPosition = new Vector3(0, 0.36f, 1.6f);
        var hud = hudObject.AddComponent<TextMesh>();
        hud.anchor = TextAnchor.MiddleCenter;
        hud.alignment = TextAlignment.Center;
        hud.fontSize = 48;
        hud.characterSize = 0.010f;
        hud.color = Color.white;
        logic.Hud = hud;
        var sensors = new GameObject("Environment sensors");
        sensors.SetActive(false);
        var depth = sensors.AddComponent<EnvironmentDepthManager>();
        depth.CustomTrackingSpace = rig.trackingSpace;
        depth.OcclusionShadersMode = OcclusionShadersMode.None;
        var depthAccess = sensors.AddComponent<DepthTextureAccess>();
        var observation = scanner.AddComponent<EnvironmentObservation>();
        observation.DepthObject = sensors;
        observation.DepthAccess = depthAccess;
        logic.Observation = observation;
        var material = new Material(Shader.Find("Sprites/Default")) { color = Color.cyan };
        var materialPath = Generated + "/Overlay.mat";
        if (AssetDatabase.LoadAssetAtPath<Material>(materialPath) != null)
            AssetDatabase.DeleteAsset(materialPath);
        AssetDatabase.CreateAsset(material, materialPath);
        logic.OverlayMaterial = material;
        EditorSceneManager.SaveScene(scene, ScenePath);
        AssetDatabase.SaveAssets();
    }

    public static void VerifyFixture()
    {
        ScannerFixture.Write("build/fixture.json");
        Debug.Log("VENOM_FIXTURE_PASS");
    }

    public static void Build()
    {
        VerifyFixture();
        Configure();
        GenerateScene();
        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = new[] { ScenePath },
            target = BuildTarget.Android,
            locationPathName = "build/VenomQuestScan.apk",
            options = BuildOptions.Development,
        });
        if (report.summary.result != BuildResult.Succeeded)
            throw new InvalidOperationException("Android build failed: " + report.summary.result);
        Debug.Log("VENOM_APK_PASS bytes=" + report.summary.totalSize);
    }
}
