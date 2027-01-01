import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { BotaoSubmit } from "@/components/botao-submit";
import { formatDataCalendario, formatMoeda, formatPercentual, hojeInputDate, percentualParaDecimal } from "@/lib/format";
import { carregarLocacao, lancamentosEmAberto, resumo, valoresAtuais } from "@/lib/locacao/reajustes";
import { acumulado12m } from "@/lib/locacao/indices";
import { INDICES, PERCENTUAL_DO_CONTRATO, pendente, reajustar, valorNovoDoLancamento, venceComValorNovo, type IndiceId } from "@/lib/locacao/reajuste-regras";
import { aplicarReajusteAction, dispensarReajusteAction } from "../actions";

export const dynamic = "force-dynamic";

const CARTAO = "bg-white border border-gray-200 rounded-xl p-4";
const data = (iso: string) => formatDataCalendario(new Date(`${iso}T00:00:00Z`));

export default async function ReajusteDaLocacaoPage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ indice?: string; pct?: string }>;
}) {
  const { id } = await params;
  const { indice: indiceParam, pct } = await searchParams;
  const t = /^[0-9a-f-]{36}$/i.test(id) ? await carregarLocacao(id) : null;
  if (!t) notFound();

  const loc = resumo(t);
  const p = loc.assinatura
    ? pendente(loc.assinatura, hojeInputDate(), new Set(t.reajustes_aluguel.map((r) => r.aniversario.toISOString().slice(0, 10))))
    : null;

  const indice: IndiceId = indiceParam && indiceParam in INDICES ? (indiceParam as IndiceId) : "fixo";
  const consulta = p && (indice === "ipca" || indice === "igpm") ? await acumulado12m(indice, p.aniversario) : null;
  const percentual = indice === "fixo" ? PERCENTUAL_DO_CONTRATO : indice === "outro" ? percentualParaDecimal(pct ?? "") : (consulta?.percentual ?? null);
  const valido = percentual !== null && percentual > 0 && percentual <= 0.5;

  const antes = valoresAtuais(t);
  const depois = valido ? reajustar(antes, percentual) : antes;
  const emAberto = p && valido ? await lancamentosEmAberto(t.id) : [];
  const lancamentos = p && valido
    ? emAberto.flatMap((m) => {
        const categoria = m.categorias_financeiras.nome;
        const novo = valorNovoDoLancamento({ tipo: m.tipo, categoria, valor: Number(m.valor) }, antes, depois);
        const vencimento = m.vencimento.toISOString().slice(0, 10);
        return novo === null ? [] : [{ id: m.id, categoria, vencimento, de: Number(m.valor), para: novo, marcar: venceComValorNovo(vencimento, p.aniversario) && vencimento >= hojeInputDate() }];
      })
    : [];

  // aluguel, taxa e repasse futuros que estão com outro valor: o sistema não mexe neles
  const foraDaTroca = p
    ? emAberto.filter(
        (m) =>
          /Administração de Imóveis|^Locações$|^Aluguéis$|Proprietários/.test(m.categorias_financeiras.nome) &&
          venceComValorNovo(m.vencimento.toISOString().slice(0, 10), p.aniversario) &&
          !lancamentos.some((l) => l.id === m.id)
      ).length
    : 0;

  const comparacao: [string, number | null, number | null][] = [
    ["Aluguel", antes.aluguel, depois.aluguel],
    ["Total pago pelo inquilino", antes.transacao, depois.transacao],
    ["Taxa de administração", antes.administracao, depois.administracao],
    ["Repasse ao proprietário", antes.cliente, depois.cliente]
  ];

  return (
    <div className="space-y-4">
      <Topbar />
      <div className={CARTAO}>
        <Link href="/transacoes/locacao/reajustes" className="text-xs text-primary underline">
          ← Voltar
        </Link>
        <h1 className="text-base font-bold text-gray-800 mt-1">{loc.locatario}</h1>
        <p className="text-xs text-gray-500">{loc.imovel}</p>
        <p className="text-xs text-gray-500">
          Proprietário {loc.locador} · contrato de {loc.assinatura ? data(loc.assinatura) : "–"}
          {p && ` · aniversário ${data(p.aniversario)}`}
        </p>
      </div>

      {!p ? (
        <div className={`${CARTAO} text-xs text-gray-600`}>
          Não há reajuste a decidir nesta locação agora. <Link href={`/transacoes/${t.id}`} className="text-primary underline">Abrir a locação</Link>
        </div>
      ) : (
        <>
          <div className={CARTAO}>
            <h2 className="text-sm font-bold text-gray-800 mb-2">1. Índice</h2>
            <form className="flex gap-2 flex-wrap items-center">
              <select name="indice" defaultValue={indice} className="text-xs border border-gray-200 rounded-lg px-2 py-1.5">
                {Object.entries(INDICES).map(([valor, nome]) => (
                  <option key={valor} value={valor}>
                    {valor === "fixo" ? `${nome} (5%)` : nome}
                  </option>
                ))}
              </select>
              <input name="pct" defaultValue={pct ?? ""} placeholder="% se for outro" inputMode="decimal" className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 w-32" />
              <button type="submit" className="text-xs border border-gray-200 text-gray-600 rounded-lg px-3 py-1.5 font-semibold">
                Calcular
              </button>
            </form>
            {consulta && <p className="text-xs text-gray-500 mt-2">{INDICES[indice]} acumulado de {consulta.periodo}: {formatPercentual(consulta.percentual)}% (Banco Central).</p>}
            {!valido && (
              <p className="text-xs text-red-600 mt-2">
                {indice === "outro" ? "Informe um percentual maior que zero." : "O índice não foi obtido ou está negativo. Use “Outro percentual”."}
              </p>
            )}
          </div>

          {valido && (
            <form action={aplicarReajusteAction} className={`${CARTAO} space-y-3`}>
              <input type="hidden" name="transacao_id" value={t.id} />
              <input type="hidden" name="aniversario" value={p.aniversario} />
              <input type="hidden" name="indice" value={indice} />
              <input type="hidden" name="percentual" value={percentual} />
              <h2 className="text-sm font-bold text-gray-800">2. Conferir e aplicar ({formatPercentual(percentual)}%)</h2>
              <table className="text-xs w-full max-w-md">
                <thead>
                  <tr className="text-gray-500 text-left">
                    <th className="py-1" />
                    <th className="py-1 text-right">Hoje</th>
                    <th className="py-1 text-right">Novo</th>
                  </tr>
                </thead>
                <tbody>
                  {comparacao.map(([nome, de, para]) =>
                    de === null ? null : (
                      <tr key={nome} className="border-t border-gray-100">
                        <td className="py-1">{nome}</td>
                        <td className="py-1 text-right">{formatMoeda(de)}</td>
                        <td className="py-1 text-right font-semibold">{formatMoeda(para)}</td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>

              {lancamentos.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-gray-700 mb-1">Lançamentos em aberto que passam ao valor novo (os já vencidos vêm desmarcados):</p>
                  {lancamentos.map((l) => (
                    <label key={l.id} className="flex gap-2 text-xs text-gray-600 py-0.5">
                      <input type="checkbox" name="lancamento" value={l.id} defaultChecked={l.marcar} />
                      <span>
                        vence {data(l.vencimento)} · {l.categoria} · {formatMoeda(l.de)} → <strong>{formatMoeda(l.para)}</strong>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {foraDaTroca > 0 && (
                <p className="text-xs text-amber-700">
                  {foraDaTroca} lançamento(s) em aberto depois do aniversário estão com outro valor e não serão alterados. Confira no Financeiro.
                </p>
              )}
              <BotaoSubmit carregandoTexto="Aplicando..." className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold">
                Aplicar reajuste
              </BotaoSubmit>
            </form>
          )}

          <div className={CARTAO}>
            <p className="text-xs text-gray-600 mb-2">Não é para mudar o valor? Registre o motivo e o contrato sai da lista até o próximo aniversário.</p>
            <div className="flex gap-2 flex-wrap">
              {[
                ["ja_aplicado", "O valor atual já está reajustado"],
                ["sem_reajuste", "Sem reajuste neste ano"]
              ].map(([motivo, rotulo]) => (
                <form key={motivo} action={dispensarReajusteAction}>
                  <input type="hidden" name="transacao_id" value={t.id} />
                  <input type="hidden" name="aniversario" value={p.aniversario} />
                  <input type="hidden" name="motivo" value={motivo} />
                  <BotaoSubmit variante="secundario" carregandoTexto="Salvando..." className="text-xs border border-gray-200 text-gray-600 rounded-lg px-3 py-1.5 font-semibold">
                    {rotulo}
                  </BotaoSubmit>
                </form>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
