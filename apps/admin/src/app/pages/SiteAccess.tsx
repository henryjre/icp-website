import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../lib/authContext";
import { ApiClientError, fetchSiteAccessStatus, setSiteAccess, type SiteAccessStatus } from "../lib/api";
import { Dialog, FIELD_DANGER, FOCUS, SECONDARY_BUTTON } from "../components/ui";

// Blocking takes the real site down for everyone, so it needs a typed phrase; restoring is a plain confirm.
const BLOCK_CONFIRM_PHRASE = "block the live site";
const DOMAIN = "icpfnetengineering.com";

const when = new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// What blocking does, from deploy/nginx/icp-website.conf. Keep in step if the nginx setup changes.
const EFFECTS = [
  `Every page of ${DOMAIN} shows "This site is temporarily unavailable" instead.`,
  "Staff can't sign in to the site or update project records until it's restored.",
  "This admin and the billing site stay up, so you can restore access from here at any time.",
  "The block stays on through deploys until someone restores it.",
];

/** A small picture of the page visitors get while the site is blocked. */
function VisitorPreview() {
  return (
    <figure className="overflow-hidden rounded-xl border border-brand-border bg-white">
      <div className="flex items-center gap-1.5 border-b border-brand-border bg-brand-bg px-3 py-2" aria-hidden="true">
        <span className="h-2 w-2 rounded-full bg-slate-300" />
        <span className="h-2 w-2 rounded-full bg-slate-300" />
        <span className="h-2 w-2 rounded-full bg-slate-300" />
        <span className="ml-2 truncate rounded bg-white px-2 py-0.5 text-[11px] text-brand-text-muted">{DOMAIN}</span>
      </div>
      <div className="px-5 py-7 text-center">
        <p className="text-sm font-bold text-slate-800">This site is temporarily unavailable.</p>
        <p className="mt-1 text-xs text-slate-600">We are performing maintenance. Please check back shortly.</p>
      </div>
      <figcaption className="border-t border-brand-border px-3 py-2 text-[11px] text-brand-text-muted">What visitors see while it&apos;s blocked</figcaption>
    </figure>
  );
}


