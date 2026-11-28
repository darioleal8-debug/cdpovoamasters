/**
 * Distribuição do tempo de jogo "em falta".
 *
 * Quando o marcador não usa o relógio (ou só o usa em parte), os stints em campo não somam o
 * tempo real do período. Este módulo reparte a diferença pelos jogadores que participaram,
 * ponderando pelas ações de jogo: quem tem mais ações, em princípio, jogou mais minutos.
 *
 * Regras:
 *  - Um período tem `slots` (5) jogadores em campo durante `durationSecs`, logo o total do
 *    período é slots × durationSecs (ou n × durationSecs se houver menos de `slots` participantes).
 *  - O tempo já medido pelos stints nunca é reduzido.
 *  - Nenhum jogador passa de `durationSecs` por período.
 *  - O peso de cada jogador é (ações + 1): quem esteve em campo mas não tem ações também recebe tempo.
 *  - O resultado é em segundos inteiros e soma exatamente o tempo em falta (quando cabe nos limites).
 */

export interface MinutesParticipant {
  id: string;
  /** Segundos já medidos pelos stints neste período. */
  trackedSecs: number;
  /** Ações de jogo do jogador (ver countActions) usadas como peso. */
  actions: number;
}

export const SLOTS_ON_COURT = 5;
export const REGULATION_PERIODS = 4;

/** Eventos que não são ações de jogo do jogador (gestão do jogo). */
const NON_ACTION_EVENTS = new Set([
  "substitution_in", "substitution_out", "timeout", "period_start", "period_end", "game_start", "game_end",
]);

export interface PlayForCount {
  period: number;
  event_type: string;
  player_id: string | null;
  secondary_player_id?: string | null;
  is_home_team?: boolean | null;
}

/**
 * Ações por jogador (da nossa equipa). Conta a ação do próprio e, nos cestos, a assistência
 * registada em secondary_player_id. Se `period` for dado, só conta esse período.
 */
export function countActions(plays: PlayForCount[], period?: number): Map<string, number> {
  const out = new Map<string, number>();
  const bump = (id: string | null | undefined) => {
    if (id) out.set(id, (out.get(id) ?? 0) + 1);
  };
  for (const p of plays) {
    if (period !== undefined && p.period !== period) continue;
    if (p.is_home_team === false) continue;
    if (NON_ACTION_EVENTS.has(p.event_type)) continue;
    bump(p.player_id);
    if (p.secondary_player_id && p.event_type.endsWith("_made")) bump(p.secondary_player_id);
  }
  return out;
}

/**
 * Segundos a acrescentar a cada participante (inteiros, ≥ 0).
 * Devolve um mapa vazio de acréscimos (todos 0) quando o período já está completo.
 */
export function distributeMissingSecs(opts: {
  durationSecs: number;
  slots?: number;
  participants: MinutesParticipant[];
}): Map<string, number> {
  const { durationSecs, participants } = opts;
  const slots = opts.slots ?? SLOTS_ON_COURT;
  const extra = new Map<string, number>(participants.map((p) => [p.id, 0]));
  const n = participants.length;
  if (n === 0 || durationSecs <= 0) return extra;

  const tracked = participants.map((p) => Math.min(durationSecs, Math.max(0, p.trackedSecs)));
  const target = Math.min(slots, n) * durationSecs;
  const missing = Math.round(target - tracked.reduce((a, b) => a + b, 0));
  if (missing <= 0) return extra;

  const cap = tracked.map((t) => durationSecs - t);
  const weight = participants.map((p) => Math.max(0, p.actions) + 1);
  const alloc = new Array<number>(n).fill(0);

  // Water-filling: reparte proporcionalmente ao peso; quem atinge o limite fica fixo e o resto
  // é redistribuído pelos outros.
  let remaining = missing;
  let active = participants.map((_, i) => i).filter((i) => cap[i] > 0);
  while (remaining > 1e-9 && active.length > 0) {
    const totalW = active.reduce((a, i) => a + weight[i], 0);
    const capped = active.filter((i) => (remaining * weight[i]) / totalW >= cap[i] - alloc[i]);
    if (capped.length === 0) {
      for (const i of active) alloc[i] += (remaining * weight[i]) / totalW;
      remaining = 0;
      break;
    }
    for (const i of capped) {
      remaining -= cap[i] - alloc[i];
      alloc[i] = cap[i];
    }
    active = active.filter((i) => !capped.includes(i));
  }

  // Arredondamento: parte inteira + restantes segundos pelos maiores restos, respeitando limites.
  const base = alloc.map((a, i) => Math.min(cap[i], Math.floor(a + 1e-9)));
  let left = Math.min(missing, cap.reduce((a, b) => a + b, 0)) - base.reduce((a, b) => a + b, 0);
  const order = alloc
    .map((a, i) => ({ i, rem: a - Math.floor(a + 1e-9) }))
    .sort((x, y) => y.rem - x.rem || weight[y.i] - weight[x.i] || x.i - y.i);
  while (left > 0) {
    let gave = false;
    for (const { i } of order) {
      if (left <= 0) break;
      if (base[i] < cap[i]) { base[i] += 1; left -= 1; gave = true; }
    }
    if (!gave) break;
  }

  participants.forEach((p, i) => extra.set(p.id, base[i]));
  return extra;
}
