"use client";

import { useState } from "react";
import Link from "next/link";
import { DockArraste, useAutoRolagemArraste } from "@/components/dock-arraste";
import { useQuadroOtimista } from "@/components/use-quadro-otimista";
import { STATUS_ADM, TONE_STATUS_ADM, TONE_STATUS_ADM_PADRAO } from "@/lib/administracoes/opcoes";
import { formatMoeda } from "@/lib/format";
import { SELO_NOVO_CLASSES } from "@/lib/novo";

export type CardAdministracao = {
  id: string;
  // o status é a coluna do quadro
  coluna: string;
  codigo: string;
  endereco: string;
  proprietario: string | null;
  outrosProprietarios: number;
  corretor: string | null;
  valor: number | null;
  nova: boolean;
};

const COLUNAS = STATUS_ADM.map((s) => ({ id: s, label: s }));
const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// O mesmo quadro de Administrações no administrativo e no portal do corretor. Só arrasta quem recebe `moverColuna`.
export function AdministracoesKanban({
  cards: cardsServidor,
  hrefBase,
  moverColuna,
  buscaInicial = ""
}: {
  cards: CardAdministracao[];
  hrefBase: string;
  moverColuna?: (id: string, status: string) => Promise<void | { ok: boolean; erro?: string }>;
  buscaInicial?: string;
}) {
  const { itens: cards, moverPara, erro, limparErro } = useQuadroOtimista<CardAdministracao>(cardsServidor, moverColuna ?? (async () => undefined));
  const [busca, setBusca] = useState(buscaInicial);
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  const [colunaAlvo, setColunaAlvo] = useState<string | null>(null);
  useAutoRolagemArraste(arrastandoId !== null);
  const arrasta = !!moverColuna;

  const termo = semAcento(busca.trim());
  const visiveis = termo ? cards.filter((c) => semAcento(`${c.codigo} ${c.endereco} ${c.proprietario ?? ""} ${c.corretor ?? ""}`).includes(termo)) : cards;

  function soltar(coluna: string) {
    setColunaAlvo(null);
    if (!arrastandoId) return;
    moverPara(arrastandoId, coluna);
    setArrastandoId(null);
  }

  return (
    <div className="flex flex-col gap-3">
      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{erro}</span>
          <button type="button" onClick={limparErro} className="text-red-400 hover:text-red-600">
            ×
          </button>
        </div>
      )}
      <input
        type="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar por proprietário, imóvel, corretor ou Id..."
        className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full max-w-sm outline-none focus:border-primary bg-white"
      />
      {arrasta && <DockArraste ativo={arrastandoId !== null} colunas={COLUNAS} aoSoltar={soltar} />}
      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {COLUNAS.map((coluna) => {
          const daColuna = visiveis.filter((c) => c.coluna === coluna.id);
          return (
            <div
              key={coluna.id}
              onDragOver={(e) => {
                if (!arrasta) return;
                e.preventDefault();
                if (colunaAlvo !== coluna.id) setColunaAlvo(coluna.id);
              }}
              onDragLeave={() => setColunaAlvo((atual) => (atual === coluna.id ? null : atual))}
              onDrop={() => soltar(coluna.id)}
              className={`md:flex-1 md:min-w-[16rem] rounded-xl border p-2 flex flex-col gap-2 transition-colors ${
                colunaAlvo === coluna.id ? "bg-primary/5 border-primary/40" : "bg-gray-50 border-gray-200"
              }`}
            >
              <div className={`flex items-center justify-between px-2 py-1 rounded-lg border text-xs font-bold ${TONE_STATUS_ADM[coluna.id] ?? TONE_STATUS_ADM_PADRAO}`}>
                <span>{coluna.label}</span>
                <span className="text-[11px]">{daColuna.length}</span>
              </div>
              <div className="flex flex-col gap-2 md:max-h-[65vh] md:overflow-y-auto">
                {daColuna.map((c) => (
                  <Link
                    key={c.id}
                    href={`${hrefBase}/${c.id}`}
                    draggable={arrasta}
                    onDragStart={() => arrasta && setArrastandoId(c.id)}
                    onDragEnd={() => {
                      setArrastandoId(null);
                      setColunaAlvo(null);
                    }}
                    className={`bg-white border border-gray-200 rounded-lg p-3 flex flex-col gap-1.5 hover:border-primary/40 hover:shadow-sm transition-shadow ${arrasta ? "cursor-grab active:cursor-grabbing" : ""}`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] text-gray-400">
                      {c.nova && <span className={SELO_NOVO_CLASSES}>Novo</span>}
                      <span className="truncate">{c.codigo}</span>
                    </div>
                    <div className="text-xs font-semibold text-gray-800 leading-snug line-clamp-2">{c.endereco}</div>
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
                {daColuna.length === 0 && <div className="text-[11px] text-gray-300 text-center py-4">Nenhum card aqui.</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
