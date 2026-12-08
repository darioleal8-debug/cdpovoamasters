"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";

const HOME = "/liga-inatel";

// Destino quando não há página anterior dentro da liga (link partilhado,
// notificação, app instalada acabada de abrir).
function parentOf(pathname: string, hasQuery: boolean): string {
  if (pathname.startsWith(`${HOME}/noticias/`)) return `${HOME}/noticias`;
  if (pathname.startsWith(`${HOME}/equipas/`)) return `${HOME}/equipas`;
  if (pathname.startsWith(`${HOME}/jogo/`)) return `${HOME}/calendario`;
  if (pathname.startsWith(`${HOME}/resultados/`)) return `${HOME}/resultados`;
  if (pathname.startsWith(`${HOME}/boletim/`) || pathname === `${HOME}/conta`) return `${HOME}/equipa`;
  if (pathname === `${HOME}/equipa` && hasQuery) return `${HOME}/equipa`;
  if (pathname === `${HOME}/redefinir-password`) return `${HOME}/equipa/login`;
  return HOME;
}

function BackButton() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const router = useRouter();
  const trail = useRef<string[]>([]);

  // O layout mantém-se montado entre páginas: guarda o percurso feito dentro da liga.
  useEffect(() => {
    const url = query ? `${pathname}?${query}` : pathname;
    const t = trail.current;
    if (t[t.length - 1] === url) return;
    if (t[t.length - 2] === url) t.pop();
    else t.push(url);
  }, [pathname, query]);

  if (pathname === HOME) return null;

  return (
    <button
      type="button"
      className="liga-back"
      aria-label="Voltar à página anterior"
      onClick={() => {
        if (trail.current.length > 1) router.back();
        else router.push(parentOf(pathname, query !== ""));
      }}
    >
      <ChevronLeft size={18} aria-hidden />
      Voltar
    </button>
  );
}

export function LigaBackButton() {
  return (
    <Suspense fallback={null}>
      <BackButton />
    </Suspense>
  );
}
