import { useEffect, useState, type ReactNode } from "react";

import { api } from "../api";
import type { DashboardEntry, DashboardResult } from "../types";
import { fmtDate } from "../dates";

// Uebersicht ueber das ganze Inventar: vier Karten (Garantie, Verliehen,
// zuletzt erfasst, ohne Foto). Jeder Eintrag oeffnet per Klick das Item.

function EntryRow({ entry, note, onOpen }: { entry: DashboardEntry; note?: string; onOpen: (id: number) => void }) {
  return (
    <button
      onClick={() => onOpen(entry.id)}
      className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
    >
      {entry.thumb_url ? (
        <img src={entry.thumb_url} alt="" className="h-10 w-10 shrink-0 rounded object-cover" loading="lazy" />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-slate-100 text-lg dark:bg-slate-800">
          📦
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{entry.name}</span>
        <span className="block truncate text-xs text-slate-400 dark:text-slate-500">
          {entry.path || "Ohne Lagerort"}
          {note ? ` · ${note}` : ""}
        </span>
      </span>
    </button>
  );
}

function Card({
  title,
  count,
  empty,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  children?: ReactNode;
}) {
  return (
    <section className="rounded-xl bg-white p-4 shadow-sm dark:bg-slate-900">
      <h3 className="mb-2 flex items-baseline justify-between font-bold">
        <span>{title}</span>
        <span className={`text-sm font-semibold ${count > 0 ? "text-vault-800 dark:text-sky-300" : "text-slate-400"}`}>
          {count}
        </span>
      </h3>
      {count === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">{empty}</p>
      ) : (
        <div className="-mx-2">{children}</div>
      )}
    </section>
  );
}

export default function DashboardPage({ openItem }: { openItem: (id: number) => void }) {
  const [data, setData] = useState<DashboardResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .dashboard()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return <p className="p-4 text-sm text-red-600 dark:text-red-400">Übersicht fehlgeschlagen: {error}</p>;
  }
  if (!data) {
    return <p className="p-4 text-sm text-slate-500">Lade Übersicht…</p>;
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4">
      <Card
        title="🛡️ Garantie"
        count={data.warranty_expired.length + data.warranty_soon.length}
        empty="Keine Garantie läuft ab oder ist abgelaufen. 🎉"
      >
        {data.warranty_expired.map((e) => (
          <EntryRow
            key={`x${e.id}`}
            entry={e}
            note={`abgelaufen am ${fmtDate(e.expires ?? "")}`}
            onOpen={openItem}
          />
        ))}
        {data.warranty_soon.map((e) => (
          <EntryRow
            key={`s${e.id}`}
            entry={e}
            note={`läuft ab am ${fmtDate(e.expires ?? "")}`}
            onOpen={openItem}
          />
        ))}
      </Card>

      <Card title="⏳ Verliehen" count={data.lent.length} empty="Alles im Haus. 🎉">
        {data.lent.map((e) => (
          <EntryRow
            key={`l${e.id}`}
            entry={e}
            note={e.lent_where ? `an ${e.lent_to} (${e.lent_where})` : `an ${e.lent_to}`}
            onOpen={openItem}
          />
        ))}
      </Card>

      <Card title="🆕 Zuletzt erfasst" count={data.recent.length} empty="Nichts in den letzten 14 Tagen erfasst.">
        {data.recent.map((e) => (
          <EntryRow key={`r${e.id}`} entry={e} onOpen={openItem} />
        ))}
      </Card>

      <Card
        title="📷 Ohne Foto"
        count={data.no_photo_count}
        empty="Jedes Item hat mindestens ein Foto. 🎉"
      >
        {data.no_photo_items.map((e) => (
          <EntryRow key={`p${e.id}`} entry={e} onOpen={openItem} />
        ))}
        {data.no_photo_count > data.no_photo_items.length && (
          <p className="px-2 pt-1 text-xs text-slate-400">
            … und {data.no_photo_count - data.no_photo_items.length} weitere — per Suche finden.
          </p>
        )}
      </Card>
    </div>
  );
}