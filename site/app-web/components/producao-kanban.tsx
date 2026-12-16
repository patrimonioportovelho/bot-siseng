"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DockArraste, useAutoRolagemArraste } from "@/components/dock-arraste";
import { marcarMarcoAction, mudarStatusProducaoAction, novaProducaoAction, salvarProducaoAction } from "@/app/marketing/producao/actions";
import { MARCOS, STATUS_PRODUCAO, labelProducao, linkValido, motivoBloqueio, passosPossiveis, pedidoDoPasso, resumoProducao, statusDaProducao } from "@/lib/marketing/producao";
import { PECA_TIPOS_SUGESTOES } from "@/lib/marketing/opcoes";

export type ProducaoCard = {
  id: string;
  peca: string;
  status: string;
  pendencia: string | null;
  marcos: Record<string, string>;
  prazo: string | null;
  responsavelId: string | null;
  responsavel: string | null;
  revisoes: number;
  versoes: number;
  demandaId: string;
  demandaCodigo: string | null;
  demandaTitulo: string;
  briefingCompleto: boolean;
  imovel: string | null;
  corretor: string | null;
  pastaCorretor: string | null;
  linkBrutos: string | null;
  linkRevisao: string | null;
  linkFinal: string | null;
  historico: { id: string; quando: string; quem: string | null; de: string | null; para: string | null; comentario: string | null; link: string | null }[];
};

const CAMPO = "text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-primary";
const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40";
const BTN_PRINCIPAL = `${BTN} bg-primary text-white`;
const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const hojePvh = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
const atrasada = (c: ProducaoCard) => !!c.prazo && c.prazo < hojePvh() && statusDaProducao(c.status) !== "concluido";
const dataBr = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function Ligacao({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href || !linkValido(href)) return null;
  return (
    <a href={href} target="_blank" rel="noreferrer" className={BTN_NEUTRO}>
      {children}
    </a>
  );
}

