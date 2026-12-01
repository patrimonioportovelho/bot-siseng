"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ContratoTela } from "@/lib/contratos/servico";
import {
  abrirContratoAction,
  abrirVersaoAction,
  cancelarContratoAction,
  enviarVersaoAction,
  gerarDefinitivoAction,
  gerarMinutaAction,
  lerTextoAction,
  marcarAssinadoAction,
  reabrirContratoAction,
  salvarEdicaoAction
} from "@/app/transacoes/[id]/contrato-actions";

const STATUS: Record<string, string> = {
  em_edicao: "Em edição",
  definitivo: "Definitivo — aguardando assinatura",
  assinado: "Assinado",
  cancelado: "Cancelado"
};

const EVENTO: Record<string, string> = {
  aberto: "abriu o contrato",
  minuta_gerada: "gerou uma minuta a partir do cadastro",
  minuta_editada: "editou o texto da minuta",
  definitivo_gerado: "gerou o contrato definitivo",
  versao_aberta: "abriu uma versão",
  versao_enviada: "enviou uma versão",
  envio_falhou: "tentou enviar, mas o e-mail não saiu",
  reaberto: "reabriu para edição",
  reativado: "reativou o contrato",
  cancelado: "cancelou o contrato",
  assinado_manual: "marcou como assinado"
};

const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtSeg = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtData = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

function detalheDoEvento(d: Record<string, unknown>): string {
  const partes: string[] = [];
  if (d.versao) partes.push(`versão ${d.versao}`);
  if (d.formato) partes.push(String(d.formato).toUpperCase());
  if (d.para) partes.push(`para ${d.para}${d.papel ? ` (${d.papel})` : ""} por ${d.canal === "email" ? "e-mail" : "WhatsApp"}`);
  if (typeof d.alterados === "number") {
    const l = [`${d.alterados} parágrafo(s) alterado(s)`];
    if (d.incluidos) l.push(`${d.incluidos} incluído(s)`);
    if (d.removidos) l.push(`${d.removidos} removido(s)`);
    partes.push(l.join(", "));
  }
  if (Array.isArray(d.campos_alterados) && d.campos_alterados.length) partes.push(`cadastro mudou: ${(d.campos_alterados as string[]).join(", ")}`);
  if (d.descartou_edicoes) partes.push("descartou edições de texto anteriores");
  if (d.motivo) partes.push(`motivo: ${d.motivo}`);
  if (d.data) partes.push(`data: ${fmtData(String(d.data))}`);
  if (d.obs) partes.push(`obs: ${d.obs}`);
  return partes.join(" · ");
}

type RespAcao = { ok: true } | { ok: false; erro: string };
type Pedido = {
  titulo: string;
  texto?: string;
  campo?: "motivo" | "assinatura";
  confirmar: string;
  abrirJanela?: boolean;
  executar: (pin: string, extra: { motivo: string; data: string; obs: string }, janela: Window | null) => Promise<RespAcao>;
};

const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_PRINCIPAL = `${BTN} bg-primary text-white`;
const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;
const CAMPO = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary";

