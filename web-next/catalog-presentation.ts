import type { VisionObject, VisionResult } from "@/lib/optional-modules/vision-stream";

// Keep the XR bundle compatible with the host version pinned by its module CI.
// A catalogue name is an optional presentation of an explicit server decision.
export function catalogObject(object: VisionObject | undefined) {
  if (!object) return null;
  const fields = object as VisionObject & {
    association_status?: unknown; catalog_object_id?: unknown;
    object_display_name?: unknown; catalog_revision?: unknown;
  };
  const {association_status, catalog_object_id:id, object_display_name:name, catalog_revision:revision} = fields;
  if (association_status !== "confirmed" || typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
      typeof name !== "string" || !name.trim() || name.length > 200 ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) return null;
  return {id, name};
}

export function shortName(name: string) {
  const letters = Array.from(name);
  return letters.length > 32 ? letters.slice(0, 31).join("") + "…" : name;
}

// Browser Raw Camera Access and unauthenticated robot previews lack the
// physical source identity required to display a confirmed association.
export function safePresentation(result: VisionResult | null, allowConfirmed: boolean): VisionResult | null {
  if (!result) return null;
  const {observation_capability, frame_ref} = result as VisionResult & {
    observation_capability?: unknown;
    frame_ref?: { source_id?: unknown; session_id?: unknown; sequence?: unknown;
      device_id?: unknown; epoch?: unknown; sha256?: unknown };
  };
  const exact = allowConfirmed && observation_capability === 1 && frame_ref &&
    frame_ref.source_id === result.source_id && frame_ref.session_id === result.session_id && frame_ref.sequence === result.sequence &&
    typeof frame_ref.device_id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(frame_ref.device_id) &&
    typeof frame_ref.epoch === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(frame_ref.epoch) &&
    typeof frame_ref.sha256 === "string" && /^[a-f0-9]{64}$/.test(frame_ref.sha256);
  return {...result, objects:result.objects.map(object => exact && catalogObject(object) ? object :
    {...object, association_status:undefined, catalog_object_id:undefined, object_display_name:undefined, catalog_revision:undefined})};
}

export function semanticObjectName(object: VisionObject, language: string) {
  const fields = object as VisionObject & { category_labels?: Partial<Record<string, string>> };
  const label = fields.category_labels?.[language.slice(0, 2).toLowerCase()];
  return catalogObject(object)?.name ?? (typeof label === "string" && label.trim() ? label : object.label);
}
