import type { Simulator } from "./controls";
import { projectCommand } from "./contract";

export function preview(sim: Simulator) {
  return projectCommand(sim).display;
}
export type Preview = ReturnType<typeof preview>;
