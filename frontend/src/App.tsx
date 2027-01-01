import { useCallback, useEffect, useState } from "react";
import CapturePage, { type CapturePreset } from "./pages/CapturePage";
import DashboardPage from "./pages/DashboardPage";
import ItemPage from "./pages/ItemPage";
import PlacesPage from "./pages/PlacesPage";
import SearchPage from "./pages/SearchPage";
import { parseEntityHash } from "./qrUtils";

type PlacesDeepLink = { kind: "f" | "s" | "l"; id: number };

type Tab = "dashboard" | "search" | "capture" | "places";

function useTheme() {
  const [dark, setDark] = useState(
    () => document.documentElement.classList.contains("dark")
  );
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("vg-theme", next ? "dark" : "light");
    } catch {}
  };
  return { dark, toggle };
}

export default function App() {
  const [tab, setTab] = useState<Tab>("search");
  const [itemId, setItemId] = useState<number | null>(null);
  const [preset, setPreset] = useState<CapturePreset | null>(null);
  const [placesTick, setPlacesTick] = useState(0);
  const [placesTarget, setPlacesTarget] = useState<PlacesDeepLink | null>(null);
  const { dark, toggle } = useTheme();

  const openItem = (id: number) => setItemId(id);
  const openPlaces = useCallback((kind: "f" | "s" | "l", id: number) => {
    setItemId(null);
    setPlacesTarget({ kind, id });
    setTab("places");
  }, []);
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
    { key: "dashboard", label: "Übersicht", icon: "🏠" },
    { key: "search", label: "Suchen", icon: "🔍" },
    { key: "capture", label: "+ Neu", icon: "📸" },
    { key: "places", label: "Einstellungen", icon: "⚙️" },
  ];

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col bg-slate-100 dark:bg-slate-950">
      <header className="sticky top-0 z-20 bg-gradient-to-r from-vault-900 to-vault-800 px-4 py-3 text-white shadow-md dark:from-vault-950 dark:to-vault-900">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold tracking-wide">
            🗃️ VaultGrid
            <span className="ml-2 hidden text-xs font-normal text-slate-300 sm:inline">
              Dein Hausinventar
            </span>
          </h1>
          <button
            onClick={toggle}
            aria-label={dark ? "Helles Design aktivieren" : "Dunkles Design aktivieren"}
            title={dark ? "Helles Design" : "Dunkles Design"}
            className="rounded-full bg-white/10 px-3 py-1.5 text-lg leading-none backdrop-blur transition-colors hover:bg-white/20 active:bg-white/30"
          >
            {dark ? "☀️" : "🌙"}
          </button>
        </div>
      </header>

      <main className="flex-1 pb-24">
        {itemId != null ? (
          <ItemPage
            itemId={itemId}
            onBack={() => setItemId(null)}
            onChanged={() => setPlacesTick((t) => t + 1)}
            onOpen={openItem}
            openPlaces={openPlaces}
          />
        ) : tab === "dashboard" ? (
          <DashboardPage openItem={openItem} />
        ) : tab === "search" ? (
          <SearchPage openItem={openItem} openPlaces={openPlaces} />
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

      <nav
        className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-3xl gap-1 border-t border-slate-200 bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] pt-1.5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95"
        style={{ boxShadow: "0 -4px 18px rgba(15, 23, 42, 0.07)" }}
      >
        {tabs.map((t) => {
          const active = tab === t.key && itemId == null;
          return (
            <button
              key={t.key}
              onClick={() => {
                setItemId(null);
                setPlacesTarget(null);
                if (t.key !== "capture") setPreset(null);
                setTab(t.key);
              }}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-2xl py-2 text-sm transition-colors ${
                active
                  ? "bg-vault-50 font-bold text-vault-800 dark:bg-sky-500/15 dark:text-sky-300"
                  : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              <span className="text-xl leading-none">{t.icon}</span>
              {t.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
