import type { ElementStatus } from "@icp/shared";

export const ELEMENT_STATUSES: ElementStatus[] = ["Casted", "Inspected", "Received", "Installed"];

// Badges use hex: theme.css remaps bg-amber-100/text-amber-700/bg-blue-100/text-blue-700 to brand blues.
export const STATUS_STYLE: Record<ElementStatus, { badge: string; bar: string; hero: string }> = {
  Casted: { badge: "bg-brand-highlight text-brand-secondary", bar: "bg-brand-secondary", hero: "bg-brand-secondary" },
  Inspected: { badge: "bg-[#fef3c7] text-[#b45309]", bar: "bg-amber-400", hero: "bg-amber-700" },
  Received: { badge: "bg-[#dbeafe] text-[#1d4ed8]", bar: "bg-blue-400", hero: "bg-blue-700" },
  Installed: { badge: "bg-green-100 text-green-700", bar: "bg-green-400", hero: "bg-green-700" },
};

// Unknown or legacy statuses must not crash the UI.
export const statusStyle = (status: string) =>
  STATUS_STYLE[(status === "Delivered" ? "Received" : status) as ElementStatus] ?? STATUS_STYLE.Casted;
