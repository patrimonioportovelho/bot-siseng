"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { ContratoTela } from "@/lib/contratos/servico";
import {
  abrirContratoAction,
  abrirVersaoAction,
  cancelarContratoAction,
  enviarVersaoAction,
  gerarDefinitivoAction,
  gerarMinutaAction,
  marcarAssinadoAction,
  reabrirContratoAction,
  salvarAjustesAction
} from "@/app/transacoes/[id]/contrato-actions";

const MAX_CLAUSULAS = 20;
const MAX_TEXTO = 1500;

const STATUS: Record<string, { rotulo: string; cor: string }> = {
  em_edicao: { rotulo: "Em edição", cor: "bg-amber-100 text-amber-800" },
  definitivo: { rotulo: "Definitivo — aguardando assinatura", cor: "bg-blue-100 text-blue-800" },
  assinado: { rotulo: "Assinado", cor: "bg-green-100 text-green-800" },
  cancelado: { rotulo: "Cancelado", cor: "bg-gray-200 text-gray-700" }
};

const EVENTO: Record<string, string> = {
  aberto: "abriu o contrato",
  ajustes_editados: "editou as cláusulas adicionais",
  minuta_gerada: "gerou uma minuta",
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
const fmtData = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR");

function detalheDoEvento(tipo: string, d: Record<string, unknown>): string {
  const partes: string[] = [];
  if (d.versao) partes.push(`versão ${d.versao}`);
  if (d.para) partes.push(`para ${d.para}${d.papel ? ` (${d.papel})` : ""} por ${d.canal === "email" ? "e-mail" : "WhatsApp"}`);
  if (Array.isArray(d.campos_alterados) && d.campos_alterados.length) partes.push(`mudou: ${(d.campos_alterados as string[]).join(", ")}`);
  if (tipo === "ajustes_editados") partes.push(`${(d.depois as string[] | undefined)?.length ?? 0} cláusula(s) adicional(is)`);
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

const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50";
const CAMPO = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary";

export function ContratoCV({ transacaoId, dados, podeEditar }: { transacaoId: string; dados: ContratoTela; podeEditar: boolean }) {
  const router = useRouter();
  const c = dados.contrato;
  const emEdicao = c?.status === "em_edicao";
  const [clausulas, setClausulas] = useState<string[]>(c?.ajustes.clausulas ?? []);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [pin, setPin] = useState("");
  const [motivo, setMotivo] = useState("");
  const [dataAss, setDataAss] = useState(new Date().toISOString().slice(0, 10));
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState("");
  const [verTudo, setVerTudo] = useState(false);

  const original = JSON.stringify(c?.ajustes.clausulas ?? []);
  const sujo = JSON.stringify(clausulas.map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean)) !== original;
  const ultima = dados.versoes[0];
  const temMinuta = dados.versoes.some((v) => v.tipo === "minuta");
  const nadaMudou = !!ultima && ultima.tipo === "minuta" && !dados.ajustesMudaram && (dados.mudancas?.length ?? 0) === 0;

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

  async function abrir(versaoId: string) {
    setMsg("");
    const janela = window.open("", "_blank");
    const r = await abrirVersaoAction(transacaoId, c!.id, versaoId);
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
      titulo: `Enviar ${ultima.tipo === "minuta" ? `a minuta ${ultima.numero}` : "o contrato definitivo"} a ${nome}`,
      texto: canal === "whatsapp" ? "Abre o WhatsApp com a mensagem e o link (vale por 72 horas). O envio fica registrado com o seu nome." : "Envia o link do documento por e-mail (vale por 72 horas). O envio fica registrado com o seu nome.",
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

  if (!c) {
    return (
      <section className="bg-white border border-gray-200 rounded-xl p-5 mt-6">
        {Cabecalho()}
        <p className="text-sm text-gray-600 mb-3">
          O contrato desta venda ainda não foi iniciado. Ao iniciar, cada edição, minuta, envio e geração do definitivo fica registrado com o nome de quem fez, protegido por PIN.
        </p>
        <Conferencia dados={dados} />
        {podeEditar ? (
          <button type="button" className={`${BTN} bg-primary text-white mt-3`} onClick={() => pedir({ titulo: "Iniciar o contrato", texto: "Digite o seu PIN para abrir o controle do contrato desta venda.", confirmar: "Iniciar contrato", executar: (p) => abrirContratoAction(transacaoId, p) })}>
            Iniciar contrato
          </button>
        ) : (
          <p className="text-xs text-gray-500 mt-3">Seu acesso permite apenas consultar.</p>
        )}
        {Modal()}
      </section>
    );
  }

  const st = STATUS[c.status] ?? { rotulo: c.status, cor: "bg-gray-100 text-gray-700" };
  const etapas = [
    { n: "Edição", ok: true },
    { n: "Minuta", ok: temMinuta },
    { n: "Envio", ok: dados.eventos.some((e) => e.tipo === "versao_enviada") },
    { n: "Definitivo", ok: c.status === "definitivo" || c.status === "assinado" },
    { n: "Assinado", ok: c.status === "assinado" }
  ];

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 mt-6 flex flex-col gap-5">
      <div>
        {Cabecalho()}
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs font-semibold rounded-full px-3 py-1 ${st.cor}`}>{st.rotulo}</span>
          <span className="text-xs text-gray-500">
            Aberto por {c.abertoPor ?? "—"} em {fmt(c.abertoEm)}
            {c.assinadoEm && ` · assinado em ${fmtData(c.assinadoEm)}${c.assinadoObs ? ` (${c.assinadoObs})` : ""}`}
          </span>
        </div>
        <ol className="flex items-center gap-1 mt-3 flex-wrap">
          {etapas.map((e, i) => (
            <li key={e.n} className="flex items-center gap-1">
              <span className={`text-[11px] rounded-full px-2.5 py-0.5 border ${e.ok ? "bg-primary text-white border-primary" : "bg-white text-gray-400 border-gray-200"}`}>{e.n}</span>
              {i < etapas.length - 1 && <span className="text-gray-300 text-xs">›</span>}
            </li>
          ))}
        </ol>
      </div>

      <Integridade dados={dados} />
      {msg && <div className="text-xs bg-gray-50 border border-gray-200 rounded-lg p-3 text-gray-700">{msg}</div>}

      <div>
        <h4 className="text-sm font-semibold text-gray-800 mb-2">Conferência dos dados</h4>
        <Conferencia dados={dados} />
        <p className="text-[11px] text-gray-400 mt-2">Os dados do contrato vêm desta transação, dos clientes e do imóvel. Para corrigir, edite o cadastro e volte aqui — a alteração fica registrada com o nome de quem editou.</p>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-gray-800 mb-1">Cláusulas adicionais e ajustes</h4>
        <p className="text-[11px] text-gray-500 mb-2">Entram numa “Cláusula 24ª” logo depois do foro. Cada alteração aqui é registrada com o seu nome.</p>
        <div className="flex flex-col gap-2">
          {clausulas.length === 0 && <p className="text-xs text-gray-400">Nenhuma cláusula adicional.</p>}
          {clausulas.map((t, i) => (
            <div key={i} className="flex gap-2 items-start">
              <span className="text-xs text-gray-500 pt-2 w-9 shrink-0">24.{i + 1}</span>
              <div className="flex-1">
                <textarea className={`${CAMPO} min-h-[60px]`} value={t} maxLength={MAX_TEXTO} disabled={!emEdicao || !podeEditar} onChange={(e) => setClausulas((l) => l.map((x, j) => (j === i ? e.target.value : x)))} />
                <div className="text-[10px] text-gray-400 text-right">{t.length}/{MAX_TEXTO}</div>
              </div>
              {emEdicao && podeEditar && (
                <button type="button" className="text-xs text-red-600 pt-2" onClick={() => setClausulas((l) => l.filter((_, j) => j !== i))}>
                  Remover
                </button>
              )}
            </div>
          ))}
        </div>
        {emEdicao && podeEditar && (
          <div className="flex gap-2 mt-2 flex-wrap">
            <button type="button" className={`${BTN} border border-gray-300 text-gray-700`} disabled={clausulas.length >= MAX_CLAUSULAS} onClick={() => setClausulas((l) => [...l, ""])}>
              + Adicionar cláusula
            </button>
            <button
              type="button"
              className={`${BTN} bg-primary text-white`}
              disabled={!sujo}
              onClick={() =>
                pedir({
                  titulo: "Salvar cláusulas adicionais",
                  texto: "Digite o seu PIN para registrar esta alteração.",
                  confirmar: "Salvar",
                  executar: (p) => salvarAjustesAction(transacaoId, c.id, clausulas.map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean), p)
                })
              }
            >
              Salvar ajustes
            </button>
            {sujo && <span className="text-xs text-amber-700 self-center">Há alterações não salvas.</span>}
          </div>
        )}
      </div>

      {ultima && (dados.mudancas?.length || dados.ajustesMudaram || dados.edicoes.length > 0 || dados.erroDados) ? (
        <div>
          <h4 className="text-sm font-semibold text-gray-800 mb-2">Mudou desde a versão {ultima.numero}</h4>
          {dados.erroDados && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-2">{dados.erroDados}</div>}
          {dados.ajustesMudaram && <p className="text-xs text-gray-700 mb-1">• As cláusulas adicionais foram alteradas.</p>}
          {dados.mudancas?.map((m) => (
            <div key={m.campo} className="text-xs text-gray-700 mb-1">
              • <strong>{m.campo}</strong>: <span className="line-through text-gray-400">{m.antes || "(vazio)"}</span> → {m.depois || "(vazio)"}
            </div>
          ))}
          {dados.edicoes.length > 0 && (
            <div className="mt-2 text-xs text-gray-600">
              <div className="font-semibold mb-1">Quem mexeu nos cadastros desde então</div>
              {dados.edicoes.map((e, i) => (
                <div key={i}>
                  {fmt(e.quando)} — {e.quem ?? "sistema"}: {e.o_que}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {podeEditar && (
        <div className="flex gap-2 flex-wrap">
          {emEdicao && (
            <>
              <button
                type="button"
                className={`${BTN} bg-primary text-white`}
                disabled={dados.conferencia.erros > 0 || sujo || nadaMudou}
                title={sujo ? "Salve os ajustes antes" : nadaMudou ? "Nada mudou desde a última minuta" : undefined}
                onClick={() => pedir({ titulo: "Gerar minuta", texto: "A minuta sai com a faixa “NÃO VÁLIDA PARA ASSINATURA” e o contrato continua aberto a novas edições.", confirmar: "Gerar minuta", executar: (p) => gerarMinutaAction(transacaoId, c.id, p) })}
              >
                Gerar minuta
              </button>
              <button
                type="button"
                className={`${BTN} bg-green-700 text-white`}
                disabled={dados.conferencia.erros > 0 || sujo || !temMinuta}
                title={!temMinuta ? "Gere e revise uma minuta antes" : sujo ? "Salve os ajustes antes" : undefined}
                onClick={() => pedir({ titulo: "Gerar o contrato definitivo", texto: "O definitivo sai sem a faixa de minuta, com código de verificação, e fecha a edição. Para mexer depois é preciso reabrir, com motivo.", confirmar: "Gerar definitivo", executar: (p) => gerarDefinitivoAction(transacaoId, c.id, p) })}
              >
                Gerar contrato definitivo
              </button>
            </>
          )}
          {c.status === "definitivo" && (
            <>
              <button type="button" className={`${BTN} bg-primary text-white`} onClick={() => pedir({ titulo: "Marcar como assinado", texto: "Use depois que as partes assinarem (a integração de assinatura eletrônica ainda não está ligada).", campo: "assinatura", confirmar: "Marcar assinado", executar: (p, x) => marcarAssinadoAction(transacaoId, c.id, x.data, x.obs, p) })}>
                Marcar como assinado
              </button>
              <button type="button" className={`${BTN} border border-gray-300 text-gray-700`} onClick={() => pedir({ titulo: "Reabrir para edição", texto: "Volta o contrato para edição. O definitivo anterior continua guardado no histórico.", campo: "motivo", confirmar: "Reabrir", executar: (p, x) => reabrirContratoAction(transacaoId, c.id, x.motivo, p) })}>
                Reabrir para edição
              </button>
            </>
          )}
          {c.status === "cancelado" && (
            <button type="button" className={`${BTN} border border-gray-300 text-gray-700`} onClick={() => pedir({ titulo: "Reativar contrato", campo: "motivo", confirmar: "Reativar", executar: (p, x) => reabrirContratoAction(transacaoId, c.id, x.motivo, p) })}>
              Reativar contrato
            </button>
          )}
          {(c.status === "em_edicao" || c.status === "definitivo") && (
            <button type="button" className={`${BTN} border border-red-200 text-red-700`} onClick={() => pedir({ titulo: "Cancelar contrato", texto: "Os documentos e o histórico continuam guardados.", campo: "motivo", confirmar: "Cancelar contrato", executar: (p, x) => cancelarContratoAction(transacaoId, c.id, x.motivo, p) })}>
              Cancelar contrato
            </button>
          )}
        </div>
      )}
      {podeEditar && emEdicao && dados.conferencia.erros > 0 && <p className="text-xs text-red-700 -mt-3">Corrija os itens em vermelho para poder gerar.</p>}

      <div>
        <h4 className="text-sm font-semibold text-gray-800 mb-2">Versões geradas</h4>
        {dados.versoes.length === 0 ? (
          <p className="text-xs text-gray-400">Nenhuma versão gerada ainda.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {dados.versoes.map((v) => (
              <div key={v.id} className="border border-gray-200 rounded-lg p-3 flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-[200px]">
                  <div className="text-sm font-semibold text-gray-800">
                    {v.tipo === "minuta" ? `Minuta ${v.numero}` : `Contrato definitivo (v${v.numero})`}
                    {v.numero === ultima?.numero && <span className="ml-2 text-[10px] bg-primary/10 text-primary rounded-full px-2 py-0.5">mais recente</span>}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    {v.por ?? "—"} · {fmt(v.em)} · .{v.extensao} · código {v.hashDados.slice(0, 12).toUpperCase()}
                  </div>
                </div>
                <button type="button" className={`${BTN} border border-gray-300 text-gray-700`} onClick={() => void abrir(v.id)}>
                  Abrir
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {ultima && c.status !== "cancelado" && (
        <div>
          <h4 className="text-sm font-semibold text-gray-800 mb-1">Enviar {ultima.tipo === "minuta" ? `a minuta ${ultima.numero}` : "o contrato definitivo"}</h4>
          <p className="text-[11px] text-gray-500 mb-2">Só clientes e corretores desta transação. O link vale por 72 horas e cada envio fica registrado com o seu nome.</p>
          {dados.destinatarios.length === 0 ? (
            <p className="text-xs text-gray-400">Sem destinatários cadastrados.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {dados.destinatarios.map((d) => (
                <div key={`${d.tipo}-${d.id}`} className="flex items-center gap-2 flex-wrap text-sm">
                  <span className="flex-1 min-w-[180px] text-gray-800">
                    {d.nome} <span className="text-[11px] text-gray-500">· {d.papel}</span>
                  </span>
                  {podeEditar ? (
                    <>
                      <button type="button" className={`${BTN} border border-green-300 text-green-800`} disabled={!d.whatsapp} title={d.whatsapp ? undefined : "Sem telefone válido"} onClick={() => enviar(d.tipo, d.id, d.nome, "whatsapp")}>
                        WhatsApp
                      </button>
                      <button type="button" className={`${BTN} border border-blue-300 text-blue-800`} disabled={!d.email} title={d.email ? undefined : "Sem e-mail"} onClick={() => enviar(d.tipo, d.id, d.nome, "email")}>
                        E-mail
                      </button>
                    </>
                  ) : null}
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
            <button type="button" className="text-xs text-primary underline" onClick={() => setVerTudo((v) => !v)}>
              {verTudo ? "Mostrar menos" : `Ver tudo (${dados.eventos.length})`}
            </button>
          )}
        </div>
        <ol className="flex flex-col gap-1.5">
          {(verTudo ? dados.eventos : dados.eventos.slice(0, 6)).map((e) => (
            <li key={e.seq} className="text-xs text-gray-700">
              <span className="text-gray-400">{fmt(e.ts)}</span> — <strong>{e.quem ?? "sistema"}</strong> {EVENTO[e.tipo] ?? e.tipo}
              {detalheDoEvento(e.tipo, e.detalhe) && <span className="text-gray-500"> ({detalheDoEvento(e.tipo, e.detalhe)})</span>}
            </li>
          ))}
        </ol>
      </div>

      {dados.antigos.length > 0 && (
        <p className="text-[11px] text-gray-400">
          Esta transação também tem {dados.antigos.length} contrato(s) gerado(s) antes do controle por PIN (em Configurações → Documentos gerados).
        </p>
      )}
      {Modal()}
    </section>
  );

  function Cabecalho() {
    return <h3 className="text-base font-bold text-gray-900 mb-2">Contrato de Compra e Venda</h3>;
  }

  function Modal() {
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
            <button type="button" className={`${BTN} border border-gray-300 text-gray-700`} onClick={() => setPedido(null)} disabled={ocupado}>
              Voltar
            </button>
            <button type="button" className={`${BTN} bg-primary text-white`} disabled={ocupado || pin.length !== 4 || (pedido.campo === "motivo" && motivo.trim().length < 10)} onClick={() => void confirmar()}>
              {ocupado ? "Aguarde..." : pedido.confirmar}
            </button>
          </div>
          <p className="text-[11px] text-gray-400">Esqueceu o PIN? Em “Meu PIN”, no topo do sistema, dá para redefinir por e-mail.</p>
        </div>
      </div>
    );
  }
}

function Conferencia({ dados }: { dados: ContratoTela }) {
  return (
    <ul className="flex flex-col gap-1">
      {dados.conferencia.itens.map((i, k) => (
        <li key={k} className={`text-xs rounded-lg px-3 py-1.5 border ${i.nivel === "erro" ? "bg-red-50 border-red-200 text-red-800" : i.nivel === "aviso" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-green-50 border-green-200 text-green-800"}`}>
          {i.nivel === "erro" ? "✕ " : i.nivel === "aviso" ? "! " : "✓ "}
          {i.texto}
        </li>
      ))}
    </ul>
  );
}

function Integridade({ dados }: { dados: ContratoTela }) {
  if (!dados.cadeia) return null;
  return dados.cadeia.ok ? (
    <div className="text-[11px] text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-1.5">✓ Histórico íntegro: {dados.cadeia.eventos} registros encadeados, nenhuma alteração fora do sistema detectada.</div>
  ) : (
    <div className="text-xs text-red-800 bg-red-50 border border-red-300 rounded-lg px-3 py-2 font-semibold">
      ⚠ Histórico adulterado no registro {dados.cadeia.quebraEm}: {dados.cadeia.motivo}. Avise a diretoria.
    </div>
  );
}
