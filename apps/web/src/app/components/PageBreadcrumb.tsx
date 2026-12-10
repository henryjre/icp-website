import { Fragment } from "react";
import { NavLink } from "react-router";
import { ChevronRight, MoreHorizontal } from "lucide-react";
import { DropdownMenuArrow } from "@radix-ui/react-dropdown-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";

export type BreadcrumbItem = {
  label: string;
  /** Omit on the current (last) page. */
  href?: string;
};

type PageBreadcrumbProps = {
  items: BreadcrumbItem[];
  /** "light" for dark backgrounds (hero), "dark" for white surfaces. */
  variant?: "light" | "dark";
  className?: string;
};

const styles = {
  light: {
    link: "text-white/75 hover:text-white",
    current: "text-white",
    separator: "text-white/40",
  },
  dark: {
    link: "text-brand-muted hover:text-brand-primary",
    current: "text-brand-primary",
    separator: "text-brand-muted/60",
  },
} as const;

/**
 * Shared page breadcrumb. The root and current page stay whole; the only crumb
 * that ever truncates is an intermediate ancestor (e.g. a long project name),
 * which absorbs all the tight space. When the trail has no ancestor (root +
 * current only), the current page itself truncates instead. Current is bold.
 */
export function PageBreadcrumb({ items, variant = "dark", className = "" }: PageBreadcrumbProps) {
  const s = styles[variant];
  const hasAncestor = items.length > 2;
  // Long trails don't fit a phone: there they become "⋯ > current", and ⋯ lists the parent pages.
  const collapsible = items.length > 3;
  const current = items[items.length - 1];

  return (
    <nav className={`flex min-w-0 items-center text-sm ${className}`} aria-label="Breadcrumb">
      {collapsible && (
        <div className="flex min-w-0 items-center gap-2 sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Show parent pages"
              className={`grid h-8 w-9 shrink-0 cursor-pointer place-items-center rounded-md transition-colors ${s.link} focus-visible:outline-2 focus-visible:outline-current`}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="max-w-[min(16rem,calc(100vw-2rem))] min-w-0 rounded-lg border-brand-border p-1 shadow-lg">
              {/* Nearest parent first: batch, then project, then Projects. */}
              {items.slice(0, -1).reverse().map((item, i) => (
                <DropdownMenuItem
                  key={`${item.label}-${i}`}
                  asChild={!!item.href}
                  disabled={!item.href}
                  className="min-h-10 cursor-pointer rounded-md px-3 text-[13px] font-medium text-brand-primary focus:bg-brand-highlight focus:text-brand-primary"
                >
                  {item.href ? <NavLink to={item.href}><span className="truncate">{item.label}</span></NavLink> : <span className="truncate">{item.label}</span>}
                </DropdownMenuItem>
              ))}
              <DropdownMenuArrow width={12} height={6} className="fill-white" />
            </DropdownMenuContent>
          </DropdownMenu>
          <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${s.separator}`} aria-hidden="true" />
          <span className={`min-w-0 truncate font-semibold ${s.current}`} aria-current="page">
            {current.label}
          </span>
        </div>
      )}
      <div className={`${collapsible ? "hidden sm:flex" : "flex"} min-w-0 flex-1 items-center gap-2`}>
      {items.map((item, i) => {
        const isLast = i === items.length - 1;
        const isFirst = i === 0;
        // Make exactly the shrinkable crumb(s) the *only* ones that can give up
        // width, so flexbox routes 100% of the overflow there — never the leaf,
        // unless the leaf is all we have to shrink.
        const canShrink = isFirst ? false : isLast ? !hasAncestor : true;
        const fit = canShrink ? "min-w-0 truncate" : "shrink-0 whitespace-nowrap";

        return (
          <Fragment key={`${item.label}-${i}`}>
            {i > 0 && (
              <ChevronRight className={`w-3.5 h-3.5 shrink-0 ${s.separator}`} aria-hidden="true" />
            )}
            {isLast || !item.href ? (
              <span
                className={`${fit} font-semibold ${s.current}`}
                aria-current={isLast ? "page" : undefined}
              >
                {item.label}
              </span>
            ) : (
              <NavLink to={item.href} className={`${fit} ${s.link} transition-colors`}>
                {item.label}
              </NavLink>
            )}
          </Fragment>
        );
      })}
      </div>
    </nav>
  );
}
