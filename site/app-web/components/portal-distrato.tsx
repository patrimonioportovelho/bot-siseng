"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { solicitarDistratoAction, cancelarPedidoDistratoAction } from "@/app/portal/compra-venda/distrato-actions";
import { MINIMO_CARACTERES_CONDICOES } from "@/lib/transacoes/distrato-opcoes";

export type PedidoNoPortal = {
  status: "pendente" | "aceito" | "recusado" | "cancelado";
  condicoes: string;
  solicitadoEm: string;
  decididoEm: string | null;
  resposta: string | null;
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric" });

// Bloco dentro do cartão do negócio no portal: pedir o distrato, ou acompanhar o pedido já feito.
export function PortalDistrato({ transacaoId, podePedir, pedido }: { transacaoId: string; podePedir: boolean; pedido: PedidoNoPortal | null }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, iniciar] = useTransition();

  function enviar() {
    setErro(null);
    iniciar(async () => {
      const r = await solicitarDistratoAction(transacaoId, texto);
      if (!r.ok) return setErro(r.erro);
      setAberto(false);
      setTexto("");
      router.refresh();
    });
  }

  function desistir() {
    setErro(null);
    iniciar(async () => {
      const r = await cancelarPedidoDistratoAction(transacaoId);
      if (!r.ok) return setErro(r.erro);
      router.refresh();
    });
  }

  if (pedido?.status === "pendente") {
    return (
      <div className="mt-3 border border-red-200 bg-red-50 rounded-lg p-3 text-xs">
        <div className="font-semibold text-red-700">Distrato solicitado em {data(pedido.solicitadoEm)} — aguardando o administrativo</div>
        <div className="text-gray-700 mt-1 whitespace-pre-wrap">{pedido.condicoes}</div>
        <button type="button" onClick={desistir} disabled={pendente} className="mt-2 text-[11px] border border-gray-300 bg-white text-gray-600 rounded-lg px-3 py-1 hover:bg-gray-50 disabled:opacity-50">
          {pendente ? "Cancelando..." : "Cancelar o pedido"}
        </button>
        {erro && <div className="text-red-700 mt-2">{erro}</div>}
      </div>
    );
  }

  return (
    <div className="mt-3">
      {pedido?.status === "recusado" && (
        <div className="border border-amber-200 bg-amber-50 rounded-lg p-3 text-xs mb-2">
          <div className="font-semibold text-amber-800">Pedido de distrato recusado{pedido.decididoEm ? ` em ${data(pedido.decididoEm)}` : ""}</div>
          {pedido.resposta && <div className="text-gray-700 mt-1 whitespace-pre-wrap">{pedido.resposta}</div>}
        </div>
      )}
      {pedido?.status === "aceito" && (
        <div className="border border-red-200 bg-red-50 rounded-lg p-3 text-xs">
          <div className="font-semibold text-red-700">Distrato aceito{pedido.decididoEm ? ` em ${data(pedido.decididoEm)}` : ""}</div>
          {pedido.resposta && <div className="text-gray-700 mt-1 whitespace-pre-wrap">{pedido.resposta}</div>}
        </div>
      )}
      {podePedir && !aberto && (
        <button type="button" onClick={() => setAberto(true)} className="text-[11px] border border-red-200 text-red-600 rounded-lg px-3 py-1.5 hover:bg-red-50">
          Solicitar distrato
        </button>
      )}
      {podePedir && aberto && (
        <div className="border border-gray-200 rounded-lg p-3 bg-gray-50">
          <label className="text-xs font-semibold text-gray-700 block mb-1">Condições do distrato</label>
          <p className="text-[11px] text-gray-500 mb-2">
            Conte o que foi combinado entre as partes: motivo, devolução de valores, multa, prazos. O administrativo lê isto dentro do contrato.
          </p>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={5}
            maxLength={4000}
            placeholder="Ex.: comprador desistiu por não ter o financiamento aprovado; devolução do sinal de R$ ... em ... dias, sem multa."
            className="w-full text-xs border border-gray-300 rounded-lg px-3 py-2 outline-none focus:border-primary bg-white"
          />
          {erro && <div className="text-xs text-red-700 mt-1">{erro}</div>}
          <div className="flex gap-2 mt-2">
            <button
              type="button"
              onClick={enviar}
              disabled={pendente || texto.trim().length < MINIMO_CARACTERES_CONDICOES}
              className="text-xs bg-red-600 text-white rounded-lg px-4 py-1.5 font-semibold hover:opacity-90 disabled:opacity-50"
            >
              {pendente ? "Enviando..." : "Enviar pedido de distrato"}
            </button>
            <button type="button" onClick={() => { setAberto(false); setErro(null); }} disabled={pendente} className="text-xs border border-gray-300 bg-white text-gray-600 rounded-lg px-3 py-1.5">
              Voltar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
