import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { formatMoeda, hojePortoVelho } from "@/lib/format";
import { carregarInformes } from "@/lib/financeiro/informe";

export const dynamic = "force-dynamic";

export default async function InformeRendimentosPage({ searchParams }: { searchParams: Promise<{ ano?: string }> }) {
  const { ano: anoParam } = await searchParams;
  const anoAtual = hojePortoVelho().getFullYear();
  // o informe entregue é o do ano que passou
  const ano = Math.min(anoAtual, Math.max(2020, Number(anoParam) || anoAtual - 1));
  const informes = await carregarInformes(ano);
  const prontos = informes.filter((i) => !i.impedimento && !i.avisos.length).length;

  return (
    <div className="space-y-4">
      <Topbar />
      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h1 className="text-base font-bold text-gray-800">Informe de rendimentos – {ano}</h1>
            <p className="text-xs text-gray-500">
              Um PDF por proprietário, com os mesmos valores da <Link href={`/financeiro/dimob?ano=${ano}`} className="text-primary underline">conferência DIMOB</Link>.
              Confira os marcados antes de enviar.
            </p>
          </div>
          <div className="flex gap-2">
            {[anoAtual - 1, anoAtual].map((a) => (
              <Link
                key={a}
                href={`/financeiro/informe-rendimentos?ano=${a}`}
                className={"text-xs px-3 py-1.5 rounded-lg border font-semibold " + (a === ano ? "bg-primary text-white border-primary" : "border-gray-200 text-gray-600 bg-white")}
              >
                {a}
              </Link>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <h2 className="text-sm font-bold text-gray-800 mb-2">
          Proprietários ({informes.length}) <span className="font-normal text-gray-400">· {prontos} sem nada a conferir</span>
        </h2>
        {!informes.length && <p className="text-xs text-gray-500">Nenhum aluguel recebido registrado em {ano}.</p>}
        {informes.map((i) => (
          <div key={i.locador.id} className="border-t border-gray-100 py-3 flex gap-3 justify-between items-start flex-wrap">
            <div className="min-w-0 flex-1">
              <Link href={`/clientes/${i.locador.id}`} className="text-sm font-semibold text-primary">
                {i.locador.nome}
              </Link>
              <div className="text-xs text-gray-500">
                {i.locacoes.length} {i.locacoes.length === 1 ? "imóvel" : "imóveis"} · aluguéis {formatMoeda(i.aluguel)} · descontos {formatMoeda(i.comissao + i.encargos)} · líquido{" "}
                <span className="font-semibold text-gray-700">{formatMoeda(i.liquido)}</span>
              </div>
              {i.impedimento && <div className="text-xs text-red-600 mt-1">{i.impedimento}</div>}
              {i.avisos.length > 0 && (
                <details className="mt-1">
                  <summary className="text-xs text-amber-700 font-semibold cursor-pointer">Conferir ({i.avisos.length})</summary>
                  <ul className="mt-1 text-xs text-gray-600 list-disc pl-5">
                    {i.avisos.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                  <div className="mt-1 flex gap-3 flex-wrap">
                    {i.locacoes.map((l) => (
                      <Link key={l.id} href={`/transacoes/${l.id}`} className="text-xs text-primary underline">
                        Abrir locação {l.codigo}
                      </Link>
                    ))}
                  </div>
                </details>
              )}
            </div>
            {!i.impedimento && (
              <a
                href={`/financeiro/informe-rendimentos/pdf?ano=${ano}&cliente=${i.locador.id}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap"
              >
                Gerar PDF
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
