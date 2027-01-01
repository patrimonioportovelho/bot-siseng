"use client";

import { useState } from "react";
import Link from "next/link";
import { SITUACOES, type SituacaoId } from "@/lib/imoveis/situacao";
import { formatMoeda } from "@/lib/format";
import { SELO_NOVO_CLASSES } from "@/lib/novo";

export type CardImovel = {
  id: string;
  // a situação é a coluna do quadro
  coluna: SituacaoId;
  codigo: string;
  endereco: string;
  bairro: string | null;
  tipo: string | null;
  proprietario: string | null;
  outrosProprietarios: number;
  corretor: string | null;
  valor: number | null;
  anuncioId: string | null;
  exclusivo: boolean;
  externo: boolean;
  novo: boolean;
};

// centenas de etiquetas por coluna deixam a tela pesada: mostra em blocos
const BLOCO = 40;
const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const botao = (ligado: boolean) =>
  `text-xs rounded-lg px-3 py-1.5 font-semibold border whitespace-nowrap ${ligado ? "bg-gray-800 text-white border-gray-800" : "bg-white border-gray-300 text-gray-600"}`;

export function ImoveisQuadro({ cards, buscaInicial = "", externosInicial = false }: { cards: CardImovel[]; buscaInicial?: string; externosInicial?: boolean }) {
  const [busca, setBusca] = useState(buscaInicial);
  const [soExternos, setSoExternos] = useState(externosInicial);
  const [soExclusivos, setSoExclusivos] = useState(false);
  const [limites, setLimites] = useState<Record<string, number>>({});

  const termo = semAcento(busca.trim());
  const visiveis = cards.filter(
    (c) =>
      (!soExternos || c.externo) &&
      (!soExclusivos || c.exclusivo) &&
      (!termo || semAcento(`${c.codigo} ${c.anuncioId ?? ""} ${c.endereco} ${c.bairro ?? ""} ${c.proprietario ?? ""} ${c.corretor ?? ""}`).includes(termo))
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2 flex-wrap items-center">
        <input
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por endereço, bairro, cliente, corretor ou Id do anúncio..."
          className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full max-w-sm outline-none focus:border-primary bg-white"
        />
        <button type="button" aria-pressed={soExclusivos} onClick={() => setSoExclusivos(!soExclusivos)} className={botao(soExclusivos)}>
          {soExclusivos ? "✓ " : ""}Com exclusividade
        </button>
        <button type="button" aria-pressed={soExternos} onClick={() => setSoExternos(!soExternos)} title="Imóveis de fora, que entraram por propostas" className={botao(soExternos)}>
          {soExternos ? "✓ " : ""}Externos
        </button>
        <span className="text-[11px] text-gray-500">{visiveis.length} de {cards.length}</span>
      </div>

      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {SITUACOES.map((coluna) => {
          const daColuna = visiveis.filter((c) => c.coluna === coluna.id);
          const limite = limites[coluna.id] ?? BLOCO;
          return (
            <div key={coluna.id} className="md:flex-1 md:min-w-[15rem] rounded-xl border p-2 flex flex-col gap-2 bg-gray-50 border-gray-200">
              <div className={`flex items-center justify-between px-2 py-1 rounded-lg border text-xs font-bold ${coluna.tom}`}>
                <span>{coluna.label}</span>
                <span className="text-[11px]">{daColuna.length}</span>
              </div>
              <div className="flex flex-col gap-2 md:max-h-[68vh] md:overflow-y-auto">
                {daColuna.slice(0, limite).map((c) => (
                  <Link
                    key={c.id}
                    href={`/imoveis/${c.id}`}
                    prefetch={false}
                    className="bg-white border border-gray-200 rounded-lg p-3 flex flex-col gap-1.5 hover:border-primary/40 hover:shadow-sm transition-shadow"
                  >
                    <div className="flex items-center gap-1.5 text-[10px] text-gray-400 flex-wrap">
                      {c.novo && <span className={SELO_NOVO_CLASSES}>Novo</span>}
                      {c.externo && <span className="font-semibold rounded-full border border-amber-300 bg-amber-50 text-amber-700 px-1.5">Externo</span>}
                      {c.exclusivo && <span className="font-semibold rounded-full border border-primary/30 bg-primary/10 text-primary px-1.5">Exclusivo</span>}
                      <span className="truncate">{c.codigo}</span>
                    </div>
                    <div className="text-xs font-semibold text-gray-800 leading-snug line-clamp-2">{c.endereco}</div>
                    {c.tipo && <div className="text-[11px] text-gray-500 truncate">{c.tipo}</div>}
                    {c.proprietario && (
                      <div className="text-[11px] text-gray-500 truncate">
                        Proprietário: {c.proprietario}
                        {c.outrosProprietarios > 0 && ` +${c.outrosProprietarios}`}
                      </div>
                    )}
                    {c.corretor && <div className="text-[11px] text-gray-500 truncate">Corretor: {c.corretor}</div>}
                    {c.valor !== null && <div className="text-[11px] font-medium text-gray-700">{formatMoeda(c.valor)}</div>}
                  </Link>
                ))}
                {daColuna.length > limite && (
                  <button type="button" onClick={() => setLimites({ ...limites, [coluna.id]: limite + BLOCO })} className="text-[11px] font-semibold text-primary py-2">
                    Mostrar mais ({daColuna.length - limite})
                  </button>
                )}
                {daColuna.length === 0 && <div className="text-[11px] text-gray-300 text-center py-4">Nenhum imóvel aqui.</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
