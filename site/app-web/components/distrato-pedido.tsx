"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { decidirDistratoAction } from "@/app/transacoes/distrato-actions";
import { MINIMO_CARACTERES_CONDICOES } from "@/lib/transacoes/distrato-opcoes";

export type PedidoNaVenda = {
  id: string;
  status: string;
  condicoes: string;
  solicitadoEm: string;
  solicitadoPor: string | null;
  decididoEm: string | null;
  decididoPor: string | null;
  resposta: string | null;
};
export type FinanciamentoDoPedido = { avaliacaoId: string; avaliacaoCodigo: string | null; clienteNome: string | null; statusAndamento: string };

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

const ROTULO: Record<string, string> = { aceito: "Aceito", recusado: "Recusado", cancelado: "Cancelado pelo corretor" };

// Faixa no topo da venda: o pedido de distrato do corretor (com as condições dele) e a decisão do administrativo.
export function DistratoPedido({ transacaoId, pedidos, financiamentos, podeDecidir }: { transacaoId: string; pedidos: PedidoNaVenda[]; financiamentos: FinanciamentoDoPedido[]; podeDecidir: boolean }) {
  const router = useRouter();
  const [modo, setModo] = useState<"aceitar" | "recusar" | null>(null);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  const aberto = pedidos.find((p) => p.status === "pendente") ?? null;
  const encerrados = pedidos.filter((p) => p.status !== "pendente");
  if (!aberto && encerrados.length === 0) return null;

  function decidir(aceitar: boolean) {
    setErro(null);
    iniciar(async () => {
      const r = await decidirDistratoAction(transacaoId, aceitar, texto);
      if (!r.ok) return setErro(r.erro);
      setModo(null);
      setTexto("");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3 mb-4">
      {aberto && (
        <div className="bg-red-50 border border-red-300 rounded-xl p-4 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold uppercase text-white bg-red-600 rounded-full px-2 py-0.5">Distrato</span>
            <span className="font-semibold text-red-700">
              Pedido de distrato de {aberto.solicitadoPor ?? "corretor"} em {quando(aberto.solicitadoEm)} — aguardando decisão
            </span>
          </div>
          <div className="mt-2 text-[11px] font-semibold text-gray-600">Condições do distrato informadas pelo corretor</div>
          <div className="mt-0.5 text-gray-800 whitespace-pre-wrap bg-white border border-red-100 rounded-lg px-3 py-2">{aberto.condicoes}</div>

          {financiamentos.length > 0 && (
            <div className="mt-2 text-gray-700">
              <span className="font-semibold">Financiamento ligado a esta venda (já avisado):</span>{" "}
              {financiamentos.map((f, i) => (
                <span key={f.avaliacaoId}>
                  {i > 0 && " · "}
                  <Link href={`/financiamento/${f.avaliacaoId}`} className="underline">
                    {f.avaliacaoCodigo ?? "avaliação"}
                    {f.clienteNome ? ` — ${f.clienteNome}` : ""}
                  </Link>{" "}
                  ({f.statusAndamento})
                </span>
              ))}
            </div>
          )}

          {podeDecidir ? (
            modo === null ? (
              <div className="flex gap-2 mt-3 flex-wrap">
                <button type="button" onClick={() => setModo("aceitar")} className="text-xs bg-red-600 text-white rounded-lg px-4 py-1.5 font-semibold hover:opacity-90">
                  Aceitar distrato
                </button>
                <button type="button" onClick={() => setModo("recusar")} className="text-xs bg-white border border-gray-300 text-gray-700 rounded-lg px-4 py-1.5 hover:bg-gray-50">
                  Recusar
                </button>
              </div>
            ) : (
              <div className="mt-3 bg-white border border-gray-200 rounded-lg p-3">
                {modo === "aceitar" ? (
                  <>
                    <div className="font-semibold text-gray-800">Confirmar o distrato?</div>
                    <p className="text-[11px] text-gray-500 mt-0.5 mb-2">
                      O Status da venda passa para <strong>Distrato</strong> e o Andamento para <strong>Cancelado</strong>. O Financeiro não é mexido sozinho: confira recebimento, rateio e repasses do honorário.
                    </p>
                    <label className="text-[11px] text-gray-600 block mb-1">Observação para o corretor (opcional)</label>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-gray-800">Recusar o pedido</div>
                    <p className="text-[11px] text-gray-500 mt-0.5 mb-2">A venda volta ao Status de antes do pedido e o corretor vê o motivo no portal.</p>
                    <label className="text-[11px] text-gray-600 block mb-1">Motivo da recusa (obrigatório, mínimo {MINIMO_CARACTERES_CONDICOES} caracteres)</label>
                  </>
                )}
                <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={2000} className="w-full text-xs border border-gray-300 rounded-lg px-3 py-2 outline-none focus:border-primary" />
                {erro && <div className="text-red-700 mt-1">{erro}</div>}
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => decidir(modo === "aceitar")}
                    disabled={pendente}
                    className={`text-xs rounded-lg px-4 py-1.5 font-semibold text-white disabled:opacity-50 ${modo === "aceitar" ? "bg-red-600" : "bg-gray-700"}`}
                  >
                    {pendente ? "Salvando..." : modo === "aceitar" ? "Confirmar distrato" : "Confirmar recusa"}
                  </button>
                  <button type="button" onClick={() => { setModo(null); setErro(null); setTexto(""); }} disabled={pendente} className="text-xs border border-gray-300 bg-white text-gray-600 rounded-lg px-3 py-1.5">
                    Voltar
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="mt-2 text-[11px] text-gray-500">Quem decide é o administrativo com acesso de edição em Compra e Venda.</div>
          )}
        </div>
      )}

      {encerrados.length > 0 && (
        <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 text-xs">
          <div className="font-semibold text-gray-700 mb-1">Pedidos de distrato anteriores</div>
          <ul className="flex flex-col gap-2">
            {encerrados.map((p) => (
              <li key={p.id} className="bg-white border border-gray-100 rounded-lg px-3 py-2">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <span className="text-gray-800">
                    <strong>{ROTULO[p.status] ?? p.status}</strong>
                    {p.decididoPor ? ` por ${p.decididoPor}` : ""}
                    {p.decididoEm ? ` em ${quando(p.decididoEm)}` : ""}
                  </span>
                  <span className="text-gray-400">pedido de {p.solicitadoPor ?? "corretor"} em {quando(p.solicitadoEm)}</span>
                </div>
                <div className="text-[11px] text-gray-600 mt-1 whitespace-pre-wrap">Condições: {p.condicoes}</div>
                {p.resposta && <div className="text-[11px] text-gray-600 mt-0.5 whitespace-pre-wrap">Resposta: {p.resposta}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
