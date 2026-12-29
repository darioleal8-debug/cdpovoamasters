"use client";

import type { LiveLayout, LivePrefs } from "@/hooks/use-live-prefs";
import { SANS } from "./tokens";

const MODES: { id: LiveLayout; label: string }[] = [
  { id: "a", label: "Jogador → ação" },
  { id: "b", label: "Ação → jogador" },
  { id: "c", label: "Folha de jogo" },
];

interface LivePrefsBarProps {
  prefs: LivePrefs;
  onSetLayout: (l: LiveLayout) => void;
  onSetDark: (d: boolean) => void;
  onToggleFullscreen: () => void;
  onOpenSummary: () => void;
  onOpenShare: () => void;
  onOpenHistory?: () => void;
  onOpenTutorial?: () => void;
  /** Sai do marcador (o marcador ocupa o ecrã todo, sem o menu da app). */
  onExit?: () => void;
}

export function LivePrefsBar({ prefs, onSetLayout, onSetDark, onToggleFullscreen, onOpenSummary, onOpenShare, onOpenHistory, onOpenTutorial, onExit }: LivePrefsBarProps) {
  // Uma só linha, sem quebrar: cada píxel de altura conta para o painel de ações caber sem scroll.
  const groupStyle: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 2, flexShrink: 0,
    background: "oklch(0.94 0.006 250)", borderRadius: 11, padding: 3,
  };
  const btnBase: React.CSSProperties = {
    fontFamily: SANS, fontSize: 12, fontWeight: 700,
    border: "none", cursor: "pointer", borderRadius: 9,
    padding: "0 11px", minHeight: 44, transition: "all 0.12s",
    letterSpacing: "0.01em", whiteSpace: "nowrap", flexShrink: 0,
  };
  const activeBtn: React.CSSProperties = {
    ...btnBase, minHeight: 38, background: "oklch(0.22 0.02 250)", color: "white",
  };
  const inactiveBtn: React.CSSProperties = {
    ...btnBase, minHeight: 38, background: "transparent", color: "oklch(0.4 0.02 250)",
  };
  const outlineBtn: React.CSSProperties = {
    ...btnBase, background: "oklch(1 0 0)", border: "1px solid oklch(0.8 0.01 250)",
    color: "oklch(0.3 0.02 250)",
  };
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 8,
      padding: "6px 12px",
      background: "oklch(0.98 0.004 250)",
      borderBottom: "1px solid oklch(0.9 0.006 250)",
      fontFamily: SANS,
      flexWrap: "nowrap", overflowX: "auto", flexShrink: 0,
    }}>
      {onExit && (
        <button onClick={onExit} title="Voltar ao jogo na app" style={outlineBtn}>
          ← Sair
        </button>
      )}

      {/* Modo de registo */}
      <div style={groupStyle} role="group" aria-label="Modo de registo">
        {MODES.map((m) => (
          <button key={m.id} onClick={() => onSetLayout(m.id)} aria-pressed={prefs.layout === m.id}
            style={prefs.layout === m.id ? activeBtn : inactiveBtn}>
            {m.label}
          </button>
        ))}
      </div>

      <div style={{ flex: 1 }} />

      <button onClick={() => onSetDark(!prefs.dark)} style={outlineBtn}
        title={prefs.dark ? "Passar ao tema claro" : "Passar ao tema escuro"}>
        {prefs.dark ? "☀ Claro" : "☾ Escuro"}
      </button>

      {onOpenTutorial && (
        <button onClick={onOpenTutorial} title="Tutorial: como usar o live e tirar dúvidas" style={outlineBtn}>
          ❓ Ajuda
        </button>
      )}

      {onOpenHistory && (
        <button onClick={onOpenHistory} title="Todas as jogadas · filtrar por período · anular qualquer jogada" style={outlineBtn}>
          ↶ Histórico
        </button>
      )}
      <button onClick={onOpenSummary} title="Resumo estatístico, mapa de lançamentos e análise por IA" style={outlineBtn}>
        ▤ Resumo
      </button>
      <button onClick={onOpenShare} title="Exportar o resultado"
        style={{ ...btnBase, background: "oklch(0.33 0.1 145)", color: "oklch(0.9 0.12 145)" }}>
        ↗ Exportar
      </button>
      <button onClick={onToggleFullscreen} title="Ecrã cheio"
        style={{ ...btnBase, background: "oklch(0.22 0.02 250)", color: "white" }}>
        ⤢ Ecrã cheio
      </button>
    </div>
  );
}
