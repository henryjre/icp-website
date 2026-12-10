import type { ElementStatus, StageType } from "@icp/shared";
import { withS3EnvironmentRoot } from "../../lib/s3.js";

export const STAGE_ORDER: StageType[] = ["PRE_DELIVERY_INSPECTION", "DELIVERY_RECEIVING", "INSTALLATION"];

export const STAGE_STATUS: Record<StageType, ElementStatus> = {
  PRE_DELIVERY_INSPECTION: "Inspected",
  DELIVERY_RECEIVING: "Received",
  INSTALLATION: "Installed",
};

const RANK: Record<string, number> = { Casted: 0, Inspected: 1, Received: 2, Delivered: 2, Installed: 3 };
const rank = (status: string) => RANK[status] ?? 0;

export function canSaveStage(stage: StageType, status: string, existing: StageType[]): boolean {
  const index = STAGE_ORDER.indexOf(stage);
  if (existing.includes(stage) || index === 0) return true;
  const previous = STAGE_ORDER[index - 1];
  return existing.includes(previous) || rank(status) >= rank(STAGE_STATUS[previous]);
}

export function statusAfterSave(stage: StageType, status: string): ElementStatus {
  return rank(STAGE_STATUS[stage]) > rank(status) ? STAGE_STATUS[stage] : (status === "Delivered" ? "Received" : (status as ElementStatus));
}

export function canDeleteStage(stage: StageType, existing: StageType[]): boolean {
  const index = STAGE_ORDER.indexOf(stage);
  return existing.includes(stage) && !STAGE_ORDER.slice(index + 1).some((later) => existing.includes(later));
}

export function statusAfterDelete(stage: StageType, status: string): ElementStatus {
  const index = STAGE_ORDER.indexOf(stage);
  const fallback = index === 0 ? "Casted" : STAGE_STATUS[STAGE_ORDER[index - 1]];
  // a legacy element can sit above the deleted stage's status; never lower it
  if (rank(status) > rank(STAGE_STATUS[stage])) return status === "Delivered" ? "Received" : (status as ElementStatus);
  return fallback;
}

export function stageKeyPrefix(projectId: string, shortToken: string): string {
  return withS3EnvironmentRoot(`projects/${projectId}/elements/${shortToken}/stages/`);
}

export function keysToRemove(before: string[], after: string[]): string[] {
  const keep = new Set(after);
  return before.filter((key) => !keep.has(key));
}
