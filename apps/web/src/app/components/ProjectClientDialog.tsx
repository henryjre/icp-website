import { useEffect, useMemo, useState } from "react";
import type { UserOptionDTO } from "@icp/shared";
import { Search, User } from "lucide-react";
import { apiClient, ApiClientError } from "../lib/api/client";
import { Modal } from "./Modal";
import { toast } from "./Toast";

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: string;
  clientName: string;
  clients: UserOptionDTO[];
  onSaved: (next: { clientName: string; clients: UserOptionDTO[] }) => void;
}

const ROLE_LABEL: Record<string, string> = { admin: "Admin", editor: "Editor", client: "Client" };

// Opened from the project page's Client tile (admins and editors): edits the client's name and the users who,
// besides admins and editors, may edit this project's stage records. Saves only the parts that changed.
export function ProjectClientDialog({ open, onClose, projectId, clientName, clients, onSaved }: Props) {
  const [name, setName] = useState(clientName);
  const [options, setOptions] = useState<UserOptionDTO[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(clientName);
    setSelected(new Set(clients.map((c) => c.id)));
    setQuery("");
    setLoadError(null);
    let live = true;
    apiClient.listUserOptions().then(
      (items) => live && setOptions(items),
      (err) => live && setLoadError(err instanceof ApiClientError ? err.message : "Unable to load users."),
    );
    return () => { live = false; };
    // Seed the form only when the dialog opens, so a background refresh can't wipe unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = options ?? [];
    return q ? list.filter((u) => u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)) : list;
  }, [options, query]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    const nextName = name.trim();
    if (!nextName) return void toast.error("Enter the client's name.");
    const nameChanged = nextName !== clientName;
    const before = new Set(clients.map((c) => c.id));
    const accessChanged = before.size !== selected.size || [...selected].some((id) => !before.has(id));
    if (!nameChanged && !accessChanged) return onClose();

    setSaving(true);
    try {
      if (nameChanged) await apiClient.updateProject(projectId, { client: nextName });
      const nextClients = accessChanged ? await apiClient.setProjectClients(projectId, [...selected]) : clients;
      onSaved({ clientName: nextName, clients: nextClients });
      toast.success("Client updated");
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Unable to update the client.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="Client"
      titleIcon={<User className="w-5 h-5" />}
      confirmLabel="Save"
      onConfirm={save}
      loading={saving}
      maxWidth="max-w-lg"
    >
      <label className="mt-2 block">
        <span className="text-xs font-medium uppercase tracking-wider text-brand-muted">Client name</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 min-h-11 w-full rounded-xl border border-brand-border bg-[#f5f7fc] px-4 py-2.5 text-sm text-brand-primary outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
        />
      </label>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium uppercase tracking-wider text-brand-muted">Users</span>
          <span className="text-xs text-brand-muted">{selected.size} selected</span>
        </div>
        <label className="relative mt-2 block">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-muted" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or email"
            aria-label="Search users"
            className="min-h-11 w-full rounded-xl border border-brand-border bg-white pl-9 pr-4 text-sm text-brand-primary outline-none transition focus:border-brand-primary focus:ring-2 focus:ring-brand-primary/20"
          />
        </label>
        <div className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-brand-border/60">
          {loadError ? (
            <p role="alert" className="p-4 text-sm text-red-600">{loadError}</p>
          ) : !options ? (
            <p aria-busy="true" className="p-4 text-sm text-brand-muted">Loading users…</p>
          ) : filtered.length === 0 ? (
            <p className="p-4 text-sm text-brand-muted">No active users match “{query}”.</p>
          ) : (
            <ul className="divide-y divide-brand-border/40">
              {filtered.map((u) => (
                <li key={u.id}>
                  <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-[#f5f7fc]">
                    <input
                      type="checkbox"
                      checked={selected.has(u.id)}
                      onChange={() => toggle(u.id)}
                      className="h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-brand-primary">{u.fullName}</span>
                      <span className="block truncate text-xs text-brand-muted">{u.email}</span>
                    </span>
                    {u.role && (
                      <span className="shrink-0 rounded-full bg-brand-card px-2 py-0.5 text-[11px] font-medium text-brand-muted">
                        {ROLE_LABEL[u.role] ?? u.role}
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
