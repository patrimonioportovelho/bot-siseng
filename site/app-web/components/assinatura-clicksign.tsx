"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AssinaturaTela } from "@/lib/contratos/servico";
import {
  abrirAssinadoAction,
  atualizarAssinaturaAction,
  cancelarEnvioAssinaturaAction,
  enviarAssinaturaAction,
  reenviarConvitesAction,
  testarClicksignAction
} from "@/app/transacoes/[id]/contrato-actions";
import { QUALIFICACOES, problemasDoEnvio, problemasDoSignatario, type SignatarioForm } from "@/lib/contratos/signatarios";

type RespAcao = { ok: true } | { ok: false; erro: string };
type Pedir = (p: { titulo: string; texto?: string; campo?: "motivo"; confirmar: string; executar: (pin: string, extra: { motivo: string }) => Promise<RespAcao> }) => void;

const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_PRINCIPAL = `${BTN} bg-primary text-white`;
const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;
const CAMPO = "border border-gray-300 rounded-lg px-2 py-1.5 text-xs outline-none focus:border-primary bg-white min-w-0 w-full";

const testemunhaVazia = (): SignatarioForm => ({ nome: "", email: "", cpf: "", telefone: "", nascimento: "", papel: "Testemunha", role: "witness", canal: "email" });
const emBranco = (s: SignatarioForm) => s.role === "witness" && !s.nome.trim() && !s.email.trim() && !s.cpf.trim() && !s.telefone.trim();
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function AssinaturaClicksign({ transacaoId, contratoId, status, dados, podeEditar, pedir }: { transacaoId: string; contratoId: string; status: string; dados: AssinaturaTela; podeEditar: boolean; pedir: Pedir }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [lista, setLista] = useState<(SignatarioForm & { incluir: boolean })[]>([]);
  const [msg, setMsg] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  function preparar() {
    setMsg(null);
    setLista([...dados.sugeridos, testemunhaVazia(), testemunhaVazia()].map((s) => ({ ...s, incluir: !s.opcional })));
    setAberto(true);
  }
  const mudar = (i: number, campo: keyof SignatarioForm | "incluir", valor: string | boolean) => setLista((l) => l.map((s, k) => (k === i ? { ...s, [campo]: valor, ...(campo === "role" ? { papel: QUALIFICACOES.find((q) => q.id === valor)?.rotulo ?? s.papel } : {}) } : s)));
  const escolhidos = lista.filter((s) => s.incluir && !emBranco(s));
  const problemas = problemasDoEnvio(escolhidos);

  async function rodar(fn: () => Promise<{ ok: boolean; erro?: string; aviso?: string; url?: string }>, sucesso?: string) {
    setMsg(null);
    setOcupado(true);
    try {
      const r = await fn();
      if (!r.ok) setMsg({ texto: r.erro ?? "Não consegui agora.", erro: true });
      else if (r.aviso || sucesso) setMsg({ texto: r.aviso ?? sucesso!, erro: false });
      router.refresh();
    } catch {
      setMsg({ texto: "Não foi possível concluir agora. Tente de novo.", erro: true });
    } finally {
      setOcupado(false);
    }
  }

  async function abrirPdf() {
    const janela = window.open("", "_blank");
    const r = await abrirAssinadoAction(transacaoId, contratoId);
    if (r.ok) {
      if (janela) janela.location.href = r.url;
      else window.location.href = r.url;
    } else {
      janela?.close();
      setMsg({ texto: r.erro, erro: true });
    }
  }

  const envio = dados.envio;
  return (
    <div className="border border-gray-200 rounded-lg p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="text-sm font-semibold text-gray-800">
          Assinatura eletrônica (Clicksign)
          {dados.teste && <span className="ml-2 text-[10px] font-semibold rounded-full px-2 py-0.5 bg-amber-100 text-amber-900">AMBIENTE DE TESTE — sem validade jurídica</span>}
        </h4>
        {podeEditar && dados.configurado && status !== "assinado" && (
          <button type="button" className="text-[11px] text-gray-500 underline" disabled={ocupado} onClick={() => void rodar(() => testarClicksignAction(transacaoId, contratoId))}>
            Testar conexão (não envia nada)
          </button>
        )}
      </div>

      {!dados.configurado && <p className="text-xs text-gray-600">Ainda não configurada: falta o token da Clicksign na Vercel. Enquanto isso, continue com “Marcar como assinado”.</p>}
      {msg && <div className={`text-xs rounded-lg p-2.5 border ${msg.erro ? "bg-red-50 border-red-200 text-red-700" : "bg-gray-50 border-gray-200 text-gray-700"}`}>{msg.texto}</div>}
      {envio?.aviso && <div className="text-xs rounded-lg p-2.5 border bg-amber-50 border-amber-200 text-amber-900">{envio.aviso}</div>}

      {envio && (envio.status === "enviado" || envio.status === "assinado") && (
        <>
          <p className="text-[11px] text-gray-500">
            Versão {envio.versao} enviada em {dataHora(envio.em)} por {envio.por ?? "—"}.
          </p>
          <ul className="flex flex-col gap-1">
            {envio.signatarios.map((s, i) => (
              <li key={i} className="text-xs text-gray-700 flex items-center gap-2 flex-wrap">
                <span className={`w-4 ${s.assinado_em ? "text-green-700" : s.recusou ? "text-red-600" : "text-gray-400"}`}>{s.assinado_em ? "✓" : s.recusou ? "✕" : "…"}</span>
                <span className="flex-1 min-w-[180px]">
                  {s.nome} <span className="text-[11px] text-gray-500">· {s.papel} · {s.canal === "email" ? s.email : "WhatsApp"}</span>
                </span>
                <span className="text-[11px] text-gray-500">{s.assinado_em ? `assinou em ${dataHora(s.assinado_em)}` : s.recusou ? `recusou: ${s.recusou}` : envio.status === "assinado" ? "sem registro individual" : "aguardando"}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-2 flex-wrap">
            {envio.status === "assinado" && envio.temPdf && (
              <button type="button" className={BTN_PRINCIPAL} onClick={() => void abrirPdf()}>
                Abrir PDF assinado
              </button>
            )}
            {podeEditar && envio.status === "enviado" && (
              <>
                <button type="button" className={BTN_PRINCIPAL} disabled={ocupado} onClick={() => void rodar(() => atualizarAssinaturaAction(transacaoId, contratoId), "Situação atualizada.")}>
                  {ocupado ? "Aguarde..." : "Atualizar situação"}
                </button>
                <button type="button" className={BTN_NEUTRO} onClick={() => pedir({ titulo: "Reenviar os convites", texto: "A Clicksign envia de novo o pedido de assinatura a quem falta.", confirmar: "Reenviar", executar: (pin) => reenviarConvitesAction(transacaoId, contratoId, pin) })}>
                  Reenviar convites
                </button>
                <button type="button" className="text-xs text-gray-500 hover:text-red-700 underline ml-auto" onClick={() => pedir({ titulo: "Cancelar o envio para assinatura", texto: "Cancela o documento na Clicksign (as assinaturas já feitas deixam de valer) e o contrato volta para definitivo.", campo: "motivo", confirmar: "Cancelar envio", executar: (pin, x) => cancelarEnvioAssinaturaAction(transacaoId, contratoId, x.motivo, pin) })}>
                  Cancelar envio
                </button>
              </>
            )}
          </div>
        </>
      )}

      {status === "definitivo" && dados.pendente.length > 0 && (
        <p className="text-xs rounded-lg p-2.5 border bg-amber-50 border-amber-200 text-amber-900">
          <strong>Envio travado.</strong> O cadastro mudou depois do contrato definitivo ({dados.pendente.join(", ")}). Use “Reabrir para edição”, atualize o contrato e gere o definitivo de novo.
        </p>
      )}

      {status === "definitivo" && podeEditar && dados.configurado && !aberto && (
        <button type="button" className={`${BTN_PRINCIPAL} self-start`} disabled={dados.pendente.length > 0} onClick={preparar}>
          Enviar para assinatura
        </button>
      )}

      {status === "definitivo" && aberto && dados.pendente.length === 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] text-gray-600">
            Confira quem vai assinar. Depois de enviado, não dá para trocar ninguém sem cancelar o envio. O que você mudar aqui vale só para este envio (o cadastro não muda). Quem está desmarcado não assina. Testemunha deixada em branco fica de fora. WhatsApp é cobrado à parte pela Clicksign.
          </p>
          {lista.map((s, i) => {
            const erros = s.incluir && !emBranco(s) ? problemasDoSignatario(s) : [];
            return (
              <div key={i} className={`border rounded-lg p-2 flex flex-col gap-1.5 ${erros.length ? "border-red-300" : "border-gray-200"} ${s.incluir ? "" : "opacity-50"}`}>
                <div className="flex items-center gap-2">
                  <input type="checkbox" checked={s.incluir} onChange={(e) => mudar(i, "incluir", e.target.checked)} aria-label="Incluir no envio" />
                  <input className={CAMPO} placeholder="Nome completo" value={s.nome} onChange={(e) => mudar(i, "nome", e.target.value)} />
                  <select className={`${CAMPO} !w-40`} value={s.role} onChange={(e) => mudar(i, "role", e.target.value)} aria-label="Assina como">
                    {QUALIFICACOES.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.rotulo}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
                  <input className={CAMPO} placeholder="E-mail" value={s.email} onChange={(e) => mudar(i, "email", e.target.value)} />
                  <input className={CAMPO} placeholder="CPF" value={s.cpf} onChange={(e) => mudar(i, "cpf", e.target.value)} />
                  <input className={CAMPO} placeholder="WhatsApp com DDD" value={s.telefone} onChange={(e) => mudar(i, "telefone", e.target.value)} />
                  <select className={CAMPO} value={s.canal} onChange={(e) => mudar(i, "canal", e.target.value)} aria-label="Recebe e confirma por">
                    <option value="email">Recebe por e-mail</option>
                    <option value="whatsapp">Recebe por WhatsApp</option>
                  </select>
                </div>
                {erros.length > 0 && <div className="text-[11px] text-red-700">{erros.join(" · ")}</div>}
              </div>
            );
          })}
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" className={BTN_NEUTRO} onClick={() => setLista((l) => [...l, { ...testemunhaVazia(), incluir: true }])}>
              + Pessoa
            </button>
            <button type="button" className={`${BTN_NEUTRO} ml-auto`} onClick={() => setAberto(false)}>
              Fechar
            </button>
            <button
              type="button"
              className={BTN_PRINCIPAL}
              disabled={problemas.length > 0}
              onClick={() =>
                pedir({
                  titulo: `Enviar para ${escolhidos.length} pessoas assinarem`,
                  texto: `${escolhidos.map((s) => `${s.nome.trim()} (${s.papel})`).join(", ")}. ${dados.teste ? "Envio de teste, sem validade jurídica." : "O envio tem validade jurídica."}`,
                  confirmar: "Enviar para assinatura",
                  executar: async (pin) => {
                    const r = await enviarAssinaturaAction(transacaoId, contratoId, escolhidos.map(({ incluir: _, ...s }) => s), pin);
                    if (r.ok) {
                      setAberto(false);
                      setMsg({ texto: r.aviso ?? "Enviado. Os convites de assinatura foram disparados pela Clicksign.", erro: false });
                    }
                    return r;
                  }
                })
              }
            >
              Conferi, enviar
            </button>
          </div>
          {problemas.length > 0 && <p className="text-[11px] text-red-700">{problemas.join(" ")}</p>}
        </div>
      )}
    </div>
  );
}
