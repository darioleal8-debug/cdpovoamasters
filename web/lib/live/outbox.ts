/**
 * Fila local das jogadas do marcador ao vivo (local-first).
 *
 * Cada toque entra primeiro nesta fila, guardada no localStorage do tablet, e o
 * marcador responde logo. Um processo em segundo plano envia as jogadas pela
 * ordem em que foram marcadas, uma de cada vez, através do RPC `record_play`.
 * O `p_client_id` de cada jogada é fixo desde o toque, e o servidor ignora um
 * client_id repetido (migração 103), por isso reenviar depois de uma falha de
 * rede nunca duplica a jogada.
 *
 * - Falha de rede: a jogada fica na fila e volta a ser tentada mais tarde.
 * - Erro do servidor (ex.: jogo já terminado): a jogada sai da fila e o erro é
 *   devolvido para ser mostrado; tentar outra vez daria o mesmo erro.
 *
 * Este ficheiro não toca no Supabase nem no React, para poder ser testado.
 */

export type RecordPlayArgs = {
  p_game_session_id: string;
  p_event_type: string;
  p_period: number;
  p_clock_time_secs: number;
  p_is_home_team: boolean;
  p_points_delta: number;
  p_player_id?: string | null;
  p_secondary_player_id?: string | null;
  p_game_clock: string;
  p_shot_x?: number | null;
  p_shot_y?: number | null;
  p_shot_zone?: string | null;
  p_description?: string | null;
  p_client_id: string;
};

export type OutboxItem = {
  args: RecordPlayArgs;
  /** Texto do aviso a mostrar quando a jogada for gravada (ou falhar). */
  label: string;
  /** Instante do toque, em ISO. Serve de created_at provisório. */
  queuedAt: string;
};

export type SendResult = { error: { message: string } | null };

export type FlushOutcome = {
  /** Jogadas que continuam por gravar (sem rede). */
  remaining: OutboxItem[];
  /** Quantas foram gravadas nesta volta. */
  saved: number;
  /** Jogadas recusadas pelo servidor, com a mensagem de erro. */
  rejected: { item: OutboxItem; message: string }[];
};

const KEY_PREFIX = "hh-live-outbox:";

/** Erros do fetch quando não há rede (Chrome, Firefox e Safari escrevem cada um à sua maneira). */
export function isNetworkError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed|the internet connection appears to be offline|err_internet_disconnected|timeout|timed out/i.test(message);
}

/**
 * Envia as jogadas pela ordem, uma de cada vez. Para à primeira falha de rede,
 * para não gravar uma jogada mais recente antes de uma mais antiga.
 */
export async function flushOutbox(
  items: OutboxItem[],
  send: (args: RecordPlayArgs) => Promise<SendResult>,
): Promise<FlushOutcome> {
  const remaining = [...items];
  const rejected: FlushOutcome["rejected"] = [];
  let saved = 0;
  while (remaining.length > 0) {
    const item = remaining[0];
    let result: SendResult;
    try {
      result = await send(item.args);
    } catch (e) {
      result = { error: { message: e instanceof Error ? e.message : String(e) } };
    }
    if (result.error && isNetworkError(result.error.message)) break;
    remaining.shift();
    if (result.error) rejected.push({ item, message: result.error.message });
    else saved++;
  }
  return { remaining, saved, rejected };
}

/** Pontos ainda por gravar, por equipa, para o marcador mostrar o resultado certo sem rede. */
export function pendingPoints(items: OutboxItem[]): { home: number; away: number } {
  let home = 0;
  let away = 0;
  for (const { args } of items) {
    if (args.p_is_home_team) home += args.p_points_delta;
    else away += args.p_points_delta;
  }
  return { home, away };
}

export function loadOutbox(sessionId: string): OutboxItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + sessionId);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OutboxItem[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(sessionId: string, items: OutboxItem[]): void {
  if (typeof window === "undefined") return;
  try {
    if (items.length === 0) window.localStorage.removeItem(KEY_PREFIX + sessionId);
    else window.localStorage.setItem(KEY_PREFIX + sessionId, JSON.stringify(items));
  } catch {
    // localStorage cheio ou bloqueado: a fila continua em memória.
  }
}

/** id provisório de uma jogada que ainda não chegou ao servidor. */
export const PENDING_PREFIX = "pending:";
export function isPendingPlayId(id: string): boolean {
  return id.startsWith(PENDING_PREFIX);
}
