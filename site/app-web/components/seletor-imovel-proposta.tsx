"use client";

import { useMemo, useState } from "react";
import { formatMoeda } from "@/lib/format";
import type { ImovelParaProposta } from "@/lib/imoveis/da-proposta";

const MOSTRAR = 15;

const semAcento = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function rotuloImovel(i: ImovelParaProposta): string {
  return [i.codigo, i.endereco || "Sem endereço"].filter(Boolean).join(" · ");
}

function deQuem(i: ImovelParaProposta): string {
  if (i.meu) return "Meu";
  if (i.corretor) return i.corretor;
  return i.externo ? "De fora, sem corretor" : "Sem corretor";
}

function Detalhe({ i }: { i: ImovelParaProposta }) {
  return (
    <span className="block text-[11px] text-gray-500">
      {[i.tipo, i.valorVenda ? formatMoeda(i.valorVenda) : "sem valor", deQuem(i)].filter(Boolean).join(" · ")}
    </span>
  );
}

// Busca em todos os imóveis do cadastro (meus, de colegas e os de fora). Não mostra dados de proprietário.
export function SeletorImovelProposta({
  imoveis,
  escolhido,
  aoEscolher,
  aoTrocar
}: {
  imoveis: ImovelParaProposta[];
  escolhido: ImovelParaProposta | null;
  aoEscolher: (i: ImovelParaProposta) => void;
  aoTrocar: () => void;
}) {
  const [busca, setBusca] = useState("");

  const filtrados = useMemo(() => {
    const palavras = semAcento(busca).split(/\s+/).filter(Boolean);
    const lista = imoveis.filter((i) => {
      const texto = semAcento([i.codigo, i.endereco, i.bairro, i.cidade, i.corretor, i.inscricao, i.tipo].filter(Boolean).join(" "));
      return palavras.every((p) => texto.includes(p));
    });
    // os meus primeiro
    return lista.sort((a, b) => Number(b.meu) - Number(a.meu));
  }, [busca, imoveis]);

  if (escolhido) {
    return (
      <div className="flex items-start justify-between gap-3 border border-primary/40 bg-primary/5 rounded-lg px-3 py-2 mb-2">
        <div className="text-xs text-gray-800 min-w-0">
          <span className="font-semibold">{rotuloImovel(escolhido)}</span>
          <Detalhe i={escolhido} />
        </div>
        <button type="button" onClick={aoTrocar} className="text-xs text-primary font-semibold shrink-0">
          Trocar
        </button>
      </div>
    );
  }

  return (
    <div className="mb-3">
      <input
        type="text"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar por rua, bairro, código, inscrição ou corretor..."
        className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white"
      />
      <div className="mt-1 max-h-72 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
        {filtrados.slice(0, MOSTRAR).map((i) => (
          <button key={i.id} type="button" onClick={() => aoEscolher(i)} className="block w-full text-left px-3 py-2 hover:bg-gray-50">
            <span className="block text-xs text-gray-800">{rotuloImovel(i)}</span>
            <Detalhe i={i} />
          </button>
        ))}
        {filtrados.length === 0 && <div className="px-3 py-3 text-xs text-gray-400">Nenhum imóvel encontrado. Se ele não está no SisEng, marque “Imóvel de fora”.</div>}
      </div>
      {filtrados.length > MOSTRAR && <p className="text-[11px] text-gray-400 mt-1">Mais {filtrados.length - MOSTRAR} imóveis: digite mais um pedaço do endereço.</p>}
    </div>
  );
}