export function ProducaoKanban({
  cards,
  podeEditar,
  gerente,
  responsaveis,
  demandas,
  abrirId
}: {
  cards: ProducaoCard[];
  podeEditar: boolean;
  gerente: boolean;
  responsaveis: { id: string; nome: string }[];
  demandas: { id: string; rotulo: string }[];
  abrirId: string | null;
}) {
  const router = useRouter();
  const [ocupado, iniciar] = useTransition();
  const [aberto, setAberto] = useState<string | null>(abrirId);
  const [passo, setPasso] = useState<{ id: string; para: string } | null>(null);
  const [comentario, setComentario] = useState("");
  const [link, setLink] = useState("");
  const [erro, setErro] = useState("");
  const [nova, setNova] = useState(false);
  const [form, setForm] = useState({ ordemId: "", peca: "", responsavelId: "", prazo: "" });
  const [edicao, setEdicao] = useState({ responsavelId: "", prazo: "" });

  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  useAutoRolagemArraste(arrastandoId !== null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [peca, setPeca] = useState("");
  const [responsavel, setResponsavel] = useState("");
  const [soAtrasadas, setSoAtrasadas] = useState(false);

  const atual = cards.find((c) => c.id === aberto) ?? null;
  useEffect(() => {
    if (atual) setEdicao({ responsavelId: atual.responsavelId ?? "", prazo: atual.prazo ?? "" });
  }, [atual?.id, atual?.responsavelId, atual?.prazo]);

  const filtrados = useMemo(() => {
    const termo = semAcento(busca.trim());
    return cards.filter((c) => {
      if (termo && !semAcento(`${c.peca} ${c.demandaCodigo ?? ""} ${c.demandaTitulo} ${c.corretor ?? ""} ${c.imovel ?? ""}`).includes(termo)) return false;
      if (peca && c.peca !== peca) return false;
      if (responsavel && c.responsavel !== responsavel) return false;
      if (soAtrasadas && !atrasada(c)) return false;
      return true;
    });
  }, [cards, busca, peca, responsavel, soAtrasadas]);

  const pecas = [...new Set(cards.map((c) => c.peca))].sort();
  const nomes = [...new Set(cards.map((c) => c.responsavel).filter((x): x is string => !!x))].sort();
  const paraAprovar = cards.filter((c) => statusDaProducao(c.status) === "em_aprovacao").length;

  function executar(acao: () => Promise<{ ok: true } | { ok: false; erro: string }>, depois?: () => void) {
    setErro("");
    iniciar(async () => {
      const r = await acao().catch(() => ({ ok: false as const, erro: "Não foi possível concluir agora. Tente de novo." }));
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      depois?.();
      router.refresh();
    });
  }

  // pede o que faltar (motivo, link, instruções) e só então move
  function mover(id: string, para: string) {
    const c = cards.find((x) => x.id === id);
    if (!c || statusDaProducao(c.status) === para) return;
    const bloqueio = motivoBloqueio(c.status, para, gerente);
    if (bloqueio) {
      setErro(bloqueio);
      return;
    }
    const pede = pedidoDoPasso(c.status, para);
    if (pede.texto || pede.link) {
      setErro("");
      setComentario("");
      setLink(para === "concluido" ? (c.linkFinal ?? c.linkRevisao ?? "") : para === "em_aprovacao" ? (c.linkRevisao ?? "") : "");
      setPasso({ id, para });
      return;
    }
    executar(() => mudarStatusProducaoAction(id, para));
  }

  const passoCard = passo ? cards.find((c) => c.id === passo.id) : null;
  const pede = passo && passoCard ? pedidoDoPasso(passoCard.status, passo.para) : null;
  const passoPronto = !!pede && (!pede.texto?.obrigatorio || comentario.trim().length >= 5) && (!pede.link || linkValido(link));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por peça, demanda, ID, corretor ou imóvel..." className={`${CAMPO} w-full sm:w-72`} />
        <select value={peca} onChange={(e) => setPeca(e.target.value)} className={CAMPO}>
          <option value="">Todo tipo</option>
          {pecas.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select value={responsavel} onChange={(e) => setResponsavel(e.target.value)} className={CAMPO}>
          <option value="">Todo responsável</option>
          {nomes.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-gray-600 cursor-pointer">
          <input type="checkbox" checked={soAtrasadas} onChange={(e) => setSoAtrasadas(e.target.checked)} />
          Só atrasadas
        </label>
        {gerente && paraAprovar > 0 && <span className="text-xs font-semibold text-violet-800 bg-violet-50 border border-violet-200 rounded-full px-3 py-1">{paraAprovar} aguardando sua aprovação</span>}
        {podeEditar && (
          <button type="button" className={`${BTN_PRINCIPAL} ml-auto`} onClick={() => (setErro(""), setForm({ ordemId: "", peca: "", responsavelId: "", prazo: "" }), setNova(true))}>
            + Nova produção
          </button>
        )}
      </div>

      {erro && !passo && !nova && !atual && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>{erro}</span>
          <button type="button" onClick={() => setErro("")} className="text-red-400 hover:text-red-600">
            ×
          </button>
        </div>
      )}

      <DockArraste ativo={podeEditar && arrastandoId !== null} colunas={[...STATUS_PRODUCAO]} aoSoltar={(id) => (arrastandoId && mover(arrastandoId, id), setArrastandoId(null), setAlvo(null))} />

      <div className="flex flex-col md:flex-row gap-3 md:overflow-x-auto pb-2">
        {STATUS_PRODUCAO.map((coluna) => {
          const daColuna = filtrados.filter((c) => statusDaProducao(c.status) === coluna.id);
          return (
            <div
              key={coluna.id}
              onDragOver={(e) => {
                e.preventDefault();
                if (alvo !== coluna.id) setAlvo(coluna.id);
              }}
              onDragLeave={() => setAlvo((a) => (a === coluna.id ? null : a))}
              onDrop={() => {
                if (arrastandoId) mover(arrastandoId, coluna.id);
                setArrastandoId(null);
                setAlvo(null);
              }}
              className={`md:w-60 md:shrink-0 rounded-xl border border-t-4 p-2 flex flex-col gap-2 ${coluna.cor} ${alvo === coluna.id ? "bg-primary/5 border-primary/40" : "bg-gray-50 border-gray-200"}`}
            >
              <div className="flex items-center justify-between px-1 gap-2">
                <span className="text-xs font-bold text-gray-700">{coluna.label}</span>
                <span className="text-[11px] font-semibold text-gray-500 bg-white border border-gray-200 rounded-full px-2">{daColuna.length}</span>
              </div>
              <div className="flex flex-col gap-2 md:max-h-[66vh] md:overflow-y-auto">
                {daColuna.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    draggable={podeEditar}
                    onDragStart={() => setArrastandoId(c.id)}
                    onDragEnd={() => (setArrastandoId(null), setAlvo(null))}
                    onClick={() => (setErro(""), setAberto(c.id))}
                    className={`text-left bg-white border rounded-lg p-2.5 flex flex-col gap-1 hover:shadow-sm ${atrasada(c) ? "border-red-300" : "border-gray-200 hover:border-primary/40"} ${arrastandoId === c.id ? "opacity-50" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-gray-800">{c.peca}</span>
                      {atrasada(c) && <span className="text-[9px] font-bold rounded-full px-1.5 py-0.5 bg-red-50 text-red-600 border border-red-200">Atrasada</span>}
                    </div>
                    <div className="text-[11px] text-gray-600 leading-snug">
                      <span className="font-mono text-gray-400">{c.demandaCodigo}</span> {c.demandaTitulo}
                    </div>
                    {c.corretor && <div className="text-[11px] text-gray-500 truncate">Corretor: {c.corretor}</div>}
                    <div className="text-[11px] text-gray-500 truncate">{c.responsavel ? `Responsável: ${c.responsavel}` : "Sem responsável"}</div>
                    {c.pendencia && <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">{c.pendencia}</div>}
                    {statusDaProducao(c.status) === "em_producao" && Object.keys(c.marcos).length > 0 && <div className="text-[10px] text-primary">{resumoProducao(c.status, c.marcos).replace("Em produção · ", "✓ ")}</div>}
                    <div className="flex items-center justify-between gap-2 text-[10px] text-gray-400">
                      <span>{c.versoes ? `${c.versoes} versão(ões)` : ""}</span>
                      {c.prazo && <span>Entrega: {dataBr(c.prazo)}</span>}
                    </div>
                  </button>
                ))}
                {daColuna.length === 0 && <div className="text-[11px] text-gray-400 text-center py-4">Vazio</div>}
              </div>
            </div>
          );
        })}
      </div>

      {/* ficha da produção */}
      {atual && !passo && (
        <div className="fixed inset-0 z-40 bg-black/40 flex justify-end" role="dialog" aria-modal="true" onClick={() => setAberto(null)}>
          <div className="bg-white w-full max-w-md h-full overflow-y-auto p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-gray-900">{atual.peca}</h3>
                <p className="text-xs text-gray-500">
                  {atual.demandaCodigo} · {atual.demandaTitulo}
                </p>
                <span className="inline-block mt-1 text-[11px] font-semibold rounded-full px-2.5 py-0.5 bg-gray-100 text-gray-800">{labelProducao(atual.status)}</span>
              </div>
              <button type="button" className={BTN_NEUTRO} onClick={() => setAberto(null)}>
                Fechar
              </button>
            </div>

            {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
            {atual.pendencia && <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">{atual.pendencia}</div>}

            <div className="flex gap-2 flex-wrap">
              <Link href={`/marketing/${atual.demandaId}`} className={BTN_NEUTRO}>
                Abrir demanda
              </Link>
              <Ligacao href={atual.pastaCorretor}>Pasta do corretor</Ligacao>
              <Ligacao href={atual.linkBrutos}>Arquivos brutos</Ligacao>
              <Ligacao href={atual.linkRevisao}>Versão para revisão</Ligacao>
              <Ligacao href={atual.linkFinal}>Entrega final</Ligacao>
            </div>
            {!atual.briefingCompleto && <p className="text-[11px] text-amber-800">O briefing da demanda está incompleto: preencha na ficha da demanda antes de começar a produção.</p>}

            {podeEditar && (
              <>
                <div className="flex gap-2 flex-wrap">
                  {passosPossiveis(atual.status, gerente).map((para) => (
                    <button key={para} type="button" disabled={ocupado} className={para === "aprovado" || para === "concluido" ? BTN_PRINCIPAL : BTN_NEUTRO} onClick={() => mover(atual.id, para)}>
                      {statusDaProducao(atual.status) === "concluido" ? "Reabrir" : para === "correcao" ? "Pedir correção" : para === "aprovado" ? "Aprovar" : para === "em_aprovacao" ? "Enviar para aprovação" : para === "concluido" ? "Registrar entrega" : para === "pausado" ? "Pausar" : para === "em_producao" ? "Iniciar produção" : "Voltar para pronto"}
                    </button>
                  ))}
                </div>
                {statusDaProducao(atual.status) === "em_aprovacao" && !gerente && <p className="text-[11px] text-gray-500">Aguardando o gerente de marketing aprovar ou pedir correção.</p>}

                {statusDaProducao(atual.status) === "em_producao" && (
                  <div>
                    <div className="text-xs font-semibold text-gray-700 mb-1">Captação</div>
                    <div className="flex gap-2 flex-wrap">
                      {MARCOS.map((m) => (
                        <button key={m.id} type="button" disabled={ocupado} aria-pressed={!!atual.marcos[m.id]} className={atual.marcos[m.id] ? `${BTN} bg-gray-800 text-white` : BTN_NEUTRO} onClick={() => executar(() => marcarMarcoAction(atual.id, m.id))}>
                          {atual.marcos[m.id] ? "✓ " : ""}
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-gray-500">
                    Responsável
                    <select value={edicao.responsavelId} onChange={(e) => setEdicao((x) => ({ ...x, responsavelId: e.target.value }))} className={`${CAMPO} w-full mt-1`}>
                      <option value="">—</option>
                      {responsaveis.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] text-gray-500">
                    Prazo de entrega
                    <input type="date" value={edicao.prazo} onChange={(e) => setEdicao((x) => ({ ...x, prazo: e.target.value }))} className={`${CAMPO} w-full mt-1`} />
                  </label>
                </div>
                {(edicao.responsavelId !== (atual.responsavelId ?? "") || edicao.prazo !== (atual.prazo ?? "")) && (
                  <button type="button" disabled={ocupado} className={`${BTN_PRINCIPAL} self-start`} onClick={() => executar(() => salvarProducaoAction(atual.id, edicao))}>
                    Salvar responsável e prazo
                  </button>
                )}
              </>
            )}

            <div>
              <div className="text-xs font-semibold text-gray-700 mb-1">Histórico</div>
              {atual.historico.length === 0 && <p className="text-[11px] text-gray-400">Sem registros ainda.</p>}
              <ol className="flex flex-col gap-1.5">
                {atual.historico.map((h) => (
                  <li key={h.id} className="text-[11px] text-gray-700 bg-gray-50 rounded-lg px-3 py-2">
                    <span className="text-gray-400">{dataHora(h.quando)}</span> · <strong>{h.quem ?? "Sistema"}</strong>{" "}
                    {h.para && h.de ? `${labelProducao(h.de)} → ${labelProducao(h.para)}` : h.para ? "criou a produção" : ""}
                    {h.comentario && <div className="text-gray-600 mt-0.5">{h.comentario}</div>}
                    {h.link && linkValido(h.link) && (
                      <a href={h.link} target="_blank" rel="noreferrer" className="text-primary underline">
                        abrir o material desta versão
                      </a>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* o que o passo pede */}
      {passo && passoCard && pede && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
            <h4 className="text-base font-bold text-gray-900">{pede.titulo}</h4>
            <p className="text-xs text-gray-500">
              {passoCard.peca} · {passoCard.demandaTitulo}
            </p>
            {pede.link && (
              <label className="text-xs text-gray-600">
                {pede.link}
                <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/..." className={`${CAMPO} w-full mt-1`} />
                {passo.para === "concluido" && <span className="block text-[11px] text-gray-400 mt-1">Confira no Drive se o link abre para o corretor.</span>}
              </label>
            )}
            {pede.texto && (
              <label className="text-xs text-gray-600">
                {pede.texto.rotulo}
                <textarea value={comentario} maxLength={1000} onChange={(e) => setComentario(e.target.value)} className={`${CAMPO} w-full mt-1 min-h-[70px]`} />
              </label>
            )}
            {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN_NEUTRO} onClick={() => (setPasso(null), setErro(""))} disabled={ocupado}>
                Voltar
              </button>
              <button type="button" className={BTN_PRINCIPAL} disabled={!passoPronto || ocupado} onClick={() => executar(() => mudarStatusProducaoAction(passo.id, passo.para, { comentario, link }), () => setPasso(null))}>
                {ocupado ? "Aguarde..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {nova && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
            <h4 className="text-base font-bold text-gray-900">Nova produção</h4>
            <label className="text-xs text-gray-600">
              Demanda
              <select value={form.ordemId} onChange={(e) => setForm((f) => ({ ...f, ordemId: e.target.value }))} className={`${CAMPO} w-full mt-1`}>
                <option value="">Escolha a demanda...</option>
                {demandas.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.rotulo}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-gray-600">
              O que será produzido
              <input list="pecas-producao" value={form.peca} onChange={(e) => setForm((f) => ({ ...f, peca: e.target.value }))} placeholder="Ex.: Reels" className={`${CAMPO} w-full mt-1`} />
              <datalist id="pecas-producao">
                {PECA_TIPOS_SUGESTOES.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-gray-600">
                Responsável
                <select value={form.responsavelId} onChange={(e) => setForm((f) => ({ ...f, responsavelId: e.target.value }))} className={`${CAMPO} w-full mt-1`}>
                  <option value="">—</option>
                  {responsaveis.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nome}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-gray-600">
                Prazo
                <input type="date" value={form.prazo} onChange={(e) => setForm((f) => ({ ...f, prazo: e.target.value }))} className={`${CAMPO} w-full mt-1`} />
              </label>
            </div>
            {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN_NEUTRO} onClick={() => (setNova(false), setErro(""))} disabled={ocupado}>
                Voltar
              </button>
              <button type="button" className={BTN_PRINCIPAL} disabled={!form.ordemId || !form.peca.trim() || ocupado} onClick={() => executar(() => novaProducaoAction(form), () => setNova(false))}>
                Criar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
