"use client";

import { useState } from "react";
import Link from "next/link";
import { formatDataCalendario, formatMoeda } from "@/lib/format";
import { mesAnterior, resumoDoPeriodo, textoDaComposicao, type Periodo, type Repasse } from "@/lib/financeiro/demonstrativo";

type Opcao = "1" | "3" | "6" | "12" | "ano" | "contrato" | "meses";

const OPCOES: [Opcao, string][] = [
  ["1", "Mês atual"],
  ["3", "Últimos 3 meses"],
  ["6", "Últimos 6 meses"],
  ["12", "Últimos 12 meses"],
  ["ano", "Este ano"],
  ["contrato", "Todo o contrato"],
  ["meses", "Escolher meses"]
];

const campo = "border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-primary";

// Repasses efetivados ao proprietário num período, com a composição de cada um. `hoje` vem do servidor (Porto Velho).
export function RelatorioRepasses({ transacaoId, repasses, hoje }: { transacaoId: string; repasses: Repasse[]; hoje: string }) {
  const mesAtual = hoje.slice(0, 7);
  const [opcao, setOpcao] = useState<Opcao>("3");
  const [de, setDe] = useState(mesAnterior(mesAtual, 2));
  const [ate, setAte] = useState(mesAtual);

  const periodo: Periodo =
    opcao === "contrato"
      ? { de: "", ate: "" }
      : opcao === "meses"
        ? { de, ate }
        : opcao === "ano"
          ? { de: `${mesAtual.slice(0, 4)}-01`, ate: mesAtual }
          : { de: mesAnterior(mesAtual, Number(opcao) - 1), ate: mesAtual };

  const r = resumoDoPeriodo(repasses, periodo, hoje);
  const semDetalhe = r.pagos.filter((p) => !p.detalhado).length;
  const link = (formato: "pdf" | "xlsx") => `/transacoes/${transacaoId}/relatorio-repasses?de=${periodo.de}&ate=${periodo.ate}&formato=${formato}`;

  const botao = (formato: "pdf" | "xlsx", nome: string) =>
    r.pagos.length ? (
      <a href={link(formato)} target="_blank" rel="noreferrer" className="text-xs font-semibold rounded-lg px-3 py-2 border border-gray-200 text-gray-700 hover:bg-gray-50">
        {nome}
      </a>
    ) : (
      <span className="text-xs font-semibold rounded-lg px-3 py-2 border border-gray-100 text-gray-300 cursor-not-allowed">{nome}</span>
    );

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mt-5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="text-sm font-bold text-gray-800">Relatório de repasses ao proprietário</div>
          <p className="text-[11px] text-gray-400">Só o que já foi pago, pela data do pagamento.</p>
        </div>
        <div className="flex items-center gap-2">
          {botao("pdf", "Baixar PDF")}
          {botao("xlsx", "Baixar Excel")}
        </div>
      </div>

      <div className="flex items-center gap-1.5 flex-wrap mt-3">
        {OPCOES.map(([valor, nome]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={opcao === valor}
            onClick={() => setOpcao(valor)}
            className={`text-[11px] font-semibold rounded-full px-3 py-1 border ${
              opcao === valor ? "bg-primary text-white border-primary" : "border-gray-200 text-gray-600 hover:bg-gray-50"
            }`}
          >
            {nome}
          </button>
        ))}
        {opcao === "meses" && (
          <span className="flex items-center gap-x-3 gap-y-1.5 flex-wrap text-[11px] text-gray-500">
            <label className="flex items-center gap-1.5">
              de <input aria-label="Do mês" type="month" value={de} onChange={(e) => setDe(e.target.value)} className={campo} />
            </label>
            <label className="flex items-center gap-1.5">
              até <input aria-label="Até o mês" type="month" value={ate} onChange={(e) => setAte(e.target.value)} className={campo} />
            </label>
          </span>
        )}
      </div>

      {r.emAberto > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-700 text-[11px] rounded-lg px-3 py-2 mt-3">
          {r.emAberto === 1 ? "1 repasse vencido neste período ainda não está marcado" : `${r.emAberto} repasses vencidos neste período ainda não estão marcados`} como Pago e fica
          {r.emAberto === 1 ? "" : "m"} fora do relatório.
        </div>
      )}

      {r.pagos.length === 0 ? (
        <p className="text-xs text-gray-400 py-3">Nenhum repasse pago neste período.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mt-3">
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
              <div className="text-[10px] text-gray-500">Bruto</div>
              <div className="text-sm font-bold text-gray-700">{formatMoeda(r.somar)}</div>
            </div>
            <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
              <div className="text-[10px] text-gray-500">Descontos</div>
              <div className="text-sm font-bold text-gray-700">{formatMoeda(r.diminuir)}</div>
            </div>
            <div className="rounded-lg px-3 py-2 bg-[#000E35] text-white">
              <div className="text-[10px] opacity-70">Líquido recebido</div>
              <div className="text-sm font-bold">{formatMoeda(r.liquido)}</div>
            </div>
          </div>

          <div className="flex flex-col mt-2">
            {r.pagos.map((p) => (
              <Link key={p.id} href={`/financeiro/${p.id}`} className="border-b border-gray-100 last:border-0 px-3 py-2 rounded-lg hover:bg-gray-50">
                <span className="flex items-baseline justify-between gap-3 flex-wrap">
                  <span className="text-xs text-gray-800 font-medium">
                    {p.referente}
                    <span className="text-gray-400 font-normal">
                      {" "}
                      · vencimento {formatDataCalendario(p.vencimento)} · pago em {formatDataCalendario(p.pagamento)}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-gray-800">{formatMoeda(p.valor)}</span>
                </span>
                <span className="block text-[11px] text-gray-500">{textoDaComposicao(p.itens, formatMoeda)}</span>
              </Link>
            ))}
          </div>

          {semDetalhe > 0 && (
            <p className="text-[11px] text-amber-600 mt-2">
              {semDetalhe === 1 ? "1 repasse está" : `${semDetalhe} repasses estão`} sem composição conferida e sai{semDetalhe === 1 ? "" : "m"} como uma linha só. Clique no
              repasse para detalhar.
            </p>
          )}
        </>
      )}
    </div>
  );
}
