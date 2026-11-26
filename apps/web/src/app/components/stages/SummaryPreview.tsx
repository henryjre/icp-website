import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { SummarySheetDTO } from "@icp/shared";
import { apiClient } from "../../lib/api/client";
import { toast } from "../Toast";
import { errorMessage } from "./UploadFields";

function Pairs({ pairs }: { pairs: [string, string][] }) {
  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
      {pairs.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-brand-muted">{k}</dt>
          <dd className="break-words">{v || "-"}</dd>
        </div>
      ))}
    </dl>
  );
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

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!sheet) return <p className="text-sm text-brand-muted">Loading...</p>;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold min-w-0 break-words">{sheet.title}</h3>
        <button
          type="button"
          onClick={() => void download()}
          disabled={busy}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-brand-border/60 px-4 text-sm font-medium hover:bg-brand-border/20 disabled:opacity-50 cursor-pointer"
        >
          <Download className="h-4 w-4" />
          {busy ? "Downloading..." : "Download Excel"}
        </button>
      </div>
      <Pairs pairs={sheet.header} />
      {sheet.sections.map((s) => (
        <section key={s.title} className="space-y-3 border-t border-brand-border/40 pt-4">
          <h4 className="text-sm font-semibold">{s.title}</h4>
          {s.fields.length > 0 && <Pairs pairs={s.fields} />}
          {s.emptyText ? (
            <p className="text-sm text-brand-muted">{s.emptyText}</p>
          ) : s.columns.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-brand-border/40">
              <table className="w-full text-sm">
                <thead className="bg-brand-border/20 text-left">
                  <tr>{s.columns.map((c) => <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">{c}</th>)}</tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={i} className="border-t border-brand-border/30">
                      {r.map((c, j) => <td key={j} className="px-3 py-2 whitespace-nowrap">{c}</td>)}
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
