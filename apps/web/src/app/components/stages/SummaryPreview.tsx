import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import type { SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { errorMessage } from "./UploadFields";

// Same label/value styling as the Element Details cards above.
function Pairs({ pairs }: { pairs: [string, string][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
      {pairs.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-brand-muted">{k}</dt>
          <dd className="mt-0.5 break-words text-sm font-semibold text-brand-primary">{v || <span className="font-normal text-brand-muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

const RESULT_TONE: Record<string, string> = {
  Passed: "bg-emerald-50 text-emerald-700",
  Failed: "bg-red-50 text-red-700",
  "With Damage": "bg-amber-50 text-amber-800",
};

function Cell({ column, value }: { column: string; value: string }) {
  if (!value) return <span className="text-brand-muted">—</span>;
  if (column === "Result" && RESULT_TONE[value]) {
    return <span className={`inline-flex rounded-md px-2 py-0.5 text-xs font-semibold ${RESULT_TONE[value]}`}>{value}</span>;
  }
  return <>{value}</>;
}

export function SummaryPreview({ elementId, fileBase }: { elementId: string; fileBase: string }) {
  const [sheet, setSheet] = useState<SummarySheetDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    apiClient.getStageSummary(elementId).then(
      (s) => live && setSheet(s),
      (err) => live && setError(errorMessage(err, "Unable to load summary.")),
    );
    return () => { live = false; };
  }, [elementId]);

  const download = async () => {
    setBusy(true);
    try {
      const blob = await apiClient.downloadStageSummary(elementId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${fileBase.replace(/[^A-Za-z0-9._-]/g, "_") || "element"}-summary.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err) {
      toast.error(errorMessage(err, "Unable to download summary."));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" className="text-sm text-red-600">{error}</p>;
  if (!sheet) {
    return <div aria-busy="true" aria-label="Loading summary" className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-brand-border/30" />)}</div>;
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-brand-primary break-words">{sheet.title}</h3>
          <p className="mt-0.5 text-xs text-brand-muted">The Excel file contains exactly what is shown here.</p>
        </div>
        <button
          type="button"
          onClick={() => void download()}
          disabled={busy}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-primary px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 cursor-pointer"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {busy ? "Preparing file..." : "Download Excel"}
        </button>
      </div>
      <Pairs pairs={sheet.header} />
      {sheet.sections.map((s) => (
        <section key={s.title} className="space-y-4 border-t border-brand-border/40 pt-6">
          <h4 className="text-sm font-semibold text-brand-primary">{s.title}</h4>
          {s.fields.length > 0 && <Pairs pairs={s.fields} />}
          {s.emptyText ? (
            <p className="rounded-xl border border-dashed border-brand-border px-4 py-3 text-sm text-brand-muted">{s.emptyText}</p>
          ) : s.columns.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-brand-border/50">
              <table className="w-full text-sm">
                <caption className="sr-only">{s.title}</caption>
                <thead className="bg-[#f5f7fc] text-left">
                  <tr>{s.columns.map((c) => <th key={c} scope="col" className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-brand-muted whitespace-nowrap">{c}</th>)}</tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={i} className="border-t border-brand-border/40">
                      {r.map((c, j) => <td key={j} className="px-4 py-3 text-brand-primary tabular-nums whitespace-nowrap"><Cell column={s.columns[j]} value={c} /></td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
