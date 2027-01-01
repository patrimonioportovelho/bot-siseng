"use client";

import { TEMPERATURAS } from "@/lib/crm/atividades";
import { memo, useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DockArraste, useAutoRolagemArraste } from "@/components/dock-arraste";
import { useQuadroOtimista } from "@/components/use-quadro-otimista";
import { ETAPAS_FUNIL, ETIQUETAS, COR_ETIQUETA, textoEtiqueta, type EtapaFunilId, type EtiquetaId } from "@/lib/clientes/funil";
import type { ClienteFunil } from "@/lib/clientes/funil-servidor";

// Quadro (Kanban) de Clientes. A coluna é calculada no servidor pelo que está ativo (ver lib/clientes/funil.ts) e
// quem edita Clientes pode arrastar o cartão para qualquer uma. A tela se atualiza sozinha a cada 30 s e ao voltar
// para a aba, e um cliente novo (por exemplo, cadastrado pelo corretor no portal) aparece em Leads.

const POR_COLUNA_INICIAL = 40;
const ATUALIZAR_A_CADA_MS = 30_000;

function formatarDias(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
}

// modoCorretor: o mesmo quadro no portal do corretor, só com os clientes dele. Não se arrasta nada (o
// corretor só complementa dados e acompanha) e o card abre a etiqueta do portal.
export function ClientesKanban({
  cards: cardsServidor,
  mover,
  modoCorretor = false
}: {
  cards: ClienteFunil[];
  mover?: (id: string, destino: EtapaFunilId) => Promise<{ ok: boolean; erro?: string }>;
  modoCorretor?: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();

  // O card muda de coluna na hora e a gravação roda em segundo plano (mesmo comportamento dos
  // outros quadros); se o servidor recusar, o card volta e o motivo aparece.
  const { itens: cards, moverPara, erro, limparErro } = useQuadroOtimista<ClienteFunil>(cardsServidor, (mover ?? (async () => ({ ok: false, erro: "Sem permissão para mover." }))) as (id: string, destino: string) => Promise<{ ok: boolean; erro?: string }>, (c, destino) => ({
    movido: destino !== c.colunaAutomatica,
    motivo: destino === c.colunaAutomatica ? "Posição do sistema" : "Movido para cá agora",
    atendimentoDesde: destino === "atendimento" ? new Date().toISOString() : null
  }));

  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  useAutoRolagemArraste(arrastandoId !== null);
  const [colunaAlvo, setColunaAlvo] = useState<EtapaFunilId | null>(null);
  const [busca, setBusca] = useState("");
  const [filtroCorretor, setFiltroCorretor] = useState("");
  const [soSemContato, setSoSemContato] = useState(false);
  // etiquetas escolhidas no filtro: o cliente precisa ter todas
  const [filtroEtiquetas, setFiltroEtiquetas] = useState<EtiquetaId[]>([]);
  const [limites, setLimites] = useState<Partial<Record<EtapaFunilId, number>>>({});
  // portal no celular: uma etapa por vez, escolhida nos botões (no computador as colunas aparecem lado a lado)
  const [etapaNoCelular, setEtapaNoCelular] = useState<EtapaFunilId>(ETAPAS_FUNIL[0].id);

  // Atualização automática: traz clientes novos e as mudanças de etapa que vierem de outras telas.
  useEffect(() => {
    const atualizar = () => {
      if (document.visibilityState === "visible") startTransition(() => router.refresh());
    };
    const timer = window.setInterval(atualizar, ATUALIZAR_A_CADA_MS);
    document.addEventListener("visibilitychange", atualizar);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", atualizar);
    };
  }, [router]);

  const corretores = useMemo(
    () => [...new Set(cards.map((c) => c.corretorNome).filter((n): n is string => !!n))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [cards]
  );

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = busca.replace(/\D/g, "");
    return cards.filter((c) => {
      if (termo && !c.nome.toLowerCase().includes(termo) && !(c.idLegado ?? "").toLowerCase().includes(termo) && !(c.corretorNome ?? "").toLowerCase().includes(termo) && !(digitos && (c.telefoneDigitos ?? "").includes(digitos))) return false;
      if (filtroCorretor === "__sem") {
        if (c.corretorNome) return false;
      } else if (filtroCorretor === "__inativo") {
        if (c.corretorAtivo) return false; // sem corretor ativo: precisa de transferência
      } else if (filtroCorretor && c.corretorNome !== filtroCorretor) return false;
      if (soSemContato && c.ultimoContatoDias !== null && c.ultimoContatoDias < 7) return false;
      if (filtroEtiquetas.some((id) => !c.etiquetas.some((e) => e.id === id))) return false;
      return true;
    });
  }, [cards, busca, filtroCorretor, soSemContato, filtroEtiquetas]);

  const totalPorEtiqueta = useMemo(() => {
    const t = new Map<EtiquetaId, number>();
    for (const c of cards) for (const e of c.etiquetas) t.set(e.id, (t.get(e.id) ?? 0) + 1);
    return t;
  }, [cards]);

  const novosParaVoce = useMemo(() => (modoCorretor ? cards.filter((c) => c.repasseDesde).length : 0), [modoCorretor, cards]);

  const iniciarArraste = useCallback((id: string) => setArrastandoId(id), []);
  const terminarArraste = useCallback(() => {
    setArrastandoId(null);
    setColunaAlvo(null);
  }, []);

  function aoSoltar(destino: EtapaFunilId) {
    setColunaAlvo(null);
    if (modoCorretor || !arrastandoId) return;
    const id = arrastandoId;
    setArrastandoId(null);
    const c = cards.find((x) => x.id === id);
    if (!c || c.coluna === destino) return;
    moverPara(id, destino);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <input
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome, Id, telefone ou corretor..."
          className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full sm:w-64 outline-none focus:border-primary bg-white"
        />
        {!modoCorretor && (
          <select value={filtroCorretor} onChange={(e) => setFiltroCorretor(e.target.value)} className="text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-primary">
            <option value="">Todos os corretores</option>
            <option value="__sem">Sem corretor</option>
            <option value="__inativo">Sem corretor ativo (precisa de transferência)</option>
            {corretores.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        )}
        <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
          <input type="checkbox" checked={soSemContato} onChange={(e) => setSoSemContato(e.target.checked)} />
          Sem contato há 7 dias ou mais
        </label>
        <span className="text-[11px] text-gray-400 ml-auto">{filtrados.length} de {cards.length} clientes · atualiza sozinho</span>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[11px] text-gray-500 mr-1">Etiquetas:</span>
        {(Object.keys(ETIQUETAS) as EtiquetaId[]).map((id) => {
          const ligada = filtroEtiquetas.includes(id);
          const total = totalPorEtiqueta.get(id) ?? 0;
          if (!total && !ligada) return null;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={ligada}
              onClick={() => setFiltroEtiquetas((l) => (ligada ? l.filter((x) => x !== id) : [...l, id]))}
              className={`text-[11px] rounded-full border px-2.5 py-0.5 ${ligada ? "bg-gray-800 text-white border-gray-800" : COR_ETIQUETA[ETIQUETAS[id].grupo]}`}
            >
              {ETIQUETAS[id].rotulo} <span className="opacity-60">{total}</span>
            </button>
          );
        })}
        {filtroEtiquetas.length > 0 && (
          <button type="button" onClick={() => setFiltroEtiquetas([])} className="text-[11px] text-gray-500 underline ml-1">
            Limpar
          </button>
        )}
      </div>

      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{erro}</span>
          <button
            type="button"
            onClick={limparErro}
            className="text-red-400 hover:text-red-600"
          >
            ×
          </button>
        </div>
      )}

      {novosParaVoce > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg px-3 py-2">
          Você tem <strong>{novosParaVoce}</strong> cliente{novosParaVoce === 1 ? "" : "s"} novo{novosParaVoce === 1 ? "" : "s"} para atender. Eles ficam em destaque até você abrir a etiqueta e fazer o primeiro movimento
          (contato, nota ou dados complementados).
        </div>
      )}

      {modoCorretor && (
        <div className="md:hidden grid grid-cols-2 gap-1.5">
          {ETAPAS_FUNIL.map((e) => {
            const ligada = etapaNoCelular === e.id;
            return (
              <button
                key={e.id}
                type="button"
                aria-pressed={ligada}
                onClick={() => setEtapaNoCelular(e.id)}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold text-left ${ligada ? "bg-primary text-white border-primary" : "bg-white text-gray-700 border-gray-300"}`}
              >
                <span className="truncate">{e.label}</span>
                <span className="text-[11px] opacity-70 shrink-0">{filtrados.filter((c) => c.coluna === e.id).length}</span>
              </button>
            );
          })}
        </div>
      )}

      <DockArraste
        ativo={!modoCorretor && arrastandoId !== null}
        colunas={ETAPAS_FUNIL.map((c) => ({ id: c.id, label: c.label, cor: c.cor }))}
        aoSoltar={(id) => aoSoltar(id as EtapaFunilId)}
      />
      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {ETAPAS_FUNIL.map((coluna) => {
          // os repassados ao corretor (ainda sem movimento dele) vêm primeiro
          const doGrupo = filtrados
            .filter((c) => c.coluna === coluna.id)
            .sort((a, b) => Number(!!b.repasseDesde) - Number(!!a.repasseDesde));
          const limite = limites[coluna.id] ?? POR_COLUNA_INICIAL;
          const visiveis = doGrupo.slice(0, limite);
          const emDestaque = colunaAlvo === coluna.id;
          return (
            <div
              key={coluna.id}
              onDragOver={(e) => {
                e.preventDefault();
                if (colunaAlvo !== coluna.id) setColunaAlvo(coluna.id);
              }}
              onDragLeave={() => setColunaAlvo((a) => (a === coluna.id ? null : a))}
              onDrop={() => aoSoltar(coluna.id)}
              className={`md:w-72 md:shrink-0 rounded-xl border p-2 ${modoCorretor && etapaNoCelular !== coluna.id ? "hidden md:flex" : "flex"} flex-col gap-2 transition-colors ${emDestaque ? "bg-primary/5 border-primary/40" : "bg-gray-50 border-gray-200"}`}
            >
              <div className={`rounded-lg border px-2 py-1.5 ${coluna.cor}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold truncate">{coluna.label}</span>
                  <span className="text-[11px] font-semibold shrink-0">{doGrupo.length}</span>
                </div>
                <div className="text-[10px] opacity-80 leading-snug mt-0.5">{coluna.dica}</div>
              </div>

              <div className="flex flex-col gap-2 md:max-h-[68vh] md:overflow-y-auto">
                {visiveis.map((c) => (
                  <Cartao key={c.id} c={c} corretor={modoCorretor} arrastando={arrastandoId === c.id} aoArrastar={iniciarArraste} aoSoltarFim={terminarArraste} />
                ))}
                {doGrupo.length === 0 && <div className="text-[11px] text-gray-400 text-center py-4">Nenhum cliente</div>}
                {doGrupo.length > limite && (
                  <button
                    type="button"
                    onClick={() => setLimites((l) => ({ ...l, [coluna.id]: limite + POR_COLUNA_INICIAL }))}
                    className="text-[11px] text-primary border border-primary/30 rounded-lg py-1.5 hover:bg-primary/5"
                  >
                    Mostrar mais ({doGrupo.length - limite})
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const Cartao = memo(function Cartao({
  c,
  corretor,
  arrastando,
  aoArrastar,
  aoSoltarFim
}: {
  c: ClienteFunil;
  corretor: boolean;
  arrastando: boolean;
  aoArrastar: (id: string) => void;
  aoSoltarFim: () => void;
}) {
  const diasCadastro = formatarDias(c.criadoEm);
  const emAtendimento = c.coluna === "atendimento" && c.atendimentoDesde ? formatarDias(c.atendimentoDesde) : null;
  const precisaContato = c.coluna === "leads" || c.coluna === "atendimento" || c.coluna === "proposta" || c.coluna === "negocio";

  return (
    <Link
      href={corretor ? `/portal/clientes/${c.id}` : `/clientes/${c.id}/etiqueta`}
      draggable={!corretor}
      onDragStart={() => aoArrastar(c.id)}
      onDragEnd={aoSoltarFim}
      className={`bg-white border rounded-lg p-2.5 flex flex-col gap-1 hover:shadow-sm transition-shadow ${corretor ? "" : "cursor-grab active:cursor-grabbing"} ${arrastando ? "opacity-50" : ""} ${
        c.repasseDesde && corretor ? "border-amber-400 ring-1 ring-amber-300 bg-amber-50/40" : "border-gray-200 hover:border-primary/40"
      }`}
    >
      {c.repasseDesde && corretor && <div className="text-[10px] font-bold text-amber-700">📥 Novo para você</div>}
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-gray-800 leading-snug">{c.nome}</span>
        <span className="text-[10px] text-gray-400 shrink-0" title="Dias desde o cadastro">
          {emAtendimento !== null ? `${emAtendimento}d` : `${diasCadastro}d`}
        </span>
      </div>
      <div className="text-[10px] text-gray-500 leading-snug">
        {c.movido && <span title="Posição escolhida arrastando o cartão">✋ </span>}
        {c.motivo}
      </div>
      {c.etiquetas.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap">
          {c.etiquetas.map((e) => (
            <span key={e.id} className={`text-[9px] font-semibold rounded-full px-1.5 py-0.5 border ${COR_ETIQUETA[ETIQUETAS[e.id].grupo]}`}>
              {textoEtiqueta(e)}
            </span>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
        <span className="truncate">{c.telefone ?? "Sem telefone"}</span>
        {c.temperatura && TEMPERATURAS[c.temperatura] && (
          <span className={`text-[9px] font-bold rounded-full border px-1.5 shrink-0 ${TEMPERATURAS[c.temperatura].cor}`} title={TEMPERATURAS[c.temperatura].rotulo}>
            {TEMPERATURAS[c.temperatura].icone}
          </span>
        )}
        <span className="truncate shrink-0 max-w-[45%]">{c.corretorNome?.split(" ")[0] ?? "—"}</span>
      </div>
      {!corretor && !c.corretorAtivo && <div className="text-[10px] text-red-600">Sem corretor ativo</div>}
      {precisaContato && (
        <div className={`text-[10px] ${c.ultimoContatoDias === null ? "text-amber-600" : c.ultimoContatoDias >= 7 ? "text-red-600" : "text-gray-400"}`}>
          {c.ultimoContatoDias === null ? "Nunca contatado" : `Contato há ${c.ultimoContatoDias}d`}
        </div>
      )}
    </Link>
  );
});
