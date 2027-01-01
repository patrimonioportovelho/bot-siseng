"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.Default.css";
import { formatMoeda } from "@/lib/format";
import { montarFundos } from "@/lib/mapa/fundos";
import { localizarPendentesAction } from "@/app/imoveis/localizacao-actions";

export const CENTRO_PORTO_VELHO: [number, number] = [-8.7619, -63.9039];

export type PontoDoMapa = {
  id: string;
  latitude: number;
  longitude: number;
  titulo: string;
  tipo: string | null;
  valorVenda: number | null;
  valorAvaliacao: number | null;
  corretor: string | null;
  externo: boolean;
  aproximado: boolean;
  contrato: string | null;
};

// Texto sempre por textContent: endereço e nomes vêm de digitação.
function balao(p: PontoDoMapa): HTMLElement {
  const caixa = document.createElement("div");
  caixa.style.minWidth = "190px";
  const linha = (texto: string, estilo = "") => {
    const d = document.createElement("div");
    d.textContent = texto;
    d.style.cssText = estilo;
    caixa.appendChild(d);
  };
  linha(p.titulo, "font-weight:600;margin-bottom:4px");
  linha([p.tipo, p.externo ? "Externo" : null, p.corretor ?? "sem corretor"].filter(Boolean).join(" · "), "color:#6b7280;margin-bottom:4px");
  linha(`Venda: ${p.valorVenda ? formatMoeda(p.valorVenda) : "—"}`);
  if (p.valorAvaliacao) linha(`Avaliação: ${formatMoeda(p.valorAvaliacao)}`);
  if (p.contrato) linha(p.contrato === "Com Representação" ? "Com exclusividade" : "Sem exclusividade");
  if (p.aproximado) linha("Ponto aproximado", "color:#b45309");
  const link = document.createElement("a");
  link.href = `/imoveis/${p.id}`;
  link.textContent = "Abrir cadastro";
  link.style.cssText = "display:inline-block;margin-top:6px;font-weight:600";
  caixa.appendChild(link);
  return caixa;
}

export function MapaImoveis({ pontos }: { pontos: PontoDoMapa[] }) {
  const alvo = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    let mapa: import("leaflet").Map | null = null;
    (async () => {
      const modulo = await import("leaflet");
      const L = ((modulo as unknown as { default?: typeof modulo }).default ?? modulo) as typeof modulo;
      const { MarkerClusterGroup } = await import("leaflet.markercluster");
      if (!vivo || !alvo.current) return;
      mapa = L.map(alvo.current, { maxZoom: 21 }).setView(CENTRO_PORTO_VELHO, 12);
      const grupo = new MarkerClusterGroup({ maxClusterRadius: 45 });
      for (const p of pontos) {
        const cor = p.externo ? "#c97a1a" : "#04075c";
        // aproximado: bolinha vazada, para ninguém tomar como o lugar exato
        const icone = L.divIcon({
          className: "",
          iconSize: [18, 18],
          iconAnchor: [9, 9],
          html: `<span style="display:block;width:18px;height:18px;border-radius:50%;border:${p.aproximado ? `4px solid ${cor}` : "2px solid #fff"};box-shadow:0 0 4px rgba(0,0,0,.5);background:${p.aproximado ? "#fff" : cor};box-sizing:border-box"></span>`
        });
        grupo.addLayer(L.marker([p.latitude, p.longitude], { icon: icone, title: p.titulo }).bindPopup(() => balao(p)) as never);
      }
      // os tipos do markercluster 2.0 são os do Leaflet 2; em execução ele funciona com o 1.9
      mapa.addLayer(grupo as unknown as import("leaflet").Layer);
      if (pontos.length) mapa.fitBounds(L.latLngBounds(pontos.map((p) => [p.latitude, p.longitude])).pad(0.1), { maxZoom: 16 });
      await montarFundos(L, mapa, () => vivo);
    })();
    return () => {
      vivo = false;
      mapa?.remove();
    };
  }, [pontos]);

  return <div ref={alvo} className="relative z-0 h-[70vh] min-h-[360px] w-full rounded-xl border border-gray-200 overflow-hidden" />;
}

export function BotaoLocalizarPendentes({ quantidade }: { quantidade: number }) {
  const router = useRouter();
  const [rodando, iniciar] = useTransition();
  const [mensagem, setMensagem] = useState("");
  return (
    <span className="inline-flex items-center gap-2 flex-wrap">
      {quantidade > 0 && (
        <button
          type="button"
          disabled={rodando}
          onClick={() =>
            iniciar(async () => {
              const r = await localizarPendentesAction();
              setMensagem(r.mensagem);
              router.refresh();
            })
          }
          className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50"
        >
          {rodando ? "Buscando..." : `Buscar pontos que faltam (${quantidade})`}
        </button>
      )}
      {mensagem && <span className="text-[11px] text-gray-500">{mensagem}</span>}
    </span>
  );
}
