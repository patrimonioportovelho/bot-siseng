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

// Anúncios de mercado capturados para os estudos (banco de amostras).
export type AnuncioDoMapa = {
  id: string;
  latitude: number;
  longitude: number;
  endereco: string;
  tipo: string | null;
  valor: number;
  vendido: boolean;
  areaConstruida: number | null;
  areaTotal: number | null;
  dormitorios: number | null;
  banheiros: number | null;
  vagas: number | null;
  anunciadoPor: string | null;
  quando: string; // já formatado, com "anunciado em" ou "capturado em"
  url: string | null;
  fotoUrl: string | null;
  aproximado: boolean;
};

const COR_ANUNCIADO = "#0f8a52";
const COR_VENDIDO = "#7c3aed";
const COR_DA_CASA = "#04075c";
const COR_EXTERNO = "#c97a1a";

// losango, para não confundir com as bolinhas dos nossos imóveis
const losango = (cor: string, texto = "") =>
  `<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;transform:rotate(45deg);background:${cor};border:2px solid #fff;box-shadow:0 0 4px rgba(0,0,0,.5);box-sizing:border-box;border-radius:3px"><span style="transform:rotate(-45deg);color:#fff;font:700 11px Arial,sans-serif">${texto}</span></span>`;

function balaoDoAnuncio(a: AnuncioDoMapa): HTMLElement {
  const caixa = document.createElement("div");
  caixa.style.width = "220px";
  const linha = (texto: string, estilo = "") => {
    if (!texto) return;
    const d = document.createElement("div");
    d.textContent = texto;
    d.style.cssText = estilo;
    caixa.appendChild(d);
  };
  if (a.fotoUrl) {
    const img = document.createElement("img");
    img.src = a.fotoUrl;
    img.alt = "";
    img.style.cssText = "width:100%;height:120px;object-fit:cover;border-radius:6px;margin-bottom:6px";
    caixa.appendChild(img);
  }
  const area = a.areaConstruida || a.areaTotal;
  const m2 = (v: number) => `${v.toLocaleString("pt-BR")} m²`;
  linha(a.endereco, "font-weight:600;margin-bottom:4px");
  linha([a.tipo, a.vendido ? "Vendido" : "Anunciado"].filter(Boolean).join(" · "), `color:${a.vendido ? COR_VENDIDO : COR_ANUNCIADO};font-weight:600`);
  linha(formatMoeda(a.valor), "font-size:15px;font-weight:700");
  if (area) linha(`${formatMoeda(a.valor / area)} por m² (${a.areaConstruida ? "construída" : "total"})`);
  linha([a.areaConstruida ? `${m2(a.areaConstruida)} construídos` : null, a.areaTotal ? `${m2(a.areaTotal)} totais` : null].filter(Boolean).join(" · "));
  linha([a.dormitorios ? `${a.dormitorios} dorm.` : null, a.banheiros ? `${a.banheiros} banh.` : null, a.vagas ? `${a.vagas} vaga(s)` : null].filter(Boolean).join(" · "));
  linha([a.anunciadoPor, a.quando].filter(Boolean).join(" · "), "color:#6b7280;margin-top:4px");
  if (a.aproximado) linha("Posição aproximada", "color:#b45309");
  if (a.url && /^https?:\/\//i.test(a.url)) {
    const link = document.createElement("a");
    link.href = a.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Ver anúncio";
    link.style.cssText = "display:inline-block;margin-top:6px;font-weight:600";
    caixa.appendChild(link);
  }
  return caixa;
}

const Bolinha = ({ cor, vazada }: { cor: string; vazada?: boolean }) => (
  <span className="inline-block w-2.5 h-2.5 rounded-full align-middle mr-1" style={vazada ? { border: `3px solid ${cor}`, background: "#fff" } : { background: cor }} />
);
const Losango = ({ cor }: { cor: string }) => <span className="inline-block w-2.5 h-2.5 rotate-45 align-middle mr-1.5" style={{ background: cor }} />;

export function MapaImoveis({ pontos, anuncios }: { pontos: PontoDoMapa[]; anuncios: AnuncioDoMapa[] }) {
  const alvo = useRef<HTMLDivElement>(null);
  const camadas = useRef<{ mapa: import("leaflet").Map; imoveis: import("leaflet").Layer; anuncios: import("leaflet").Layer } | null>(null);
  const [ver, setVer] = useState({ imoveis: true, anuncios: true });
  const [pronto, setPronto] = useState(0);

  // liga e desliga cada camada sem remontar o mapa
  useEffect(() => {
    const c = camadas.current;
    if (!c) return;
    for (const nome of ["imoveis", "anuncios"] as const) {
      if (ver[nome]) c.mapa.addLayer(c[nome]);
      else c.mapa.removeLayer(c[nome]);
    }
  }, [ver, pronto]);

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
        const cor = p.externo ? COR_EXTERNO : COR_DA_CASA;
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
      const doMercado = new MarkerClusterGroup({
        maxClusterRadius: 45,
        iconCreateFunction: (c: { getChildCount: () => number }) => L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: losango(COR_ANUNCIADO, String(c.getChildCount())) }) as never
      });
      for (const a of anuncios) {
        const icone = L.divIcon({ className: "", iconSize: [16, 16], iconAnchor: [8, 8], html: losango(a.vendido ? COR_VENDIDO : COR_ANUNCIADO) });
        doMercado.addLayer(L.marker([a.latitude, a.longitude], { icon: icone, title: a.endereco }).bindPopup(() => balaoDoAnuncio(a)) as never);
      }
      camadas.current = { mapa, imoveis: grupo as unknown as import("leaflet").Layer, anuncios: doMercado as unknown as import("leaflet").Layer };
      setPronto((n) => n + 1);
      const todos = [...pontos, ...anuncios].map((p) => [p.latitude, p.longitude] as [number, number]);
      if (todos.length) mapa.fitBounds(L.latLngBounds(todos).pad(0.1), { maxZoom: 16 });
      await montarFundos(L, mapa, () => vivo);
    })();
    return () => {
      vivo = false;
      camadas.current = null;
      mapa?.remove();
    };
  }, [pontos, anuncios]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-x-6 gap-y-1 flex-wrap text-[11px] text-gray-600 bg-white border border-gray-200 rounded-xl px-3 py-2">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={ver.imoveis} onChange={(e) => setVer((v) => ({ ...v, imoveis: e.target.checked }))} />
          <span className="font-semibold text-gray-800">Nossos imóveis ({pontos.length})</span>
          <span>
            <Bolinha cor={COR_DA_CASA} />da casa
          </span>
          <span>
            <Bolinha cor={COR_EXTERNO} />externo
          </span>
          <span>
            <Bolinha cor={COR_DA_CASA} vazada />aproximado
          </span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={ver.anuncios} onChange={(e) => setVer((v) => ({ ...v, anuncios: e.target.checked }))} />
          <span className="font-semibold text-gray-800">Anúncios de mercado ({anuncios.length})</span>
          <span>
            <Losango cor={COR_ANUNCIADO} />anunciado
          </span>
          <span>
            <Losango cor={COR_VENDIDO} />vendido
          </span>
        </label>
      </div>
      <div ref={alvo} className="relative z-0 h-[70vh] min-h-[360px] w-full rounded-xl border border-gray-200 overflow-hidden" />
    </div>
  );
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
