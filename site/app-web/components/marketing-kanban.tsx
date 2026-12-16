"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DockArraste, useAutoRolagemArraste } from "@/components/dock-arraste";
import { useQuadroOtimista } from "@/components/use-quadro-otimista";
import { formatData, formatDataHora } from "@/lib/format";
import { COLUNA_ARQUIVADA, COLUNAS_KANBAN, PRIORIDADE_OPCOES, colunaDaOrdem, prazoVencido, slaDaOrdem } from "@/lib/marketing/opcoes";

export type DemandaKanban = {
  id: string;
  id_legado: string | null;
  titulo: string;
  coluna: string;
  tipo: string | null;
  prioridade: string;
  prazo_entrega: string | null;
  coluna_atualizada_em: string | null;
  data_captacao: string | null;
  bloqueio: string | null;
  briefing_completo: boolean;
  solicitante: string | null;
  responsavel: string | null;
  agendamento: string | null;
  producoes: number;
  // tudo que a busca olha além do que aparece no cartão
  texto: string;
};

const PRIORIDADE_COR: Record<string, string> = {
  Urgente: "text-red-600",
  Alta: "text-[#B14226]",
  Normal: "text-gray-500",
  Baixa: "text-gray-400"
};

const AGENDAMENTO: Record<string, { rotulo: string; cor: string }> = {
  pendente: { rotulo: "Agendamento a confirmar", cor: "bg-amber-50 text-amber-800 border-amber-200" },
  cancelada: { rotulo: "Captação cancelada", cor: "bg-red-50 text-red-700 border-red-200" }
};

const COR_COLUNA: Record<string, string> = {
  recebido: "border-t-sky-500",
  stand_by: "border-t-amber-400",
  em_andamento: "border-t-primary",
  concluida: "border-t-green-600",
  arquivada: "border-t-gray-400"
};

