import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { formatMoeda, hojePortoVelho } from "@/lib/format";
import { carregarDimob, type Pendencia } from "@/lib/financeiro/dimob";
import { MESES_CURTOS } from "@/lib/financeiro/dimob-regras";

export const dynamic = "force-dynamic";

const CARTAO = "bg-white border border-gray-200 rounded-xl p-4";

export default async function DimobPage({ searchParams }: { searchParams: Promise<{ ano?: string }> }) {
  const { ano: anoParam } = await searchParams;
  const anoAtual = hojePortoVelho().getFullYear();
  // a declaração entregue agora é a do ano que passou
  const ano = Math.min(anoAtual, Math.max(2020, Number(anoParam) || anoAtual - 1));
  const d = await carregarDimob(ano);
  const total = (v: number[]) => formatMoeda(v.reduce((s, x) => s + x, 0));

  const porTexto = new Map<string, Pendencia[]>();
  for (const p of d.pendencias) {
    const grupo = p.texto.replace(/ \(.*\)$/, "").replace(/ em (Jan|Fev|Mar|Abr|Mai|Jun|Jul|Ago|Set|Out|Nov|Dez).*$/, "");
    porTexto.set(grupo, [...(porTexto.get(grupo) ?? []), p]);
  }

  return (
    <div className="space-y-4">
      <Topbar />
      <div className={CARTAO}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h1 className="text-base font-bold text-gray-800">Conferência DIMOB – {ano}</h1>
            <p className="text-xs text-gray-500">Confira e corrija os cadastros antes de entregar. Este relatório não é o arquivo da Receita.</p>
          </div>
          <div className="flex gap-2 items-center flex-wrap">
            {[anoAtual - 1, anoAtual].map((a) => (
              <Link
                key={a}
                href={`/financeiro/dimob?ano=${a}`}
                className={"text-xs px-3 py-1.5 rounded-lg border font-semibold " + (a === ano ? "bg-primary text-white border-primary" : "border-gray-200 text-gray-600 bg-white")}
              >
                {a}
              </Link>
            ))}
            <a href={`/financeiro/dimob/planilha?ano=${ano}`} className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
              Baixar planilha
            </a>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
          {[
            ["Locações", String(d.locacoes.length), `${total(d.locacoes.map((l) => l.aluguel))} em aluguéis`],
            ["Comissão nas locações", total(d.locacoes.map((l) => l.comissao)), "taxa de administração e intermediação"],
            ["Vendas", String(d.vendas.length), `${total(d.vendas.map((v) => v.comissao))} em comissão`],
            ["Pendências", String(d.pendencias.length), "para corrigir ou confirmar"]
          ].map(([rotulo, valor, detalhe]) => (
            <div key={rotulo} className="border border-gray-100 rounded-lg p-3">
              <div className="text-[11px] text-gray-500">{rotulo}</div>
              <div className="text-lg font-bold text-gray-800">{valor}</div>
              <div className="text-[11px] text-gray-400">{detalhe}</div>
            </div>
          ))}
        </div>
      </div>

      <div className={CARTAO}>
        <h2 className="text-sm font-bold text-gray-800 mb-2">Pendências</h2>
        {porTexto.size === 0 && <p className="text-xs text-gray-500">Nenhuma pendência encontrada.</p>}
        {[...porTexto.entries()]
          .sort(([, a], [, b]) => b.length - a.length)
          .map(([grupo, lista]) => (
            <details key={grupo} className="border-t border-gray-100 py-2">
              <summary className="text-xs font-semibold text-gray-700 cursor-pointer">
                {grupo} ({lista.length})
              </summary>
              <ul className="mt-2 space-y-1">
                {lista.map((p) => (
                  <li key={`${p.href}${p.texto}`} className="text-xs text-gray-600">
                    <Link href={p.href} className="text-primary font-semibold underline">
                      {p.onde}
                    </Link>
                    {p.texto !== grupo && <span> – {p.texto}</span>}
                  </li>
                ))}
              </ul>
            </details>
          ))}
      </div>

      <div className={`${CARTAO} overflow-x-auto`}>
        <h2 className="text-sm font-bold text-gray-800 mb-2">Locações ({d.locacoes.length})</h2>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="py-1 pr-2">Locador</th>
              <th className="py-1 pr-2">Locatário</th>
              <th className="py-1 pr-2">Meses pagos</th>
              <th className="py-1 pr-2 text-right">Aluguel no ano</th>
              <th className="py-1 text-right">Comissão</th>
            </tr>
          </thead>
          <tbody>
            {d.locacoes.map((l) => (
              <tr key={l.id} className="border-t border-gray-100">
                <td className="py-1.5 pr-2">
                  <Link href={`/transacoes/${l.id}`} className="text-primary font-semibold">
                    {l.locador.nome}
                  </Link>
                </td>
                <td className="py-1.5 pr-2">{l.locatario.nome}</td>
                <td className="py-1.5 pr-2 text-gray-500">{l.meses.map((m) => MESES_CURTOS[m.mes - 1]).join(", ") || "–"}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap">{formatMoeda(l.aluguel)}</td>
                <td className="py-1.5 text-right whitespace-nowrap">{formatMoeda(l.comissao)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={`${CARTAO} overflow-x-auto`}>
        <h2 className="text-sm font-bold text-gray-800 mb-2">Vendas intermediadas ({d.vendas.length})</h2>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-gray-500">
              <th className="py-1 pr-2">Vendedor</th>
              <th className="py-1 pr-2">Comprador</th>
              <th className="py-1 pr-2 text-right">Valor da venda</th>
              <th className="py-1 pr-2 text-right">Comissão</th>
              <th className="py-1 text-right">Já recebido</th>
            </tr>
          </thead>
          <tbody>
            {d.vendas.map((v) => (
              <tr key={v.id} className="border-t border-gray-100">
                <td className="py-1.5 pr-2">
                  <Link href={`/transacoes/${v.id}`} className="text-primary font-semibold">
                    {v.vendedor.nome}
                  </Link>
                </td>
                <td className="py-1.5 pr-2">{v.comprador.nome}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap">{formatMoeda(v.valor)}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap">{formatMoeda(v.comissao)}</td>
                <td className="py-1.5 text-right whitespace-nowrap">{formatMoeda(v.recebido)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
