"use client";

import { useState } from "react";
import type { ItemDoImovel, GrupoHistorico } from "@/lib/imoveis/historico";

const GRUPOS: { id: GrupoHistorico | "tudo"; label: string }[] = [
  { id: "tudo", label: "Tudo" },
  { id: "cadastro", label: "Cadastro" },
  { id: "negocios", label: "Negócios" },
  { id: "financeiro", label: "Pagamentos" },
  { id: "servicos", label: "Serviços" }
];

const PONTO: Record<GrupoHistorico, string> = { cadastro: "bg-gray-400", negocios: "bg-primary", financeiro: "bg-green-600", servicos: "bg-amber-500" };

const quando = (i: ItemDoImovel) =>
  i.soData
    ? new Date(i.quando).toLocaleDateString("pt-BR", { timeZone: "UTC" })
    : new Date(i.quando).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function ImovelHistorico({ itens, subtitulo = "Tudo o que aconteceu com este imóvel" }: { itens: ItemDoImovel[]; subtitulo?: string }) {
  const [grupo, setGrupo] = useState<GrupoHistorico | "tudo">("tudo");
  const visiveis = grupo === "tudo" ? itens : itens.filter((i) => i.grupo === grupo);

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="border-l-[3px] border-amber-400 pl-3 mb-3">
        <div className="text-sm font-bold text-primary">Histórico</div>
        <div className="text-xs text-gray-500">{subtitulo}, do mais recente para o mais antigo</div>
      </div>
      <div className="flex gap-1.5 flex-wrap mb-3">
        {GRUPOS.filter((g) => g.id === "tudo" || itens.some((i) => i.grupo === g.id)).map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={grupo === g.id}
            onClick={() => setGrupo(g.id)}
            className={`text-[11px] font-semibold rounded-full px-3 py-1 border ${grupo === g.id ? "bg-gray-800 text-white border-gray-800" : "bg-white text-gray-600 border-gray-300"}`}
          >
            {g.label} ({g.id === "tudo" ? itens.length : itens.filter((i) => i.grupo === g.id).length})
          </button>
        ))}
      </div>
      {visiveis.length === 0 ? (
        <p className="text-xs text-gray-400">Nenhum registro ainda.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {visiveis.map((i) => (
            <li key={`${i.grupo}-${i.id}`} className="bg-gray-50 rounded-lg px-3 py-2">
              <div className="flex flex-wrap justify-between gap-x-3 text-xs">
                <span className="text-gray-800 min-w-0">
                  <span aria-hidden className={`inline-block w-2 h-2 rounded-full mr-2 ${PONTO[i.grupo]}`} />
                  {i.quem && <strong>{i.quem} · </strong>}
                  {i.acao}
                </span>
                <span className="text-gray-400">{quando(i)}</span>
              </div>
              {i.detalhes.map((d, n) => (
                <div key={n} className="text-[11px] text-gray-600 mt-0.5 pl-4 break-words">
                  {d}
                </div>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
