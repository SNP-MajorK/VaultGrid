import { useCallback, useEffect, useState } from "react";
import CapturePage, { type CapturePreset } from "./pages/CapturePage";
import ItemPage from "./pages/ItemPage";
import PlacesPage from "./pages/PlacesPage";
import SearchPage from "./pages/SearchPage";
import { parseEntityHash } from "./QrLabel";

type PlacesDeepLink = { kind: "f" | "s" | "l"; id: number };

type Tab = "search" | "capture" | "places";

export default function App() {
  const [tab, setTab] = useState<Tab>("search");
  const [itemId, setItemId] = useState<number | null>(null);
  const [preset, setPreset] = useState<CapturePreset | null>(null);
  const [placesTick, setPlacesTick] = useState(0);
  const [placesTarget, setPlacesTarget] = useState<PlacesDeepLink | null>(null);

  const openItem = (id: number) => setItemId(id);
  const openCaptureWith = (p: CapturePreset) => {
    setPreset(p);
    setItemId(null);
    setTab("capture");
  };

  // QR-Deep-Links: http://host/#/i12 (Item), #/f3 (Möbel), #/s7 (Fach), #/l2 (Ort)
  const applyHash = useCallback(() => {
    const t = parseEntityHash(window.location.hash);
    if (!t) return;
    if (t.kind === "i") {
      setItemId(t.id);
    } else {
      setItemId(null);
      setPlacesTarget({ kind: t.kind as "f" | "s" | "l", id: t.id });
      setTab("places");
    }
  }, []);
  useEffect(() => {
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [applyHash]);

  const tabs: { key: Tab; label: string; icon: string }[] = [
    { key: "search", label: "Suchen", icon: "🔍" },
    { key: "capture", label: "+ Neu", icon: "📸" },
    { key: "places", label: "Einstellungen", icon: "⚙️" },
  ];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col bg-slate-100">
      <header className="sticky top-0 z-20 bg-vault-900 px-4 py-3 text-white shadow">
        <h1 className="text-lg font-bold tracking-wide">
          🗃️ VaultGrid
          <span className="ml-2 text-xs font-normal text-slate-300">Dein Hausinventar</span>
        </h1>
      </header>

      <main className="flex-1 pb-24">
        {itemId != null ? (
          <ItemPage
            itemId={itemId}
            onBack={() => setItemId(null)}
            onChanged={() => setPlacesTick((t) => t + 1)}
          />
        ) : tab === "search" ? (
          <SearchPage openItem={openItem} />
        ) : tab === "capture" ? (
          <CapturePage
            preset={preset}
            onDone={() => setPlacesTick((t) => t + 1)}
          />
        ) : (
          <PlacesPage
            key={placesTick}
            openItem={openItem}
            openCaptureWith={openCaptureWith}
            initialTarget={placesTarget}
          />
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-3xl border-t border-slate-300 bg-white">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => {
              setItemId(null);
              setPlacesTarget(null);
              if (t.key !== "capture") setPreset(null);
              setTab(t.key);
            }}
            className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-sm ${
              tab === t.key && itemId == null
                ? "font-bold text-vault-800"
                : "text-slate-500"
            }`}
          >
            <span className="text-xl leading-none">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
