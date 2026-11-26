import type { ElementStatus } from "@icp/shared";

export const ELEMENT_STATUSES: ElementStatus[] = ["Casted", "Inspected", "Received", "Installed"];

export const STATUS_STYLE: Record<ElementStatus, { badge: string; bar: string }> = {
  Casted: { badge: "bg-brand-highlight text-brand-secondary", bar: "bg-brand-secondary" },
  Inspected: { badge: "bg-amber-100 text-amber-700", bar: "bg-amber-400" },
  Received: { badge: "bg-blue-100 text-blue-700", bar: "bg-blue-400" },
  Installed: { badge: "bg-green-100 text-green-700", bar: "bg-green-400" },
};
