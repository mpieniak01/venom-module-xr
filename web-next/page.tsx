import { headers } from "next/headers";
import XRPanel from "./panel";

import { readDashboard } from "./dashboard.mjs";
async function authorized() {
  const request = await headers();
  if (
    process.env.NEXT_PUBLIC_FEATURE_XR !== "true" ||
    request.get("sec-fetch-site") !== "same-origin" ||
    !request.get("origin")
  )
    return;
  return request;
}
async function readAction() {
  "use server";
  if (!(await authorized())) throw new Error("Brak dostępu do XR");
  return readDashboard();
}

export default function XRPage() {
  return <XRPanel readAction={readAction} />;
}