export function ContratoCV({ transacaoId, dados, podeEditar }: { transacaoId: string; dados: ContratoTela; podeEditar: boolean }) {
  const router = useRouter();
  const c = dados.contrato;
  const emEdicao = c?.status === "em_edicao";
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [pin, setPin] = useState("");
  const [motivo, setMotivo] = useState("");
  const [dataAss, setDataAss] = useState(new Date().toISOString().slice(0, 10));
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");
  const [verTudo, setVerTudo] = useState(false);
  const [editor, setEditor] = useState<{ versaoId: string; numero: number; somenteLeitura: boolean } | null>(null);
  const [alteracoesAbertas, setAlteracoesAbertas] = useState<string | null>(null);

  const ultima = dados.versoes[0];
  const temMinuta = dados.versoes.some((v) => v.tipo === "minuta");
  const cadastroMudou = (dados.cadastro?.mudancas.length ?? 0) > 0;

  function pedir(p: Pedido) {
    setPedido(p);
    setPin("");
    setMotivo("");
    setObs("");
    setErro("");
  }

  async function confirmar() {
    if (!pedido) return;
    setErro("");
    // abre a aba já no clique (senão o navegador bloqueia a janela aberta depois da resposta do servidor)
    const janela = pedido.abrirJanela ? window.open("", "_blank") : null;
    setOcupado(true);
    try {
      const r = await pedido.executar(pin, { motivo, data: dataAss, obs }, janela);
      if (!r.ok) {
        janela?.close();
        setErro(r.erro);
        return;
      }
      setPedido(null);
      router.refresh();
    } catch {
      janela?.close();
      setErro("Não foi possível concluir agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function abrir(versaoId: string, formato: "docx" | "pdf") {
    setMsg("");
    const janela = window.open("", "_blank");
    const r = await abrirVersaoAction(transacaoId, c!.id, versaoId, formato);
    if (r.ok) {
      if (janela) janela.location.href = r.url;
      else window.location.href = r.url;
      router.refresh();
    } else {
      janela?.close();
      setMsg(r.erro);
    }
  }

  function enviar(tipo: "cliente" | "corretor", id: string, nome: string, canal: "whatsapp" | "email") {
    if (!ultima) return;
    pedir({
      titulo: `Enviar ${ultima.tipo === "minuta" ? `a minuta ${ultima.numero}` : "o contrato definitivo"} em PDF a ${nome}`,
      texto: canal === "whatsapp" ? "Abre o WhatsApp com a mensagem e o link do PDF (vale por 72 horas). O envio fica registrado com o seu nome." : "Envia o link do PDF por e-mail (vale por 72 horas). O envio fica registrado com o seu nome.",
      confirmar: canal === "whatsapp" ? "Abrir WhatsApp" : "Enviar e-mail",
      abrirJanela: canal === "whatsapp",
      executar: async (p, _x, janela) => {
        const r = await enviarVersaoAction(transacaoId, c!.id, { versaoId: ultima.id, tipo, id, canal }, p);
        if (!r.ok) return r;
        if (r.whatsappUrl) {
          if (janela) janela.location.href = r.whatsappUrl;
          else window.location.href = r.whatsappUrl;
        } else setMsg("E-mail enviado.");
        return { ok: true };
      }
    });
  }

  function cabecalho() {
    return <h3 className="text-base font-bold text-gray-900 mb-2">Contrato de Compra e Venda</h3>;
  }

  if (!c) {
    return (
      <section className="bg-white border border-gray-200 rounded-xl p-5 mt-6">
        {cabecalho()}
        <p className="text-sm text-gray-600 mb-3">O contrato desta venda ainda não foi iniciado. Ao iniciar, cada geração, edição de texto, envio e o definitivo ficam registrados com o nome de quem fez, protegidos por PIN.</p>
        {listaConferencia(dados)}
        {podeEditar ? (
          <button type="button" className={`${BTN_PRINCIPAL} mt-3`} onClick={() => pedir({ titulo: "Iniciar o contrato", texto: "Digite o seu PIN para abrir o controle do contrato desta venda.", confirmar: "Iniciar contrato", executar: (p) => abrirContratoAction(transacaoId, p) })}>
            Iniciar contrato
          </button>
        ) : (
          <p className="text-xs text-gray-500 mt-3">Seu acesso permite apenas consultar.</p>
        )}
        {modal()}
      </section>
    );
  }

  const etapas = [
    { n: "Edição", ok: true },
    { n: "Minuta", ok: temMinuta },
    { n: "Envio", ok: dados.eventos.some((e) => e.tipo === "versao_enviada") },
    { n: "Definitivo", ok: c.status === "definitivo" || c.status === "assinado" },
    { n: "Assinado", ok: c.status === "assinado" }
  ];
  const errosConf = dados.conferencia.erros > 0;

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 mt-6 flex flex-col gap-5">
      <div>
        {cabecalho()}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold rounded-full px-3 py-1 bg-gray-100 text-gray-800">{STATUS[c.status] ?? c.status}</span>
          <span className="text-xs text-gray-500">
            Aberto por {c.abertoPor ?? "—"} em {fmt(c.abertoEm)}
            {c.assinadoEm && ` · assinado em ${fmtData(c.assinadoEm)}${c.assinadoObs ? ` (${c.assinadoObs})` : ""}`}
          </span>
        </div>
        <ol className="flex items-center gap-1 mt-3 flex-wrap">
          {etapas.map((e, i) => (
            <li key={e.n} className="flex items-center gap-1">
              <span className={`text-[11px] rounded-full px-2.5 py-0.5 border ${e.ok ? "bg-gray-800 text-white border-gray-800" : "bg-white text-gray-400 border-gray-200"}`}>{e.n}</span>
              {i < etapas.length - 1 && <span className="text-gray-300 text-xs">›</span>}
            </li>
          ))}
        </ol>
      </div>

      {dados.cadeia &&
        (dados.cadeia.ok ? (
          <p className="text-[11px] text-gray-500">✓ Histórico íntegro: {dados.cadeia.eventos} registros encadeados, nenhuma alteração fora do sistema detectada.</p>
        ) : (
          <div className="text-xs text-red-800 bg-red-50 border border-red-300 rounded-lg px-3 py-2 font-semibold">
            ⚠ Histórico adulterado no registro {dados.cadeia.quebraEm}: {dados.cadeia.motivo}. Avise a diretoria.
          </div>
        ))}
      {msg && <div className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-3 text-gray-700">{msg}</div>}

      <div>
        <h4 className="text-sm font-semibold text-gray-800 mb-2">Conferência dos dados</h4>
        {listaConferencia(dados)}
        <p className="text-[11px] text-gray-400 mt-2">Nome, CPF, e-mail e demais dados das pessoas são corrigidos no próprio cadastro (a alteração fica registrada lá). O texto do contrato pode ser ajustado em “Editar texto”.</p>
      </div>

      {ultima && dados.cadastro && (cadastroMudou || dados.cadastro.edicoes.length > 0 || dados.cadastro.erroDados) && (
        <div className="border border-gray-200 rounded-lg p-3">
          <h4 className="text-sm font-semibold text-gray-800">Mudou no cadastro depois da versão {ultima.numero}</h4>
          <p className="text-[11px] text-gray-500 mb-2">A versão {ultima.numero} foi gerada em {fmtSeg(ultima.em)} por {ultima.por ?? "—"}.</p>
          {dados.cadastro.erroDados && <div className="text-xs text-red-700 mb-2">{dados.cadastro.erroDados}</div>}
          {dados.cadastro.mudancas.map((m) => (
            <div key={m.campo} className="text-xs text-gray-700 mb-1">
              • <strong>{m.campo}</strong>: <span className="line-through text-gray-400">{m.antes || "(vazio)"}</span> → {m.depois || "(vazio)"}
            </div>
          ))}
          {dados.cadastro.edicoes.length > 0 && (
            <div className="mt-2 text-xs text-gray-600">
              <div className="font-semibold mb-1">Quem mexeu e quando</div>
              {dados.cadastro.edicoes.map((e, i) => (
                <div key={i} className="mb-0.5">
                  {fmtSeg(e.quando)} — {e.quem ?? "sistema"}: {e.o_que}
                  {e.detalhes.map((d) => (
                    <div key={d} className="pl-4 text-gray-800">
                      {d}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {cadastroMudou && emEdicao && <p className="text-[11px] text-gray-500 mt-2">A minuta não muda sozinha. Ajuste o texto em “Editar texto” ou use “Atualizar pelo cadastro” (refaz a minuta do zero e descarta o texto editado à mão).</p>}
        </div>
      )}

      {podeEditar && (
        <div className="flex gap-2 flex-wrap items-center">
          {emEdicao && !ultima && (
            <button type="button" className={BTN_PRINCIPAL} disabled={errosConf} onClick={() => pedir({ titulo: "Gerar a minuta", texto: "A minuta nasce do cadastro desta venda, com a faixa “NÃO VÁLIDA PARA ASSINATURA”. Depois dá para editar o texto dentro do sistema.", confirmar: "Gerar minuta", executar: (p) => gerarMinutaAction(transacaoId, c.id, p) })}>
              Gerar minuta
            </button>
          )}
          {emEdicao && ultima && (
            <>
              <button type="button" className={BTN_NEUTRO} onClick={() => setEditor({ versaoId: ultima.id, numero: ultima.numero, somenteLeitura: false })}>
                Editar texto
              </button>
              <button
                type="button"
                className={BTN_NEUTRO}
                disabled={errosConf || !cadastroMudou}
                title={!cadastroMudou ? "O cadastro não mudou desde a última versão" : undefined}
                onClick={() => pedir({ titulo: "Atualizar a minuta pelo cadastro", texto: "A nova minuta é refeita do zero a partir do cadastro: o texto editado à mão nas versões anteriores NÃO é reaproveitado (continua guardado no histórico).", confirmar: "Atualizar minuta", executar: (p) => gerarMinutaAction(transacaoId, c.id, p) })}
              >
                Atualizar pelo cadastro
              </button>
              <button
                type="button"
                className={BTN_PRINCIPAL}
                disabled={errosConf || !temMinuta}
                title={!temMinuta ? "Gere e revise uma minuta antes" : undefined}
                onClick={() => pedir({ titulo: "Gerar o contrato definitivo", texto: `O definitivo nasce do texto da versão ${ultima.numero} (sem a faixa de minuta, com código de verificação) e fecha a edição. Para mexer depois é preciso reabrir, com motivo.${cadastroMudou ? " Atenção: o cadastro mudou depois dessa versão." : ""}`, confirmar: "Gerar definitivo", executar: (p) => gerarDefinitivoAction(transacaoId, c.id, p) })}
              >
                Gerar contrato definitivo
              </button>
            </>
          )}
          {c.status === "definitivo" && (
            <>
              <button type="button" className={BTN_PRINCIPAL} onClick={() => pedir({ titulo: "Marcar como assinado", texto: "Use depois que as partes assinarem (a assinatura eletrônica ainda não está integrada). A data da assinatura é lançada agora, manualmente.", campo: "assinatura", confirmar: "Marcar assinado", executar: (p, x) => marcarAssinadoAction(transacaoId, c.id, x.data, x.obs, p) })}>
                Marcar como assinado
              </button>
              <button type="button" className={BTN_NEUTRO} onClick={() => pedir({ titulo: "Reabrir para edição", texto: "Volta o contrato para edição. O definitivo anterior continua guardado no histórico.", campo: "motivo", confirmar: "Reabrir", executar: (p, x) => reabrirContratoAction(transacaoId, c.id, x.motivo, p) })}>
                Reabrir para edição
              </button>
            </>
          )}
          {c.status === "cancelado" && (
            <button type="button" className={BTN_NEUTRO} onClick={() => pedir({ titulo: "Reativar contrato", campo: "motivo", confirmar: "Reativar", executar: (p, x) => reabrirContratoAction(transacaoId, c.id, x.motivo, p) })}>
              Reativar contrato
            </button>
          )}
          {(c.status === "em_edicao" || c.status === "definitivo") && (
            <button type="button" className="text-xs text-gray-500 hover:text-red-700 underline ml-auto" onClick={() => pedir({ titulo: "Cancelar contrato", texto: "Os documentos e o histórico continuam guardados.", campo: "motivo", confirmar: "Cancelar contrato", executar: (p, x) => cancelarContratoAction(transacaoId, c.id, x.motivo, p) })}>
              Cancelar contrato
            </button>
          )}
        </div>
      )}
      {podeEditar && emEdicao && errosConf && <p className="text-xs text-red-700 -mt-3">Corrija os itens marcados com ✕ para poder gerar.</p>}

      <div>
        <h4 className="text-sm font-semibold text-gray-800 mb-2">Versões</h4>
        {dados.versoes.length === 0 ? (
          <p className="text-xs text-gray-400">Nenhuma versão gerada ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {dados.versoes.map((v) => {
              const maisRecente = v.numero === ultima?.numero;
              const editavel = maisRecente && emEdicao && podeEditar;
              return (
                <div key={v.id} className="border border-gray-200 rounded-lg p-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <button type="button" className="flex-1 min-w-[220px] text-left" onClick={() => setEditor({ versaoId: v.id, numero: v.numero, somenteLeitura: !editavel })}>
                      <div className="text-sm font-semibold text-gray-800">
                        {v.tipo === "minuta" ? `Minuta ${v.numero}` : `Contrato definitivo (versão ${v.numero})`}
                        {maisRecente && <span className="ml-2 text-[10px] bg-gray-100 text-gray-700 rounded-full px-2 py-0.5 font-medium">mais recente</span>}
                        {v.origem === "edicao" && <span className="ml-2 text-[10px] text-gray-500 font-normal">texto editado</span>}
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {v.por ?? "—"} · gerada em {fmtSeg(v.em)}
                        {v.codigo ? ` · código ${v.codigo}` : ""}
                      </div>
                    </button>
                    <button type="button" className={BTN_NEUTRO} onClick={() => void abrir(v.id, "docx")}>
                      Word
                    </button>
                    <button type="button" className={BTN_NEUTRO} disabled={!v.temPdf} onClick={() => void abrir(v.id, "pdf")}>
                      PDF
                    </button>
                    <button type="button" className={BTN_NEUTRO} onClick={() => setEditor({ versaoId: v.id, numero: v.numero, somenteLeitura: !editavel })}>
                      {editavel ? "Editar texto" : "Ver texto"}
                    </button>
                  </div>
                  {v.alteracoes && v.alteracoes.length > 0 && (
                    <div className="mt-2">
                      <button type="button" className="text-[11px] text-gray-500 underline" onClick={() => setAlteracoesAbertas((a) => (a === v.id ? null : v.id))}>
                        {alteracoesAbertas === v.id ? "Esconder alterações" : `Ver o que mudou em relação à versão anterior (${v.alteracoes.length})`}
                      </button>
                      {alteracoesAbertas === v.id && (
                        <div className="mt-2 flex flex-col gap-2">
                          {v.alteracoes.map((a, i) => (
                            <div key={i} className="text-xs border-l-2 border-gray-300 pl-3">
                              {a.antes && <div className="text-gray-400 line-through">{a.antes}</div>}
                              {a.depois && <div className="text-gray-800">{a.depois}</div>}
                              {!a.depois && <div className="text-gray-500 italic">(parágrafo removido)</div>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {ultima && c.status !== "cancelado" && podeEditar && (
        <div>
          <h4 className="text-sm font-semibold text-gray-800 mb-1">Enviar {ultima.tipo === "minuta" ? `a minuta ${ultima.numero}` : "o contrato definitivo"} em PDF</h4>
          <p className="text-[11px] text-gray-500 mb-2">Só clientes e corretores desta transação. O link do PDF vale por 72 horas e cada envio fica registrado com o seu nome.</p>
          {dados.destinatarios.length === 0 ? (
            <p className="text-xs text-gray-400">Sem destinatários cadastrados.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {dados.destinatarios.map((d) => (
                <div key={`${d.tipo}-${d.id}`} className="flex items-center gap-2 flex-wrap text-sm">
                  <span className="flex-1 min-w-[180px] text-gray-800">
                    {d.nome} <span className="text-[11px] text-gray-500">· {d.papel}</span>
                  </span>
                  <button type="button" className={BTN_NEUTRO} disabled={!d.whatsapp} title={d.whatsapp ? undefined : "Sem telefone válido"} onClick={() => enviar(d.tipo, d.id, d.nome, "whatsapp")}>
                    WhatsApp
                  </button>
                  <button type="button" className={BTN_NEUTRO} disabled={!d.email} title={d.email ? undefined : "Sem e-mail"} onClick={() => enviar(d.tipo, d.id, d.nome, "email")}>
                    E-mail
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-sm font-semibold text-gray-800">Linha do tempo</h4>
          {dados.eventos.length > 6 && (
            <button type="button" className="text-xs text-gray-500 underline" onClick={() => setVerTudo((v) => !v)}>
              {verTudo ? "Mostrar menos" : `Ver tudo (${dados.eventos.length})`}
            </button>
          )}
        </div>
        <ol className="flex flex-col gap-1.5">
          {(verTudo ? dados.eventos : dados.eventos.slice(0, 6)).map((e) => (
            <li key={e.seq} className="text-xs text-gray-700">
              <span className="text-gray-400">{fmtSeg(e.ts)}</span> — <strong>{e.quem ?? "sistema"}</strong> {EVENTO[e.tipo] ?? e.tipo}
              {detalheDoEvento(e.detalhe) && <span className="text-gray-500"> ({detalheDoEvento(e.detalhe)})</span>}
            </li>
          ))}
        </ol>
      </div>

      {dados.antigos.length > 0 && <p className="text-[11px] text-gray-400">Esta transação também tem {dados.antigos.length} contrato(s) gerado(s) antes do controle por PIN (em Configurações → Documentos gerados).</p>}

      {editor && c && (
        <EditorTexto
          transacaoId={transacaoId}
          contratoId={c.id}
          versaoId={editor.versaoId}
          numero={editor.numero}
          somenteLeitura={editor.somenteLeitura}
          aoFechar={() => setEditor(null)}
          aoSalvar={() => {
            setEditor(null);
            router.refresh();
          }}
        />
      )}
      {modal()}
    </section>
  );

  function modal() {
    if (!pedido) return null;
    return (
      <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
        <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
          <h4 className="text-base font-bold text-gray-900">{pedido.titulo}</h4>
          {pedido.texto && <p className="text-xs text-gray-600">{pedido.texto}</p>}
          {pedido.campo === "motivo" && (
            <div>
              <label className="text-xs text-gray-600 block mb-1">Motivo (obrigatório)</label>
              <textarea className={`${CAMPO} min-h-[70px]`} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          )}
          {pedido.campo === "assinatura" && (
            <>
              <div>
                <label className="text-xs text-gray-600 block mb-1">Data da assinatura</label>
                <input type="date" className={CAMPO} value={dataAss} onChange={(e) => setDataAss(e.target.value)} />
              </div>
              <div>
                <label className="text-xs text-gray-600 block mb-1">Observação (opcional)</label>
                <input className={CAMPO} value={obs} maxLength={500} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: assinado no cartório, todas as partes" />
              </div>
            </>
          )}
          <div>
            <label className="text-xs text-gray-600 block mb-1">Seu PIN</label>
            <input
              className={CAMPO}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pin.length === 4 && !ocupado) void confirmar();
              }}
              placeholder="••••"
            />
          </div>
          {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
          <div className="flex justify-end gap-2">
            <button type="button" className={BTN_NEUTRO} onClick={() => setPedido(null)} disabled={ocupado}>
              Voltar
            </button>
            <button type="button" className={BTN_PRINCIPAL} disabled={ocupado || pin.length !== 4 || (pedido.campo === "motivo" && motivo.trim().length < 10)} onClick={() => void confirmar()}>
              {ocupado ? "Aguarde..." : pedido.confirmar}
            </button>
          </div>
          <p className="text-[11px] text-gray-400">Esqueceu o PIN? Em “Meu PIN”, no topo do sistema, dá para redefinir por e-mail.</p>
        </div>
      </div>
    );
  }
}

function listaConferencia(dados: ContratoTela) {
  return (
    <ul className="flex flex-col gap-1">
      {dados.conferencia.itens.map((i, k) => (
        <li key={k} className={`text-xs ${i.nivel === "erro" ? "text-red-700 font-medium" : i.nivel === "aviso" ? "text-gray-700" : "text-gray-500"}`}>
          <span className={`inline-block w-4 ${i.nivel === "erro" ? "text-red-600" : i.nivel === "aviso" ? "text-amber-600" : "text-gray-400"}`}>{i.nivel === "erro" ? "✕" : i.nivel === "aviso" ? "!" : "✓"}</span>
          {i.texto}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Editor do texto da minuta: cada parágrafo é um campo; as edições viram uma nova minuta (com PIN e registro).
// ---------------------------------------------------------------------------------------------------------
type Linha = { chave: number; i: number | null; texto: string; original: string | null; fixo: boolean };

function Auto({ valor, aoMudar, desabilitado, fixo }: { valor: string; aoMudar: (v: string) => void; desabilitado: boolean; fixo: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(el.scrollHeight, 22)}px`;
  }, [valor]);
  return <textarea ref={ref} rows={1} value={valor} disabled={desabilitado} onChange={(e) => aoMudar(e.target.value)} className={`w-full resize-none overflow-hidden bg-transparent text-[13px] leading-relaxed text-gray-900 px-2 py-0.5 rounded border border-transparent hover:border-gray-200 focus:border-gray-400 focus:bg-white outline-none ${fixo ? "font-mono text-[12px]" : ""}`} />;
}

function EditorTexto({ transacaoId, contratoId, versaoId, numero, somenteLeitura, aoFechar, aoSalvar }: { transacaoId: string; contratoId: string; versaoId: string; numero: number; somenteLeitura: boolean; aoFechar: () => void; aoSalvar: () => void }) {
  const [linhas, setLinhas] = useState<Linha[] | null>(null);
  const [erroCarga, setErroCarga] = useState("");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [totalOriginal, setTotalOriginal] = useState(0);
  const proxima = useRef(0);

  useEffect(() => {
    let vivo = true;
    void lerTextoAction(contratoId, versaoId).then((r) => {
      if (!vivo) return;
      if (!r.ok) {
        setErroCarga(r.erro);
        return;
      }
      setTotalOriginal(r.paragrafos.length);
      setLinhas(r.paragrafos.map((p, i) => ({ chave: proxima.current++, i, texto: p.texto, original: p.texto, fixo: p.fixo })));
    });
    return () => {
      vivo = false;
    };
  }, [contratoId, versaoId]);

  const alterados = linhas?.filter((l) => l.i !== null && l.texto !== l.original).length ?? 0;
  const incluidos = linhas?.filter((l) => l.i === null).length ?? 0;
  const mantidos = linhas?.filter((l) => l.i !== null).length ?? 0;
  const removidos = linhas ? totalOriginal - mantidos : 0;
  const mudou = alterados + incluidos + removidos > 0;

  function fechar() {
    if (mudou && !somenteLeitura && !window.confirm("Há alterações não salvas. Fechar mesmo assim?")) return;
    aoFechar();
  }

  async function salvar() {
    if (!linhas) return;
    setErro("");
    setSalvando(true);
    try {
      const r = await salvarEdicaoAction(
        transacaoId,
        contratoId,
        numero,
        linhas.map((l) => ({ i: l.i, texto: l.texto })),
        pin
      );
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      aoSalvar();
    } catch {
      setErro("Não foi possível salvar agora. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  }

  const mudar = (chave: number, texto: string) => setLinhas((l) => l && l.map((x) => (x.chave === chave ? { ...x, texto } : x)));
  const incluir = (chave: number) => setLinhas((l) => {
    if (!l) return l;
    const k = l.findIndex((x) => x.chave === chave);
    return [...l.slice(0, k + 1), { chave: proxima.current++, i: null, texto: "", original: null, fixo: false }, ...l.slice(k + 1)];
  });
  const remover = (chave: number) => setLinhas((l) => l && l.filter((x) => x.chave !== chave));

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-4xl h-[92vh] flex flex-col">
        <div className="px-5 py-3 border-b border-gray-200 flex items-start gap-3">
          <div className="flex-1">
            <h4 className="text-base font-bold text-gray-900">{somenteLeitura ? `Texto da versão ${numero}` : `Editar o texto da minuta ${numero}`}</h4>
            <p className="text-[11px] text-gray-500">
              {somenteLeitura ? "Somente leitura." : `Ao salvar, o texto vira a minuta ${numero + 1}, com o seu nome e o PIN. A minuta ${numero} continua guardada e o que você mudar fica registrado.`}
            </p>
          </div>
          <button type="button" className={BTN_NEUTRO} onClick={fechar}>
            Fechar
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3 bg-gray-50">
          {erroCarga && <div className="text-xs text-red-700">{erroCarga}</div>}
          {!linhas && !erroCarga && <div className="text-xs text-gray-500">Abrindo o texto...</div>}
          {linhas && (
            <div className="bg-white border border-gray-200 rounded-lg p-3 max-w-3xl mx-auto">
              {linhas.map((l) => {
                const alterado = l.i === null || l.texto !== l.original;
                return (
                  <div key={l.chave} className={`group relative flex items-start gap-1 border-l-2 ${alterado ? "border-gray-800 bg-gray-50" : "border-transparent"}`}>
                    <div className="flex-1 min-w-0">
                      <Auto valor={l.texto} aoMudar={(v) => mudar(l.chave, v)} desabilitado={somenteLeitura} fixo={l.fixo} />
                    </div>
                    {!somenteLeitura && (
                      <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 flex gap-1 pt-0.5 pr-1 shrink-0">
                        <button type="button" title={l.fixo ? "Parágrafo de tabela: só edita o texto" : "Incluir um parágrafo abaixo"} disabled={l.fixo} className="text-[11px] text-gray-600 border border-gray-200 rounded px-1.5 disabled:opacity-30" onClick={() => incluir(l.chave)}>
                          + abaixo
                        </button>
                        <button type="button" title={l.fixo ? "Parágrafo de tabela: não pode ser removido" : "Remover o parágrafo"} disabled={l.fixo} className="text-[11px] text-gray-600 border border-gray-200 rounded px-1.5 disabled:opacity-30" onClick={() => remover(l.chave)}>
                          remover
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {!somenteLeitura && (
          <div className="px-5 py-3 border-t border-gray-200 flex items-center gap-3 flex-wrap">
            <span className="text-xs text-gray-600 flex-1 min-w-[200px]">{mudou ? `${alterados} alterado(s), ${incluidos} incluído(s), ${removidos} removido(s)` : "Nenhuma alteração ainda."}</span>
            {erro && <span className="text-xs text-red-700 w-full order-last">{erro}</span>}
            <input
              className="w-24 border border-gray-300 rounded-lg px-3 py-1.5 text-sm outline-none focus:border-primary"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Seu PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && pin.length === 4 && mudou && !salvando) void salvar();
              }}
            />
            <button type="button" className={BTN_PRINCIPAL} disabled={!mudou || pin.length !== 4 || salvando} onClick={() => void salvar()}>
              {salvando ? "Salvando..." : `Salvar como minuta ${numero + 1}`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
