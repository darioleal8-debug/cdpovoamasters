// Substituto vazio do pacote "server-only" nos testes: o Next resolve-o sozinho no build,
// mas o Vitest não, e o import falhava (match-docs.test.ts vermelho no CI desde 28/11).
export {};