const CAMPO = "text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-primary";
const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function MarketingKanban({
  ordens: ordensServidor,
  moverColuna,
  buscaInicial = "",
  podeEditar
}: {
  ordens: DemandaKanban[];
  moverColuna: (id: string, novaColuna: string, motivo?: string) => Promise<{ ok: boolean; erro?: string }>;
  buscaInicial?: string;
  podeEditar: boolean;
}) {
  // o motivo do Stand by vai junto com o movimento
  const motivos = useRef(new Map<string, string>());
  const {
    itens: ordens,
    moverPara,
    erro,
    limparErro
  } = useQuadroOtimista<DemandaKanban>(
    ordensServidor,
    (id, destino) => moverColuna(id, destino, motivos.current.get(id)),
    () => ({ coluna_atualizada_em: new Date().toISOString() })
  );

  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  useAutoRolagemArraste(arrastandoId !== null);
  const [colunaAlvo, setColunaAlvo] = useState<string | null>(null);
  const [busca, setBusca] = useState(buscaInicial);
  const [origem, setOrigem] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [tipo, setTipo] = useState("");
  const [prioridade, setPrioridade] = useState("");
  const [verArquivadas, setVerArquivadas] = useState(false);
  const [standBy, setStandBy] = useState<DemandaKanban | null>(null);
  const [motivo, setMotivo] = useState("");
  const [proximo, setProximo] = useState("");

  function mover(id: string, destino: string) {
    const o = ordens.find((x) => x.id === id);
    if (!o || colunaDaOrdem(o.coluna) === destino) return;
    if (destino === "stand_by") {
      setStandBy(o);
      setMotivo("");
      setProximo("");
      return;
    }
    motivos.current.delete(id);
    moverPara(id, destino);
  }

  function confirmarStandBy() {
    if (!standBy) return;
    motivos.current.set(standBy.id, `${motivo.trim()} · Próximo passo: ${proximo.trim()}`);
    moverPara(standBy.id, "stand_by");
    setStandBy(null);
  }

  function onDrop(coluna: string) {
    setColunaAlvo(null);
    const id = arrastandoId;
    setArrastandoId(null);
    if (id) mover(id, coluna);
  }

  const responsaveis = useMemo(() => [...new Set(ordens.map((o) => o.responsavel).filter((x): x is string => !!x))].sort(), [ordens]);
  const tipos = useMemo(() => [...new Set(ordens.map((o) => o.tipo).filter((x): x is string => !!x))].sort(), [ordens]);

  const filtradas = useMemo(() => {
    const termo = semAcento(busca.trim());
    return ordens.filter((o) => {
      if (termo && !semAcento(`${o.titulo} ${o.id_legado ?? ""} ${o.solicitante ?? ""} ${o.texto}`).includes(termo)) return false;
      if (origem === "corretor" && !o.solicitante) return false;
      if (origem === "interna" && o.solicitante) return false;
      if (responsavel && o.responsavel !== responsavel) return false;
      if (tipo && o.tipo !== tipo) return false;
      if (prioridade && o.prioridade !== prioridade) return false;
      return true;
    });
  }, [ordens, busca, origem, responsavel, tipo, prioridade]);

  const colunas = verArquivadas ? [...COLUNAS_KANBAN, { id: COLUNA_ARQUIVADA, label: "Arquivadas" }] : COLUNAS_KANBAN;
  const arquivadas = ordens.filter((o) => colunaDaOrdem(o.coluna) === COLUNA_ARQUIVADA).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por título, ID, corretor, imóvel ou briefing..." className={`${CAMPO} w-full sm:w-72`} />
        <select value={origem} onChange={(e) => setOrigem(e.target.value)} className={CAMPO}>
          <option value="">Toda origem</option>
          <option value="corretor">Pedido de corretor</option>
          <option value="interna">Interna do marketing</option>
        </select>
        <select value={responsavel} onChange={(e) => setResponsavel(e.target.value)} className={CAMPO}>
          <option value="">Todo responsável</option>
          {responsaveis.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={CAMPO}>
          <option value="">Todo tipo</option>
          {tipos.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select value={prioridade} onChange={(e) => setPrioridade(e.target.value)} className={CAMPO}>
          <option value="">Toda prioridade</option>
          {PRIORIDADE_OPCOES.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        {arquivadas > 0 && (
          <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer ml-auto">
            <input type="checkbox" checked={verArquivadas} onChange={(e) => setVerArquivadas(e.target.checked)} />
            Arquivadas ({arquivadas})
          </label>
        )}
      </div>

      {erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{erro}</span>
          <button type="button" onClick={limparErro} className="text-red-400 hover:text-red-600">
            ×
          </button>
        </div>
      )}

      <DockArraste ativo={podeEditar && arrastandoId !== null} colunas={COLUNAS_KANBAN} aoSoltar={(id) => onDrop(id)} />

      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {colunas.map((coluna) => {
          const daColuna = filtradas.filter((o) => colunaDaOrdem(o.coluna) === coluna.id);
          return (
            <div
              key={coluna.id}
              onDragOver={(e) => {
                e.preventDefault();
                if (colunaAlvo !== coluna.id) setColunaAlvo(coluna.id);
              }}
              onDragLeave={() => setColunaAlvo((a) => (a === coluna.id ? null : a))}
              onDrop={() => onDrop(coluna.id)}
              className={`md:flex-1 md:min-w-[250px] rounded-xl border border-t-4 p-2 flex flex-col gap-2 transition-colors ${COR_COLUNA[coluna.id] ?? ""} ${colunaAlvo === coluna.id ? "bg-primary/5 border-primary/40" : "bg-gray-50 border-gray-200"}`}
            >
              <div className="flex items-center justify-between px-1 gap-2">
                <span className="text-xs font-bold text-gray-700">{coluna.label}</span>
                <span className="text-[11px] font-semibold text-gray-500 bg-white border border-gray-200 rounded-full px-2">{daColuna.length}</span>
              </div>

              <div className="flex flex-col gap-2 md:max-h-[68vh] md:overflow-y-auto">
                {daColuna.map((o) => {
                  const atrasada = slaDaOrdem(o.coluna, o.tipo, o.coluna_atualizada_em)?.atrasado || prazoVencido(o.coluna, o.prazo_entrega);
                  const agenda = o.agendamento ? AGENDAMENTO[o.agendamento] : null;
                  return (
                    <div
                      key={o.id}
                      draggable={podeEditar}
                      onDragStart={() => setArrastandoId(o.id)}
                      onDragEnd={() => {
                        setArrastandoId(null);
                        setColunaAlvo(null);
                      }}
                      className={`bg-white border rounded-lg p-3 flex flex-col gap-1.5 hover:shadow-sm transition-shadow ${podeEditar ? "cursor-grab active:cursor-grabbing" : ""} ${atrasada ? "border-red-300" : "border-gray-200 hover:border-primary/40"} ${arrastandoId === o.id ? "opacity-50" : ""}`}
                    >
                      <Link href={`/marketing/${o.id}`} draggable={false} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono text-gray-400">{o.id_legado ?? "—"}</span>
                          <div className="flex items-center gap-1">
                            {o.tipo && <span className="text-[10px] text-gray-500">{o.tipo}</span>}
                            {atrasada && <span className="text-[9px] font-bold rounded-full px-1.5 py-0.5 bg-red-50 text-red-600 border border-red-200">Atrasada</span>}
                          </div>
                        </div>
                        <div className="text-xs font-semibold text-gray-800 leading-snug">{o.titulo}</div>
                        <div className="text-[11px] text-gray-500 truncate">{o.solicitante ? `Corretor: ${o.solicitante}` : "Demanda interna"}</div>
                        {o.responsavel && <div className="text-[11px] text-gray-500 truncate">Responsável: {o.responsavel}</div>}
                        {o.data_captacao && colunaDaOrdem(o.coluna) !== "concluida" && <div className="text-[11px] text-primary">Captação: {formatDataHora(o.data_captacao)}</div>}
                        {o.bloqueio && <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">{o.bloqueio}</div>}
                        <div className="flex items-center gap-1 flex-wrap">
                          {agenda && <span className={`text-[9px] font-semibold rounded-full px-1.5 py-0.5 border ${agenda.cor}`}>{agenda.rotulo}</span>}
                          {!o.briefing_completo && ["recebido", "stand_by"].includes(colunaDaOrdem(o.coluna)) && <span className="text-[9px] font-semibold rounded-full px-1.5 py-0.5 border border-gray-300 text-gray-600">Briefing incompleto</span>}
                          {o.producoes > 0 && <span className="text-[9px] font-semibold rounded-full px-1.5 py-0.5 border border-gray-300 text-gray-600">{o.producoes} produção(ões)</span>}
                        </div>
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className={`text-[11px] font-medium ${PRIORIDADE_COR[o.prioridade] ?? "text-gray-500"}`}>{o.prioridade}</span>
                          {o.prazo_entrega && <span className="text-[10px] text-gray-400 ml-auto">Entrega: {formatData(o.prazo_entrega)}</span>}
                        </div>
                      </Link>
                      {podeEditar && (
                        <select
                          aria-label={`Mover ${o.titulo}`}
                          value=""
                          onChange={(e) => e.target.value && mover(o.id, e.target.value)}
                          className="text-[11px] text-gray-500 border border-gray-200 rounded px-1.5 py-0.5 bg-white self-start"
                        >
                          <option value="">Mover para…</option>
                          {COLUNAS_KANBAN.filter((c) => c.id !== colunaDaOrdem(o.coluna)).map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  );
                })}
                {daColuna.length === 0 && <div className="text-[11px] text-gray-400 text-center py-4">Nenhuma demanda aqui.</div>}
              </div>
            </div>
          );
        })}
      </div>

      {standBy && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
            <h4 className="text-base font-bold text-gray-900">Colocar em Stand by</h4>
            <p className="text-xs text-gray-500">{standBy.titulo}</p>
            <label className="text-xs text-gray-600">
              Motivo da pendência
              <input autoFocus value={motivo} maxLength={300} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: aguardando acesso ao imóvel" className={`${CAMPO} w-full mt-1`} />
            </label>
            <label className="text-xs text-gray-600">
              Próximo passo
              <input value={proximo} maxLength={250} onChange={(e) => setProximo(e.target.value)} placeholder="Ex.: corretor confirmar o horário até sexta" className={`${CAMPO} w-full mt-1`} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="text-xs rounded-lg px-3 py-1.5 font-semibold border border-gray-300 text-gray-700" onClick={() => setStandBy(null)}>
                Voltar
              </button>
              <button type="button" className="text-xs rounded-lg px-3 py-1.5 font-semibold bg-primary text-white disabled:opacity-40" disabled={motivo.trim().length < 5 || proximo.trim().length < 3} onClick={confirmarStandBy}>
                Colocar em Stand by
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
