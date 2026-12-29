using UnityEngine.XR.OpenXR.Features;
#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.XR.OpenXR.Features;
#endif

namespace Venom.QuestScanner
{
#if UNITY_EDITOR
    [OpenXRFeature(UiName = "Venom depth extension probe",
        BuildTargetGroups = new[] { BuildTargetGroup.Android },
        OpenxrExtensionStrings = "XR_META_environment_depth",
        FeatureId = "pl.venom.xr.scan.depth-probe", Version = "0.1.0")]
#endif
    // Optional negotiation only; no depth frame acquisition or measurement.
    public sealed class DepthExtensionProbe : OpenXRFeature { }
}
