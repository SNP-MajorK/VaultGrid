import { useEffect, useState } from "react";
import type { LocationTree } from "../types";

interface PlaceChoice {
  kind: "location" | "slot" | "furniture";
  id: number;
  label: string;
}

const LS_KEY = "vaultgrid_last_place";

export default function HybridPlacePicker({
  tree,
  onSelect,
  onClose,
}: {
  tree: LocationTree[] | null;
  refreshTree?: () => void;
  onSelect: (p: PlaceChoice) => void;
  onClose: () => void;
}) {
  const [recent, setRecent] = useState<PlaceChoice[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<PlaceChoice[]>([]);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  // Zuletzt verwendete Orte laden
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setRecent(Array.isArray(parsed) ? parsed : [parsed]);
      }
    } catch {
      /* egal */
    }
  }, []);

  // Suche
  useEffect(() => {
    if (searchQuery.trim().length < 2 || !tree) {
      setSearchResults([]);
      return;
    }
    const q = searchQuery.toLowerCase();
    const results: PlaceChoice[] = [];

    function walkTree(nodes: LocationTree[], path: string[]) {
      for (const node of nodes) {
        const currentPath = [...path, node.name];
        const label = currentPath.join(" > ");
        
        if (node.name.toLowerCase().includes(q)) {
          results.push({ kind: "location", id: node.id, label });
        }
        
        walkTree(node.children, currentPath);
      }
    }

    walkTree(tree, []);
    setSearchResults(results.slice(0, 8));
  }, [searchQuery, tree]);

  const toggleNode = (key: string) => {
    setExpandedNodes((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectPlace = (place: PlaceChoice) => {
    // In "zuletzt verwendet" aufnehmen (max. 5)
    const updated = [place, ...recent.filter((r) => r.id !== place.id || r.kind !== place.kind)].slice(0, 5);
    setRecent(updated);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(updated));
    } catch {
      /* egal */
    }
    onSelect(place);
  };

  const renderTree = (nodes: LocationTree[], path: string[] = [], depth = 0) => {
    return nodes.map((node) => {
      const key = `${node.id}-${path.join("/")}`;
      const currentPath = [...path, node.name];
      const isExpanded = expandedNodes.has(key);
      const hasChildren = node.children.length > 0;

      return (
        <div key={node.id} style={{ marginLeft: depth * 16 }}>
          <div className="flex items-center gap-2 py-2">
            {hasChildren && (
              <button
                onClick={() => toggleNode(key)}
                className="w-5 h-5 flex items-center justify-center text-slate-500 hover:text-slate-700"
              >
                {isExpanded ? "▼" : "▶"}
              </button>
            )}
            <button
              onClick={() => selectPlace({ kind: "location", id: node.id, label: currentPath.join(" > ") })}
              className="flex-1 text-left px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              📍 {node.name}
            </button>
          </div>
          {isExpanded && hasChildren && renderTree(node.children, currentPath, depth + 1)}
        </div>
      );
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full max-h-[85vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">📍 Wohin damit?</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-700 text-xl">
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Zone 1: Zuletzt verwendet */}
          {recent.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                🕒 Zuletzt verwendet
              </div>
              <div className="flex flex-wrap gap-2">
                {recent.map((place, idx) => (
                  <button
                    key={idx}
                    onClick={() => selectPlace(place)}
                    className="px-4 py-2 bg-slate-100 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-full text-sm hover:bg-indigo-100 hover:border-indigo-400 transition"
                  >
                    {place.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Zone 2: Suche */}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">🔍 Suche</div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="z. B. Regal, Keller, Fach…"
              className="w-full px-4 py-3 border-2 border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:border-indigo-500"
            />
            {searchResults.length > 0 && (
              <div className="mt-3 space-y-2">
                {searchResults.map((result, idx) => (
                  <button
                    key={idx}
                    onClick={() => selectPlace(result)}
                    className="w-full text-left px-4 py-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-indigo-50 hover:border-indigo-400 transition"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100">{result.label}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Zone 3: Baum */}
          {tree && tree.length > 0 && (
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">
                🌳 Oder durchstöbern
              </div>
              <div className="space-y-1">{renderTree(tree)}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}