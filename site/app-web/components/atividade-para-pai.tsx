"use client";

import { useEffect } from "react";
import { EVENTOS_ATIVIDADE } from "@/lib/ponto/regras";

// Páginas abertas dentro do painel lateral (?embed=1) ficam num iframe: os cliques e teclas ali não chegam na janela
// de fora, e o controle de inatividade achava que a pessoa parou. Aqui o iframe avisa a janela de fora que houve uso.
export function AtividadeParaPai() {
  useEffect(() => {
    if (window.parent === window) return;
    let ultimo = 0;
    const avisar = () => {
      const agora = Date.now();
      if (agora - ultimo < 3000) return;
      ultimo = agora;
      try {
        window.parent.postMessage({ sis: "atividade" }, window.location.origin);
      } catch {
        // ignora
      }
    };
    EVENTOS_ATIVIDADE.forEach((e) => window.addEventListener(e, avisar, { passive: true, capture: true }));
    return () => EVENTOS_ATIVIDADE.forEach((e) => window.removeEventListener(e, avisar, { capture: true }));
  }, []);
  return null;
}
