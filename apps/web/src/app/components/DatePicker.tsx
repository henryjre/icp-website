import { useState } from "react";
import { addMonths, addYears, format, isSameMonth, isValid, parse, setMonth, setYear, startOfMonth } from "date-fns";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Calendar } from "./ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

// Takes and gives the same "YYYY-MM-DD" string as <input type="date">, parsed as a local date so it never shifts a day.
export function toDate(value: string): Date | undefined {
  const d = parse(value, "yyyy-MM-dd", new Date());
  return isValid(d) ? d : undefined;
}

type View = "days" | "months" | "years";
const YEARS_PER_PAGE = 12;
const MONTHS = Array.from({ length: 12 }, (_, i) => i);

const NAV_BTN =
  "grid size-9 cursor-pointer place-items-center rounded-lg text-brand-primary transition-colors hover:bg-brand-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40";
const TITLE_BTN =
  "cursor-pointer rounded-lg px-2 py-1 text-[15px] font-bold transition-colors hover:bg-brand-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40";
const CELL =
  "relative h-11 cursor-pointer rounded-lg text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40";
const CELL_IDLE = "text-brand-primary hover:bg-brand-highlight";
const CELL_ON = "bg-brand-primary text-white";
// "Now" (today, this month, this year) in brand blue; the number stays navy because blue text on white is too faint.
const CELL_NOW = "border border-dashed border-brand-secondary bg-brand-secondary/15 text-brand-primary hover:bg-brand-secondary/25";
const VIEW_IN = "animate-in fade-in-0 zoom-in-95 duration-150 motion-reduce:animate-none";

const DAY_CLASSES = {
  months: "flex",
  month: "w-full",
  table: "w-full border-collapse",
  head_row: "flex",
  head_cell: "flex-1 pb-1 text-center text-xs font-medium text-brand-text-muted",
  row: "mt-1 flex w-full",
  cell: "flex-1 p-0 text-center",
  day: "relative mx-auto grid size-9 cursor-pointer place-items-center rounded-lg text-sm font-semibold text-brand-primary transition-colors hover:bg-brand-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40",
  day_selected: "!bg-brand-primary !text-white",
  // Only while not selected: a selected today is plain navy like any other selected day.
  day_today: "not-aria-selected:border not-aria-selected:border-dashed not-aria-selected:border-brand-secondary not-aria-selected:bg-brand-secondary/15",
  day_outside: "!font-normal !text-brand-text-muted/50",
};

export function DatePicker({
  value,
  onChange,
  className = "",
  disabled,
  required,
  placeholder = "Select date",
  "aria-label": ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  /** The caller's input classes, so the trigger matches the fields around it. */
  className?: string;
  disabled?: boolean;
  /** Hides Clear. */
  required?: boolean;
  placeholder?: string;
  /** For fields whose visible label is not a wrapping <label>. */
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("days");
  const [month, setShownMonth] = useState(() => startOfMonth(new Date()));
  const selected = value ? toDate(value) : undefined;
  const text = selected ? format(selected, "MMM d, yyyy") : placeholder;
  const today = new Date();
  // The year grid pages on its own, so paging never changes the year you picked.
  const [pageStart, setPageStart] = useState(0);

  const openChange = (next: boolean) => {
    if (next) {
      setView("days");
      setShownMonth(startOfMonth(selected ?? today));
    }
    setOpen(next);
  };
  const pick = (d: Date | undefined) => {
    if (d) onChange(format(d, "yyyy-MM-dd"));
    setOpen(false);
  };
  const step = (dir: 1 | -1) => {
    if (view === "years") setPageStart((p) => p + dir * YEARS_PER_PAGE);
    else setShownMonth((m) => (view === "days" ? addMonths(m, dir) : addYears(m, dir)));
  };
  const showYears = () => {
    setPageStart(month.getFullYear() - (month.getFullYear() % YEARS_PER_PAGE));
    setView("years");
  };
  const stepLabel = { days: "month", months: "year", years: `${YEARS_PER_PAGE} years` }[view];

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={ariaLabel ? `${ariaLabel}: ${text}` : undefined}
          className={`${className} flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50`}
        >
          <span className={`truncate ${selected ? "" : "font-normal text-[#7d8ba3]"}`}>{text}</span>
          <CalendarDays className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
        </button>
      </PopoverTrigger>
      {/* Skip Radix's focus-first-control so DayPicker's initialFocus lands on the selected day.
          z-[210]: above the phone stage sheet (150) and confirm modals (200) it can be opened from. */}
      <PopoverContent className="z-[210] w-[18rem] rounded-2xl border-brand-border p-3" align="start" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mb-2 flex items-center justify-between">
          <button type="button" onClick={() => step(-1)} aria-label={`Previous ${stepLabel}`} className={NAV_BTN}>
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <div className="flex items-baseline">
            {view === "years" ? (
              <span className="px-2 py-1 text-[15px] font-bold text-brand-primary">
                {pageStart} to {pageStart + YEARS_PER_PAGE - 1}
              </span>
            ) : (
              <>
                {view === "days" && (
                  <button type="button" onClick={() => setView("months")} aria-label="Choose month" className={`${TITLE_BTN} text-brand-primary`}>
                    {format(month, "MMMM")}
                  </button>
                )}
                <button type="button" onClick={showYears} aria-label="Choose year" className={`${TITLE_BTN} text-brand-primary`}>
                  {format(month, "yyyy")}
                </button>
              </>
            )}
          </div>
          <button type="button" onClick={() => step(1)} aria-label={`Next ${stepLabel}`} className={NAV_BTN}>
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>

        <div key={view} className={VIEW_IN}>
          {view === "days" && (
            <Calendar
              mode="single"
              selected={selected}
              month={month}
              onMonthChange={setShownMonth}
              initialFocus
              onSelect={pick}
              className="p-0"
              classNames={DAY_CLASSES}
              components={{ Caption: () => null }}
            />
          )}
          {view === "months" && (
            <div className="grid grid-cols-3 gap-1.5">
              {MONTHS.map((m) => {
                const d = setMonth(month, m);
                const on = m === month.getMonth();
                return (
                  <button
                    key={m}
                    type="button"
                    aria-current={on ? "date" : undefined}
                    onClick={() => {
                      setShownMonth(d);
                      setView("days");
                    }}
                    className={`${CELL} ${on ? CELL_ON : isSameMonth(d, today) ? CELL_NOW : CELL_IDLE}`}
                  >
                    {format(d, "MMM")}
                  </button>
                );
              })}
            </div>
          )}
          {view === "years" && (
            <div className="grid grid-cols-3 gap-1.5">
              {Array.from({ length: YEARS_PER_PAGE }, (_, i) => pageStart + i).map((y) => {
                const on = y === month.getFullYear();
                return (
                  <button
                    key={y}
                    type="button"
                    aria-current={on ? "date" : undefined}
                    onClick={() => {
                      setShownMonth(setYear(month, y));
                      setView("months");
                    }}
                    className={`${CELL} ${on ? CELL_ON : y === today.getFullYear() ? CELL_NOW : CELL_IDLE}`}
                  >
                    {y}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-brand-border pt-2">
          <button type="button" onClick={() => pick(today)} className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold text-brand-primary hover:bg-brand-highlight">
            Today
          </button>
          {!required && value && (
            <button type="button" onClick={() => {
                onChange("");
                setOpen(false);
              }} className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium text-brand-text-muted hover:bg-brand-highlight">
              Clear
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
