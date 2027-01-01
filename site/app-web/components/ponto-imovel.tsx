"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import "leaflet/dist/leaflet.css";
import { montarFundos } from "@/lib/mapa/fundos";
import { CENTRO_PORTO_VELHO } from "@/components/mapa-imoveis";
import { salvarPontoAction, removerPontoAction, buscarPontoPelaInscricaoAction, enderecoProximoAction } from "@/app/imoveis/localizacao-actions";

type Marcado = { latitude: number; longitude: number };

// Na ficha do imóvel: mostra o ponto e deixa marcar ou corrigir clicando no mapa.
export function PontoImovel({
  imovelId,
  latitude,
  longitude,
  origem,
  podeEditar
}: {
  imovelId: string;
  latitude: number | null;
  longitude: number | null;
  origem: string | null;
  podeEditar: boolean;
}) {
  const router = useRouter();
  const alvo = useRef<HTMLDivElement>(null);
  const [novo, setNovo] = useState<Marcado | null>(null);
  const [mensagem, setMensagem] = useState("");
  const [proximo, setProximo] = useState("");
  const [rodando, iniciar] = useTransition();
  const temPonto = latitude != null && longitude != null;

  useEffect(() => {
    let vivo = true;
    let mapa: import("leaflet").Map | null = null;
    let tamanho: ResizeObserver | null = null;
    (async () => {
      const modulo = await import("leaflet");
      const L = ((modulo as unknown as { default?: typeof modulo }).default ?? modulo) as typeof modulo;
      if (!vivo || !alvo.current) return;
      const aqui: [number, number] = temPonto ? [latitude, longitude] : CENTRO_PORTO_VELHO;
      mapa = L.map(alvo.current, { maxZoom: 21 }).setView(aqui, temPonto ? 17 : 12);
      const icone = L.divIcon({
        className: "",
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: '<span style="display:block;width:22px;height:22px;border-radius:50%;border:3px solid #fff;box-shadow:0 0 5px rgba(0,0,0,.6);background:#c0202a"></span>'
      });
      let marcador = temPonto ? L.marker(aqui, { icon: icone }).addTo(mapa) : null;
      if (podeEditar) {
        mapa.on("click", (e: import("leaflet").LeafletMouseEvent) => {
          if (marcador) marcador.setLatLng(e.latlng);
          else marcador = L.marker(e.latlng, { icon: icone }).addTo(mapa!);
          setNovo({ latitude: e.latlng.lat, longitude: e.latlng.lng });
          setMensagem("");
          setProximo("");
          enderecoProximoAction(e.latlng.lat, e.latlng.lng)
            .then((t) => vivo && setProximo(t ?? ""))
            .catch(() => {});
        });
      }
      // dentro de uma aba fechada o mapa nasce sem tamanho: recalcula quando aparece
      let escondido = alvo.current.clientWidth === 0;
      tamanho = new ResizeObserver(() => {
        if (!mapa || !alvo.current?.clientWidth) return;
        mapa.invalidateSize();
        if (escondido) mapa.setView(aqui, temPonto ? 17 : 12);
        escondido = false;
      });
      tamanho.observe(alvo.current);
      await montarFundos(L, mapa, () => vivo);
    })();
    return () => {
      vivo = false;
      tamanho?.disconnect();
      mapa?.remove();
    };
  }, [latitude, longitude, temPonto, podeEditar]);

  const rodar = (acao: () => Promise<{ mensagem: string }>) =>
    iniciar(async () => {
      const r = await acao();
      setMensagem(r.mensagem);
      setNovo(null);
      setProximo("");
      router.refresh();
    });

  const botao = "text-xs rounded-lg px-3 py-1.5 font-semibold border disabled:opacity-50";

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5">
      <div className="text-sm font-bold text-gray-800">Localização no mapa</div>
      <p className="text-[11px] text-gray-500 mb-2">
        {!temPonto
          ? origem === "nao_encontrado"
            ? "Não achei pela inscrição nem pelo endereço."
            : "Este imóvel ainda não está no mapa."
          : origem === "manual"
            ? "Ponto marcado à mão."
            : origem === "ibge"
              ? "Ponto pela rua e número (IBGE, Censo 2022)."
              : origem === "ibge_aproximado"
                ? "Ponto APROXIMADO, por um número vizinho (IBGE, Censo 2022). Confira."
                : "Ponto calculado pelo lote da Prefeitura (inscrição municipal)."}
        {podeEditar && " Clique no mapa para marcar ou corrigir."}
      </p>
      <div ref={alvo} className="relative z-0 h-64 w-full rounded-lg border border-gray-200 overflow-hidden" />
      {proximo && <p className="text-[11px] text-gray-600 mt-2">Endereço mais próximo do pino (IBGE): <strong>{proximo}</strong></p>}
      {podeEditar && (
        <div className="flex items-center gap-2 flex-wrap mt-2">
          {novo && (
            <button type="button" disabled={rodando} onClick={() => rodar(() => salvarPontoAction(imovelId, novo.latitude, novo.longitude))} className={`${botao} bg-primary text-white border-primary`}>
              Salvar ponto
            </button>
          )}
          <button type="button" disabled={rodando} onClick={() => rodar(() => buscarPontoPelaInscricaoAction(imovelId))} className={`${botao} bg-white text-gray-700 border-gray-300`}>
            Buscar ponto
          </button>
          {temPonto && (
            <button type="button" disabled={rodando} onClick={() => rodar(() => removerPontoAction(imovelId))} className={`${botao} bg-white text-gray-500 border-gray-300`}>
              Tirar do mapa
            </button>
          )}
          {mensagem && <span className="text-[11px] text-gray-600">{mensagem}</span>}
        </div>
      )}
    </div>
  );
}
