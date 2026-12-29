/**
 * O lado (casa/fora) de um jogo vive no JSON de `events.description` (`is_home`),
 * escrito pelo importador do calendário. `game_sessions` não tem coluna para isso:
 * pedir `is_home_game` ao PostgREST faz falhar a query inteira e deixava a página
 * pública da equipa e a página inicial com 0 vitórias e 0 derrotas.
 */
export function isHomeFromDescription(description: string | null | undefined): boolean | null {
  if (!description) return null;
  try {
    const d = JSON.parse(description) as { is_home?: unknown };
    return typeof d.is_home === "boolean" ? d.is_home : null;
  } catch {
    return null;
  }
}
