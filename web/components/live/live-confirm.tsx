"use client";

import { MONO, SANS } from "./tokens";

/**
 * Confirmation prompt rendered inside the live screen itself. Unlike window.confirm() or a dialog
 * portalled to <body>, it stays visible when the live screen is in element full screen.
 */
export function LiveConfirm({
  open, title, message, confirmLabel, cancelLabel = "Cancelar", onConfirm, onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{
        position: "fixed", inset: 0, zIndex: 400, display: "flex", alignItems: "center", justifyContent: "center",
        background: "rgba(0,0,0,0.6)", fontFamily: SANS, padding: 16,
      }}
    >
      <div style={{
        width: "min(380px, 100%)", background: "var(--panel)", color: "var(--text)",
        border: "1px solid var(--line)", borderRadius: 16, padding: 18, display: "flex", flexDirection: "column", gap: 12,
      }}>
        <span style={{ fontSize: 15, fontWeight: 800 }}>{title}</span>
        <span style={{ fontSize: 13, color: "var(--muted)", lineHeight: 1.4 }}>{message}</span>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
          <button onClick={onCancel} style={{
            padding: "10px 16px", borderRadius: 10, border: "1px solid var(--line)", background: "var(--chip)",
            color: "var(--text)", fontFamily: SANS, fontSize: 13, fontWeight: 700, cursor: "pointer",
          }}>{cancelLabel}</button>
          <button onClick={onConfirm} style={{
            padding: "10px 16px", borderRadius: 10, border: "none", background: "var(--danger)",
            color: "white", fontFamily: MONO, fontSize: 13, fontWeight: 800, cursor: "pointer",
          }}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