export default function SiteAccess() {
  const { token } = useAuth();
  const [status, setStatus] = useState<SiteAccessStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<"block" | "unblock" | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    if (!token) return;
    try {
      setStatus(await fetchSiteAccessStatus(token));
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiClientError ? err.message : "Failed to load the site's status.");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  function openDialog(action: "block" | "unblock") {
    setPendingAction(action);
    setConfirmText("");
    setActionError(null);
    setNotice(null);
  }

  function closeDialog() {
    if (submitting) return;
    setPendingAction(null);
    setConfirmText("");
    setActionError(null);
  }

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || !pendingAction) return;
    if (pendingAction === "block" && confirmText.trim() !== BLOCK_CONFIRM_PHRASE) {
      setActionError(`Type "${BLOCK_CONFIRM_PHRASE}" exactly to confirm.`);
      return;
    }

    setSubmitting(true);
    setActionError(null);
    try {
      const result = await setSiteAccess(token, pendingAction === "block");
      setNotice(result.on ? `${DOMAIN} is blocked. Visitors now see the unavailable page.` : `${DOMAIN} is live again.`);
      setPendingAction(null);
      setConfirmText("");
      await load();
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Failed to change site access.");
    } finally {
      setSubmitting(false);
    }
  }

  const blocked = status?.on ?? false;
  const lastChange = status?.history?.[0];

  return (
    <>
        <h1 className="text-xl font-bold text-brand-primary">Site access</h1>
        <p className="mt-1 max-w-[62ch] text-[13px] leading-relaxed text-brand-text-muted">
          An emergency switch for {DOMAIN}. Block it if the site must come down now, for example during a security
          problem; restore it when it&apos;s safe.
        </p>

        {loadError ? (
          <p role="alert" className="mt-7 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError}
          </p>
        ) : !status ? (
          <div className="mt-7 h-[220px] animate-pulse rounded-2xl border border-brand-border bg-white/70" aria-hidden="true" />
        ) : (
          <div className="anim-enter mt-7 grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-6">
              {notice ? (
                <p role="status" className="anim-enter rounded-xl border border-brand-border bg-white px-5 py-3.5 text-[13px] font-semibold text-brand-primary">
                  {notice}
                </p>
              ) : null}

              <section
                aria-labelledby="statusHeading"
                className={`rounded-2xl border bg-white p-6 ${blocked ? "border-red-300" : "border-brand-border"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-5">
                  <div className="flex items-start gap-4">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                        blocked ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"
                      }`}
                      aria-hidden="true"
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        {blocked ? (
                          <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8" />
                        ) : (
                          <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
                        )}
                      </svg>
                    </span>
                    <div>
                      <h2 id="statusHeading" className="text-lg font-bold text-brand-primary">
                        {blocked ? `${DOMAIN} is blocked` : `${DOMAIN} is live`}
                      </h2>
                      <p className="mt-0.5 text-[13px] text-brand-text-muted">
                        {blocked ? "Visitors see the unavailable page." : "Open to visitors as normal."}
                        {lastChange && lastChange.blocked === blocked
                          ? ` ${blocked ? "Blocked" : "Restored"} ${when.format(new Date(lastChange.at))}.`
                          : ""}
                      </p>
                    </div>
                  </div>

                  {blocked ? (
                    <button
                      type="button"
                      onClick={() => openDialog("unblock")}
                      className={`inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover ${FOCUS}`}
                    >
                      Restore the site
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openDialog("block")}
                      className={`inline-flex min-h-10 items-center rounded-lg border border-red-300 bg-white px-4 text-sm font-bold text-red-700 transition-colors hover:bg-red-50 ${FOCUS}`}
                    >
                      Block the site
                    </button>
                  )}
                </div>
              </section>

              <section aria-labelledby="effectsHeading" className="rounded-2xl border border-brand-border bg-white p-6">
                <h2 id="effectsHeading" className="text-sm font-bold text-brand-primary">
                  What blocking does
                </h2>
                <ul className="mt-3 space-y-2.5 text-[13px] leading-relaxed text-brand-text-muted">
                  {EFFECTS.map((effect) => (
                    <li key={effect} className="flex gap-2.5">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} className="mt-[3px] shrink-0 text-brand-primary" aria-hidden="true">
                        <path d="m9 6 6 6-6 6" />
                      </svg>
                      {effect}
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <div className="flex min-w-0 flex-col gap-6">
              <VisitorPreview />

              <section aria-labelledby="historyHeading">
                <h2 id="historyHeading" className="mb-2.5 text-[13px] font-bold text-brand-primary">
                  Recent changes
                </h2>
                {status.history && status.history.length > 0 ? (
                  <ol className="divide-y divide-brand-border rounded-2xl border border-brand-border bg-white">
                    {status.history.map((entry) => (
                      <li key={entry.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
                        <span className="flex items-center gap-2 font-semibold text-brand-primary">
                          <span className={`h-2 w-2 rounded-full ${entry.blocked ? "bg-red-600" : "bg-emerald-600"}`} aria-hidden="true" />
                          {entry.blocked ? "Blocked" : "Restored"}
                        </span>
                        <time dateTime={entry.at} className="text-xs text-brand-text-muted">
                          {when.format(new Date(entry.at))}
                        </time>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="rounded-2xl border border-dashed border-brand-border bg-white/60 px-4 py-3.5 text-[13px] text-brand-text-muted">
                    The site has never been blocked from here.
                  </p>
                )}
              </section>
            </div>
          </div>
        )}

      {pendingAction === "block" ? (
        <Dialog labelledBy="blockTitle" onClose={closeDialog} size="lg">
          <form onSubmit={handleConfirm} className="p-7">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-700" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
                <path d="M12 9v4M12 17h.01M10.3 3.9 2.5 17a1 1 0 0 0 .9 1.5h17.2a1 1 0 0 0 .9-1.5L13.7 3.9a1 1 0 0 0-1.7 0z" />
              </svg>
            </span>
            <h3 id="blockTitle" className="mt-4 text-lg font-bold text-brand-primary">
              Block {DOMAIN}?
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-brand-text-muted">The site goes down for everyone the moment you confirm.</p>
            <ul className="mt-4 space-y-2 rounded-xl bg-red-50/70 px-4 py-3.5 text-[13px] leading-relaxed text-red-950">
              {EFFECTS.slice(0, 2).map((effect) => (
                <li key={effect}>{effect}</li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-relaxed text-brand-text-muted">You can restore it from this page whenever you&apos;re ready.</p>

            <label className="mt-5 block text-xs font-semibold text-brand-primary">
              Type <span className="font-mono text-red-700">{BLOCK_CONFIRM_PHRASE}</span> to confirm
              <input
                autoFocus
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                className={FIELD_DANGER}
              />
            </label>
            {actionError ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {actionError}
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button type="button" onClick={closeDialog} className={SECONDARY_BUTTON}>
                Keep it live
              </button>
              <button
                type="submit"
                disabled={submitting || confirmText.trim() !== BLOCK_CONFIRM_PHRASE}
                className={`inline-flex min-h-10 items-center rounded-lg bg-red-700 px-4 text-sm font-bold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`}
              >
                {submitting ? "Blocking…" : "Block the site"}
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {pendingAction === "unblock" ? (
        <Dialog labelledBy="restoreTitle" onClose={closeDialog} size="lg">
          <form onSubmit={handleConfirm} className="p-7">
            <h3 id="restoreTitle" className="text-lg font-bold text-brand-primary">
              Restore {DOMAIN}?
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-brand-text-muted">
              Visitors and staff can use the site again straight away. Make sure whatever caused the block is resolved.
            </p>
            {actionError ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {actionError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button type="button" onClick={closeDialog} className={SECONDARY_BUTTON}>
                Cancel
              </button>
              <button
                type="submit"
                autoFocus
                disabled={submitting}
                className={`inline-flex min-h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-bold text-white transition-colors hover:bg-brand-primary-hover disabled:opacity-50 ${FOCUS}`}
              >
                {submitting ? "Restoring…" : "Restore the site"}
              </button>
            </div>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
