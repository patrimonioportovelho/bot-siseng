"use client";

import { useState } from "react";
import Link from "next/link";
import { formatMoeda } from "@/lib/format";
import { COLUNAS_KANBAN, CHAVE_POSSE_LABEL, TIPO_GESTAO_LABEL } from "@/lib/gestoes/opcoes";

export type CardGestaoCorretor = {
  id: string;
  coluna: string;
  tipo: string;
  endereco: string;
  cliente: string | null;
  corretor: string | null;
  valorVenda: number | null;
  chavePosse: string;
  anuncioId: string | null;
};

const FILTROS = [
  { id: "", rotulo: "Todos" },
  { id: "gestao", rotulo: "Gestões (exclusividade)" },
  { id: "captacao", rotulo: "Captações (sem exclusividade)" }
] as const;

const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// O mesmo quadro de Gestões / Captações do administrativo (colunas, ordem, filtros e card), só com os imóveis do
// corretor e sem arrastar: quem move é o administrativo. Clicar abre a etiqueta.
export function GestaoKanbanCorretor({ cards }: { cards: CardGestaoCorretor[] }) {
  const [filtroTipo, setFiltroTipo] = useState<(typeof FILTROS)[number]["id"]>("");
  const [busca, setBusca] = useState("");
  const termo = semAcento(busca.trim());
  const visiveis = cards.filter((c) => (!filtroTipo || c.tipo === filtroTipo) && (!termo || semAcento(`${c.endereco} ${c.cliente ?? ""}`).includes(termo)));

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar por endereço ou cliente..."
        className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full max-w-sm outline-none focus:border-primary bg-white"
      />
      <div className="flex items-center gap-1.5 flex-wrap">
        {FILTROS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFiltroTipo(f.id)}
            className={`text-[11px] rounded-full border px-2.5 py-1 ${filtroTipo === f.id ? "bg-primary text-white border-primary font-semibold" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"}`}
          >
            {f.rotulo}
          </button>
        ))}
      </div>
      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {COLUNAS_KANBAN.map((coluna) => {
          const daColuna = visiveis.filter((c) => c.coluna === coluna.id);
          return (
            <div key={coluna.id} className="md:w-72 md:shrink-0 rounded-xl border border-gray-200 bg-gray-50 p-2 flex flex-col gap-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-gray-700">{coluna.label}</span>
                <span className="text-[11px] text-gray-400">{daColuna.length}</span>
              </div>
              <div className="flex flex-col gap-2 md:max-h-[65vh] md:overflow-y-auto">
                {daColuna.map((c) => (
                  <Link
                    key={c.id}
                    href={`/portal/gestao/${c.id}`}
                    className="bg-white border border-gray-200 rounded-lg p-3 flex flex-col gap-1.5 hover:border-primary/40 hover:shadow-sm transition-shadow"
                  >
                    <div className="text-xs font-semibold text-gray-800 leading-snug truncate">{c.endereco}</div>
                    <span
                      className={`self-start text-[9px] font-bold rounded-full border px-1.5 py-0.5 ${
                        c.tipo === "captacao" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-indigo-50 text-indigo-700 border-indigo-200"
                      }`}
                    >
                      {TIPO_GESTAO_LABEL[c.tipo] ?? "Gestão"}
                    </span>
                    {c.cliente && <div className="text-[11px] text-gray-500 truncate">Cliente: {c.cliente}</div>}
                    {c.corretor && <div className="text-[11px] text-gray-500 truncate">Corretor: {c.corretor}</div>}
                    <div className="flex items-center justify-between gap-2 mt-1 flex-wrap">
                      {c.valorVenda !== null && <span className="text-[11px] font-medium text-gray-700">{formatMoeda(c.valorVenda)}</span>}
                      <span className="text-[10px] text-gray-400 ml-auto">🔑 {CHAVE_POSSE_LABEL[c.chavePosse] ?? c.chavePosse}</span>
                    </div>
                    {c.anuncioId && <div className="text-[10px] text-green-700 truncate">🌐 Anúncio {c.anuncioId}</div>}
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
