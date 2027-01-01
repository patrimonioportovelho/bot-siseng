"use client";

// Abertura de uma etiqueta no padrão da compra e venda: resumo sempre à vista, abas embaixo e o botão "Editar"
// trocando a visualização pelo formulário.
import { useEffect, useState, type ReactNode } from "react";
import { PainelLateral } from "@/components/painel-lateral";

export type AbaEtiqueta = { id: string; rotulo: string; conteudo: ReactNode };

export function EtiquetaAbas({
  chave,
  titulo,
  selo,
  subtitulo,
  resumo,
  abas,
  edicao,
  abaInicial
}: {
  // identifica a etiqueta para lembrar a aba aberta (só neste navegador)
  chave: string;
  titulo: string;
  selo: string;
  subtitulo?: string;
  // os campos do resumo (componentes Campo)
  resumo: ReactNode;
  abas: AbaEtiqueta[];
  // formulário completo; sem ele a etiqueta é só de leitura
  edicao?: ReactNode;
  // a tela pede uma aba ao abrir (ex.: documento recém-criado)
  abaInicial?: string;
}) {
  const [editando, setEditando] = useState(false);
  const [aba, setAba] = useState(abas[0]?.id ?? "");
  const chaveAba = `sis-aba-${chave}`;

  useEffect(() => {
    // um link pode pedir a aba (ex.: o aviso de assinatura parada abre direto no contrato)
    const pedida = new URLSearchParams(window.location.search).get("aba") ?? abaInicial;
    if (pedida) return setAba(pedida);
    try {
      const salva = window.sessionStorage.getItem(chaveAba);
      if (salva) setAba(salva);
    } catch {
      // sem armazenamento: fica na primeira aba
    }
  }, [chaveAba, abaInicial]);
  function escolher(id: string) {
    setAba(id);
    try {
      window.sessionStorage.setItem(chaveAba, id);
    } catch {
      // ignora
    }
  }

  if (editando && edicao) {
    return (
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => setEditando(false)} className="self-start text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para a visualização
        </button>
        {edicao}
      </div>
    );
  }

  const ativa = abas.some((a) => a.id === aba) ? aba : (abas[0]?.id ?? "");

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="p-5 pb-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-gray-900">{titulo}</h2>
                <span className="text-[11px] font-semibold text-primary bg-primary/10 rounded-full px-2.5 py-0.5">{selo}</span>
              </div>
              {subtitulo && <div className="text-xs text-gray-500 mt-0.5">{subtitulo}</div>}
            </div>
            {edicao && (
              <button type="button" onClick={() => setEditando(true)} className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold">
                Editar
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 mt-4">{resumo}</div>
        </div>
        <div role="tablist" className="flex gap-1 overflow-x-auto border-t border-gray-200 px-3">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={ativa === a.id}
              onClick={() => escolher(a.id)}
              className={`text-xs whitespace-nowrap px-3 py-3 border-b-2 ${ativa === a.id ? "border-primary text-primary font-semibold" : "border-transparent text-gray-500 hover:text-gray-800"}`}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      </div>

      {abas.map((a) => (
        <div key={a.id} className={ativa === a.id ? "flex flex-col gap-4" : "hidden"}>
          {a.conteudo}
        </div>
      ))}
    </div>
  );
}

// Abre a ficha (imóvel, cliente) no painel lateral, sem sair da etiqueta.
export function LinkPainel({ href, titulo, children }: { href: string; titulo: string; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)} className="text-primary font-semibold hover:underline text-left">
        {children}
      </button>
      <PainelLateral aberto={aberto} href={`${href}?embed=1`} titulo={titulo} onFechar={() => setAberto(false)} />
    </>
  );
}
