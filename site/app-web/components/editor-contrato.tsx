"use client";

import { useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { blocoDaLinha, estrutura, mover, movidos, podeSoltar, renumerar, type Linha } from "@/lib/contratos/blocos";

// Editor do texto da minuta em blocos: cada cláusula é um cartão que se arrasta pelos 6 pontinhos; dentro dele os itens
// (com os incisos e alíneas) também se arrastam. Depois de mover, incluir ou remover, a numeração se acerta sozinha.

const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;
const MINI = "text-[11px] text-gray-600 border border-gray-200 rounded px-1.5 bg-white hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed";
const TIPO_ARRASTO = "application/x-bloco";

export type ItemParaSalvar = { i: number | null; texto: string; modelo?: number | null };
type Arrasto = { tipo: "clausula" | "linha"; ini: number; fim: number };

function Texto({ valor, aoMudar, desabilitado, classe }: { valor: string; aoMudar: (v: string) => void; desabilitado: boolean; classe?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(el.scrollHeight, 22)}px`;
  }, [valor]);
  return <textarea ref={ref} rows={1} value={valor} disabled={desabilitado} onChange={(e) => aoMudar(e.target.value)} className={`w-full resize-none overflow-hidden bg-transparent text-[13px] leading-relaxed text-gray-900 px-2 py-0.5 rounded border border-transparent hover:border-gray-200 focus:border-gray-400 focus:bg-white outline-none ${classe ?? ""}`} />;
}

export function EditorDocumento({
  numero,
  somenteLeitura,
  paragrafos,
  erroCarga,
  aoFechar,
  salvar,
  semPin = false
}: {
  numero: number;
  somenteLeitura: boolean;
  paragrafos: { texto: string; fixo: boolean }[] | null;
  erroCarga: string;
  aoFechar: () => void;
  salvar: (itens: ItemParaSalvar[], pin: string) => Promise<{ ok: true } | { ok: false; erro: string }>;
  semPin?: boolean;
}) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [historico, setHistorico] = useState<Linha[][]>([]);
  const [recolhidas, setRecolhidas] = useState<Set<number>>(new Set());
  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  const [aviso, setAviso] = useState("");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const proxima = useRef(0);

  useEffect(() => {
    if (!paragrafos) return;
    proxima.current = paragrafos.length;
    setLinhas(paragrafos.map((p, i) => ({ chave: i, i, texto: p.texto, original: p.texto, fixo: p.fixo })));
  }, [paragrafos]);

  const originais = paragrafos?.length ?? 0;
  const ordem = linhas?.flatMap((l) => (l.i === null ? [] : [l.i])) ?? [];
  const foraDoLugar = movidos(ordem);
  const alterados = linhas?.filter((l) => l.i !== null && l.texto !== l.original).length ?? 0;
  const incluidos = linhas?.filter((l) => l.i === null).length ?? 0;
  const removidos = linhas ? originais - ordem.length : 0;
  const mudou = alterados + incluidos + removidos + foraDoLugar.size > 0;
  const est = linhas ? estrutura(linhas) : { clausulas: [], fecho: 0 };

  // mudança de estrutura: guarda para desfazer, renumera e conta o que aconteceu
  function reorganizar(novas: Linha[], oQue: string) {
    if (!linhas) return;
    const r = renumerar(novas);
    setHistorico((h) => [...h.slice(-30), linhas]);
    setLinhas(r.linhas);
    const partes = [oQue];
    if (r.clausulas.length) partes.push(`renumeradas: ${r.clausulas.map((c) => `${c.de}ª → ${c.para}ª`).join(", ")}`);
    if (r.referencias) partes.push(`${r.referencias} menção(ões) a cláusulas ou itens atualizada(s)`);
    setAviso(partes.join(" · "));
  }

  function desfazer() {
    const antes = historico[historico.length - 1];
    if (!antes) return;
    setLinhas(antes);
    setHistorico((h) => h.slice(0, -1));
    setAviso("Desfeito.");
  }

  function mudarTexto(chave: number, texto: string) {
    // depois de digitar, o "desfazer" antigo apagaria o que foi digitado: descarta
    setHistorico([]);
    setLinhas((l) => l && l.map((x) => (x.chave === chave ? { ...x, texto } : x)));
  }

  const nova = (texto: string, modelo: number | null): Linha => ({ chave: proxima.current++, i: null, texto, original: null, fixo: false, modelo });

  function incluirAbaixo(k: number) {
    if (!linhas) return;
    setHistorico((h) => [...h.slice(-30), linhas]);
    setLinhas([...linhas.slice(0, k + 1), nova("", linhas[k].i ?? linhas[k].modelo ?? null), ...linhas.slice(k + 1)]);
  }

  function incluirClausula(c: { ini: number; fim: number }) {
    if (!linhas) return;
    const trecho = linhas.slice(c.ini, c.fim);
    const cab = trecho[0];
    const item = trecho.find((l) => /^\s*\d+\.\d+/.test(l.texto));
    // o título novo segue o padrão do contrato: "CLÁUSULA 3ª – ..." ou "3. ..."
    const titulo = /^\s*\d/.test(cab.texto) ? "0. DO (ESCREVA O TÍTULO)" : "CLÁUSULA 0ª – DO (ESCREVA O TÍTULO)";
    const bloco = [nova(titulo, cab.i ?? cab.modelo ?? null), nova("0.1. ", item?.i ?? item?.modelo ?? null)];
    reorganizar([...linhas.slice(0, c.fim), ...bloco, ...linhas.slice(c.fim)], "Cláusula incluída");
  }

  function remover(ini: number, fim: number, oQue: string) {
    if (!linhas) return;
    reorganizar([...linhas.slice(0, ini), ...linhas.slice(fim)], oQue);
  }

  function moverClausula(x: number, sentido: -1 | 1) {
    if (!linhas) return;
    const c = est.clausulas[x];
    const vizinha = est.clausulas[x + sentido];
    if (!vizinha) return;
    reorganizar(mover(linhas, c.ini, c.fim, sentido < 0 ? vizinha.ini : vizinha.fim), "Cláusula movida");
  }

  // ---- arrastar
  function comecar(e: DragEvent<HTMLElement>, a: Arrasto) {
    e.dataTransfer.setData(TIPO_ARRASTO, "1");
    e.dataTransfer.effectAllowed = "move";
    const bloco = e.currentTarget.closest("[data-bloco]");
    if (bloco) e.dataTransfer.setDragImage(bloco, 20, 12);
    setArrasto(a);
    setAlvo(null);
  }
  const soltarFim = () => {
    setArrasto(null);
    setAlvo(null);
  };
  const metadeDeBaixo = (e: DragEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientY > r.top + r.height / 2;
  };
  function sobre(e: DragEvent<HTMLElement>, destino: number) {
    if (!arrasto || !linhas) return;
    if (!podeSoltar(linhas, arrasto.ini, arrasto.fim, destino)) {
      setAlvo(null);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    setAlvo(destino);
  }
  function soltar(e: DragEvent<HTMLElement>) {
    e.preventDefault();
    if (arrasto && linhas && alvo !== null) reorganizar(mover(linhas, arrasto.ini, arrasto.fim, alvo), arrasto.tipo === "clausula" ? "Cláusula movida" : "Item movido");
    soltarFim();
  }

  function fechar() {
    if (mudou && !somenteLeitura && !window.confirm("Há alterações não salvas. Fechar mesmo assim?")) return;
    aoFechar();
  }

  async function gravar() {
    if (!linhas) return;
    setErro("");
    setSalvando(true);
    try {
      const r = await salvar(
        linhas.map((l) => ({ i: l.i, texto: l.texto, ...(l.i === null ? { modelo: l.modelo ?? null } : {}) })),
        pin
      );
      if (!r.ok) setErro(r.erro);
    } catch {
      setErro("Não foi possível salvar agora. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  }

  const arrastada = (k: number) => !!arrasto && k >= arrasto.ini && k < arrasto.fim;
  const marca = (l: Linha) => (l.i === null || l.texto !== l.original ? "border-gray-800 bg-gray-50" : l.i !== null && foraDoLugar.has(l.i) ? "border-sky-500 bg-sky-50/40" : "border-transparent");

  // Uma linha do texto. comPontinhos: pode ser arrastada (itens e parágrafos dentro de uma cláusula).
  function linha(k: number, comPontinhos: boolean) {
    const l = linhas![k];
    const podeArrastar = comPontinhos && !somenteLeitura && !l.fixo;
    const bloco = podeArrastar ? blocoDaLinha(linhas!, k) : null;
    const temTabela = !!bloco && linhas!.slice(bloco.ini, bloco.fim).some((x) => x.fixo);
    return (
      <div
        key={l.chave}
        data-bloco
        onDragOver={(e) => arrasto?.tipo === "linha" && sobre(e, metadeDeBaixo(e) ? k + 1 : k)}
        className={`group flex items-start gap-1 border-l-2 ${marca(l)} ${arrastada(k) ? "opacity-40" : ""} ${arrasto?.tipo === "linha" && alvo === k ? "shadow-[0_-2px_0_0_#0284c7]" : ""} ${arrasto?.tipo === "linha" && alvo === k + 1 ? "shadow-[0_2px_0_0_#0284c7]" : ""}`}
      >
        <span
          draggable={podeArrastar}
          onDragStart={(e) => bloco && comecar(e, { tipo: "linha", ...bloco })}
          onDragEnd={soltarFim}
          title={podeArrastar ? (bloco && bloco.fim - bloco.ini > 1 ? "Arraste para mover o item com o que vem abaixo dele" : "Arraste para mover o parágrafo") : undefined}
          className={`w-4 shrink-0 text-center text-gray-400 select-none pt-0.5 ${podeArrastar ? "cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100" : "invisible"}`}
        >
          ⠿
        </span>
        <div className="flex-1 min-w-0">
          <Texto valor={l.texto} aoMudar={(v) => mudarTexto(l.chave, v)} desabilitado={somenteLeitura} classe={l.fixo ? "font-mono !text-[12px]" : ""} />
        </div>
        {!somenteLeitura && (
          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex gap-1 pt-0.5 pr-1 shrink-0">
            <button type="button" title={l.fixo ? "Parágrafo de tabela: só edita o texto" : "Incluir um parágrafo abaixo"} disabled={l.fixo} className={MINI} onClick={() => incluirAbaixo(k)}>
              + abaixo
            </button>
            <button type="button" title={l.fixo || temTabela ? "Tem tabela de dados bancários: não pode ser removido" : "Remover o parágrafo"} disabled={l.fixo} className={MINI} onClick={() => remover(k, k + 1, "Parágrafo removido")}>
              remover
            </button>
          </div>
        )}
      </div>
    );
  }

  function clausula(c: { ini: number; fim: number }, x: number) {
    const cab = linhas![c.ini];
    const recolhida = recolhidas.has(cab.chave);
    const temTabela = linhas!.slice(c.ini, c.fim).some((l) => l.fixo);
    const ultima = x === est.clausulas.length - 1;
    return (
      <div
        key={cab.chave}
        data-bloco
        onDragOver={(e) => arrasto?.tipo === "clausula" && sobre(e, metadeDeBaixo(e) ? c.fim : c.ini)}
        className={`border rounded-lg bg-white mb-2 ${arrastada(c.ini) && arrasto?.tipo === "clausula" ? "opacity-40" : ""} border-gray-200 ${arrasto?.tipo === "clausula" && alvo === c.ini ? "shadow-[0_-3px_0_0_#0284c7]" : ""} ${arrasto?.tipo === "clausula" && ultima && alvo === c.fim ? "shadow-[0_3px_0_0_#0284c7]" : ""}`}
      >
        <div
          onDragOver={(e) => arrasto?.tipo === "linha" && sobre(e, c.ini + 1)}
          className={`flex items-start gap-1 px-1 py-1 bg-gray-50 rounded-t-lg border-l-2 ${marca(cab)}`}
        >
          {!somenteLeitura && (
            <span draggable onDragStart={(e) => comecar(e, { tipo: "clausula", ini: c.ini, fim: c.fim })} onDragEnd={soltarFim} title="Arraste para mudar a cláusula de lugar" className="w-6 shrink-0 text-center text-base text-gray-500 cursor-grab active:cursor-grabbing select-none">
              ⠿
            </span>
          )}
          <div className="flex-1 min-w-0">
            <Texto valor={cab.texto} aoMudar={(v) => mudarTexto(cab.chave, v)} desabilitado={somenteLeitura} classe="font-semibold" />
          </div>
          <div className="flex gap-1 pt-0.5 shrink-0">
            {!somenteLeitura && (
              <>
                <button type="button" title="Subir a cláusula" disabled={x === 0} className={MINI} onClick={() => moverClausula(x, -1)}>
                  ↑
                </button>
                <button type="button" title="Descer a cláusula" disabled={ultima} className={MINI} onClick={() => moverClausula(x, 1)}>
                  ↓
                </button>
                <button type="button" title="Incluir uma cláusula depois desta" className={MINI} onClick={() => incluirClausula(c)}>
                  + cláusula
                </button>
                <button type="button" title={temTabela ? "Tem tabela de dados bancários: não pode ser removida" : "Remover a cláusula inteira"} disabled={temTabela} className={MINI} onClick={() => remover(c.ini, c.fim, "Cláusula removida")}>
                  remover
                </button>
              </>
            )}
            <button
              type="button"
              className={MINI}
              aria-expanded={!recolhida}
              onClick={() =>
                setRecolhidas((s) => {
                  const n = new Set(s);
                  if (recolhida) n.delete(cab.chave);
                  else n.add(cab.chave);
                  return n;
                })
              }
            >
              {recolhida ? "abrir" : "recolher"}
            </button>
          </div>
        </div>
        {!recolhida && <div className="py-1 pr-1">{Array.from({ length: c.fim - c.ini - 1 }, (_, j) => linha(c.ini + 1 + j, true))}</div>}
      </div>
    );
  }

  const inicio = est.clausulas[0]?.ini ?? linhas?.length ?? 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl h-[92vh] flex flex-col">
        <div className="px-5 py-3 border-b border-gray-200 flex items-start gap-3">
          <div className="flex-1">
            <h4 className="text-base font-bold text-gray-900">{somenteLeitura ? `Texto da versão ${numero}` : `Editar o texto da ${semPin ? "versão" : "minuta"} ${numero}`}</h4>
            <p className="text-[11px] text-gray-500">{somenteLeitura ? "Somente leitura." : `Arraste pelos ⠿ para mudar cláusulas e itens de lugar: a numeração se acerta sozinha. Ao salvar, vira a versão ${numero + 1}, com o seu nome${semPin ? "" : " e o PIN"}.`}</p>
          </div>
          <button type="button" className={BTN_NEUTRO} onClick={fechar}>
            Fechar
          </button>
        </div>

        {linhas && est.clausulas.length > 0 && (
          <div className="px-5 py-2 border-b border-gray-200 flex items-center gap-2 flex-wrap">
            <button type="button" className={BTN_NEUTRO} onClick={() => setRecolhidas(recolhidas.size ? new Set() : new Set(est.clausulas.map((c) => linhas[c.ini].chave)))}>
              {recolhidas.size ? "Abrir todas" : "Recolher cláusulas"}
            </button>
            {!somenteLeitura && (
              <>
                <button type="button" className={BTN_NEUTRO} disabled={!historico.length} onClick={desfazer}>
                  Desfazer
                </button>
                <button type="button" className={BTN_NEUTRO} title="Acerta a numeração de cláusulas e itens pela ordem atual" onClick={() => reorganizar(linhas, "Numeração conferida")}>
                  Renumerar
                </button>
              </>
            )}
            {aviso && <span className="text-[11px] text-sky-800 flex-1 min-w-[200px]">{aviso}</span>}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-3 bg-gray-50" onDrop={soltar} onDragOver={(e) => arrasto && alvo !== null && e.preventDefault()}>
          {erroCarga && <div className="text-xs text-red-700">{erroCarga}</div>}
          {!linhas && !erroCarga && <div className="text-xs text-gray-500">Abrindo o texto...</div>}
          {linhas && (
            <div className="max-w-3xl mx-auto">
              <div className="border border-gray-200 rounded-lg bg-white py-1 pr-1 mb-2">{Array.from({ length: inicio }, (_, k) => linha(k, false))}</div>
              {est.clausulas.map((c, x) => clausula(c, x))}
              {est.clausulas.length > 0 && est.fecho < linhas.length && (
                <div className="border border-gray-200 rounded-lg bg-white py-1 pr-1">
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 px-3 pt-1">Data e assinaturas (ficam no fim)</div>
                  {Array.from({ length: linhas.length - est.fecho }, (_, j) => linha(est.fecho + j, false))}
                </div>
              )}
            </div>
          )}
        </div>

        {!somenteLeitura && (
          <div className="px-5 py-3 border-t border-gray-200 flex items-center gap-3 flex-wrap">
            <span className="text-xs text-gray-600 flex-1 min-w-[200px]">{mudou ? `${alterados} alterado(s), ${incluidos} incluído(s), ${removidos} removido(s), ${foraDoLugar.size} movido(s)` : "Nenhuma alteração ainda."}</span>
            {erro && <span className="text-xs text-red-700 w-full order-last">{erro}</span>}
            {!semPin && <input
              className="w-24 border border-gray-300 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-primary"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Seu PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pin.length === 4 && mudou && !salvando) void gravar();
              }}
            />}
            <button type="button" className={`${BTN} bg-primary text-white`} disabled={!mudou || (!semPin && pin.length !== 4) || salvando} onClick={() => void gravar()}>
              {salvando ? "Salvando..." : `Salvar como ${semPin ? "versão" : "minuta"} ${numero + 1}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

