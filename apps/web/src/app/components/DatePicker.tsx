import { useState } from "react";
import { format, isValid, parse } from "date-fns";
import { CalendarDays } from "lucide-react";
import { Calendar } from "./ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

// Takes and gives the same "YYYY-MM-DD" string as <input type="date">, parsed as a local date so it never shifts a day.
export function toDate(value: string): Date | undefined {
  const d = parse(value, "yyyy-MM-dd", new Date());
  return isValid(d) ? d : undefined;
}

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
  const selected = value ? toDate(value) : undefined;
  const text = selected ? format(selected, "MMM d, yyyy") : placeholder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          initialFocus
          onSelect={(d) => {
            // Tapping the selected day again gives undefined: keep the value, just close.
            if (d) onChange(format(d, "yyyy-MM-dd"));
            setOpen(false);
          }}
        />
        {!required && value && (
          <div className="border-t border-brand-border p-2">
            <button
              type="button"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
              className="w-full cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-brand-text-muted hover:bg-brand-highlight"
            >
              Clear
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
