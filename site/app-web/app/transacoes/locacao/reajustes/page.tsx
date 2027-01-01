import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { BotaoComConfirmacao } from "@/components/botao-com-confirmacao";
import { formatDataCalendario, formatMoeda } from "@/lib/format";
import { lojasSelecionadas } from "@/lib/lojas/filtro";
import { carregarReajustes } from "@/lib/locacao/reajustes";
import { desfazerReajusteAction } from "./actions";

export const dynamic = "force-dynamic";

const CARTAO = "bg-white border border-gray-200 rounded-xl p-4";
const data = (iso: string) => formatDataCalendario(new Date(`${iso}T00:00:00Z`));

export default async function ReajustesPage({ searchParams }: { searchParams: Promise<{ erro?: string; feito?: string }> }) {
  const { erro, feito } = await searchParams;
  const d = await carregarReajustes(await lojasSelecionadas());
  const atrasados = d.fazer.filter((f) => f.situacao === "atrasado").length;

  return (
    <div className="space-y-4">
      <Topbar />
      {erro && <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2">{erro}</div>}
      {feito && <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2">Reajuste aplicado. A carta ao inquilino está em “Reajustes registrados”.</div>}

      <div className={CARTAO}>
        <h1 className="text-base font-bold text-gray-800">Reajustes e garantias</h1>
        <p className="text-xs text-gray-500">
          {d.total} locações administradas em andamento. Nada muda sozinho: cada reajuste é conferido e aplicado por vocês.
          {d.semData > 0 && ` ${d.semData} sem data de assinatura ficam fora.`}
        </p>
      </div>

      <div className={CARTAO}>
        <h2 className="text-sm font-bold text-gray-800 mb-2">
          Reajustes a decidir ({d.fazer.length}) {atrasados > 0 && <span className="font-normal text-red-600">· {atrasados} com aniversário já passado</span>}
        </h2>
        {!d.fazer.length && <p className="text-xs text-gray-500">Nenhum contrato fazendo aniversário nos próximos 60 dias.</p>}
        {d.fazer.map((f) => (
          <div key={f.id} className="border-t border-gray-100 py-2.5 flex justify-between items-center gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <Link href={`/transacoes/${f.id}`} className="text-sm font-semibold text-primary">
                {f.locatario}
              </Link>
              <div className="text-xs text-gray-500">{f.imovel}</div>
              <div className="text-xs text-gray-500">
                Aluguel atual {formatMoeda(f.aluguel)} · aniversário {data(f.aniversario)}{" "}
                <span className={f.situacao === "atrasado" ? "text-red-600 font-semibold" : "text-amber-700 font-semibold"}>
                  {f.situacao === "atrasado" ? `há ${-f.dias} dias` : `em ${f.dias} dias`}
                </span>
              </div>
            </div>
            <Link href={`/transacoes/locacao/reajustes/${f.id}`} className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
              Ver reajuste
            </Link>
          </div>
        ))}
      </div>

      <div className={CARTAO}>
        <h2 className="text-sm font-bold text-gray-800 mb-2">Garantias a conferir ({d.garantias.length})</h2>
        {!d.garantias.length && <p className="text-xs text-gray-500">Nada a conferir.</p>}
        {[...new Set(d.garantias.map((g) => g.motivo))].map((motivo) => {
          const lista = d.garantias.filter((g) => g.motivo === motivo);
          return (
            <details key={motivo} className="border-t border-gray-100 py-2">
              <summary className="text-xs font-semibold text-gray-700 cursor-pointer">
                {motivo} ({lista.length})
              </summary>
              <ul className="mt-2 space-y-1">
                {lista.map((g) => (
                  <li key={g.id} className="text-xs text-gray-600">
                    <Link href={`/transacoes/${g.id}`} className="text-primary font-semibold underline">
                      {g.locatario}
                    </Link>{" "}
                    – {g.imovel}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>

      {d.feitos.length > 0 && (
        <div className={CARTAO}>
          <h2 className="text-sm font-bold text-gray-800 mb-2">Reajustes registrados ({d.feitos.length})</h2>
          {d.feitos.map((f) => (
            <div key={f.reajusteId} className="border-t border-gray-100 py-2.5 flex justify-between items-center gap-3 flex-wrap">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-gray-800">{f.locatario}</div>
                <div className="text-xs text-gray-500">
                  {data(f.aniversario)} · {f.indice}
                  {f.novo !== f.anterior && ` · de ${formatMoeda(f.anterior)} para ${formatMoeda(f.novo)}`}
                </div>
              </div>
              <div className="flex gap-2 items-center">
                {f.novo !== f.anterior && (
                  <a
                    href={`/transacoes/locacao/reajustes/carta?id=${f.reajusteId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs border border-gray-200 text-gray-600 rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap"
                  >
                    Carta ao inquilino
                  </a>
                )}
                <form action={desfazerReajusteAction}>
                  <input type="hidden" name="reajuste_id" value={f.reajusteId} />
                  <BotaoComConfirmacao
                    mensagem="Desfazer este reajuste e voltar aos valores anteriores?"
                    className="text-xs text-red-600 font-semibold whitespace-nowrap"
                  >
                    Desfazer
                  </BotaoComConfirmacao>
                </form>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
