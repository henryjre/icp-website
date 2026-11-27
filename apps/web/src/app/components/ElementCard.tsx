import { NavLink } from "react-router";
import type { PrecastElementListItemDTO } from "@icp/shared";
import { Calendar, MapPin, ArrowRight } from "lucide-react";
import { statusStyle } from "../lib/elementStatus";

export function ElementCard({ element: el, projectCode }: { element: PrecastElementListItemDTO; projectCode: string }) {
  return (
    <NavLink
      to={`/projects/${projectCode}/e/${el.shortToken}`}
      className="group block bg-white border border-brand-border/50 rounded-2xl p-4 sm:p-5 hover:shadow-md hover:border-brand-secondary/40 hover:-translate-y-0.5 transition-all"
    >
      <div className={`w-full h-0.5 rounded-full mb-4 ${statusStyle(el.status).bar}`} />
      <div className="flex items-start justify-between gap-2 mb-3">
        <h4 className="text-brand-primary text-sm font-bold leading-snug">{el.name}</h4>
        <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold shrink-0 ${statusStyle(el.status).badge}`}>
          {el.status}
        </span>
      </div>
      <div className="mb-3 inline-flex items-center rounded-lg border border-brand-border/50 bg-brand-card px-2.5 py-1 text-[11px] font-semibold text-brand-primary">
        {el.serialNumber != null ? `Serial ${el.serialNumber}` : "Unassigned serial"}
      </div>
      <div className="space-y-1.5 text-xs text-brand-muted mb-4">
        <div className="flex items-center gap-1.5">
          <MapPin className="w-3 h-3 text-brand-secondary shrink-0" />
          <span className="truncate">{el.location}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Calendar className="w-3 h-3 text-brand-secondary shrink-0" />
          Cast:{" "}
          {new Date(el.castingDate).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
        </div>
      </div>
      <div className="flex items-center gap-1 text-brand-secondary text-xs font-medium group-hover:gap-2 transition-all pt-3 border-t border-brand-border/40">
        View Details <ArrowRight className="w-3.5 h-3.5" />
      </div>
    </NavLink>
  );
}
