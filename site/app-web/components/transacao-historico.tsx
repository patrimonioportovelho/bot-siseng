import type { ItemHistorico } from "@/lib/transacoes/historico";

const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export function TransacaoHistorico({ itens, subtitulo = "Quem alterou o quê nesta transação e nos lançamentos ligados a ela" }: { itens: ItemHistorico[]; subtitulo?: string }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="border-l-[3px] border-amber-400 pl-3 mb-4">
        <div className="text-sm font-bold text-primary">Histórico</div>
        <div className="text-xs text-gray-500">{subtitulo}</div>
      </div>
      {itens.length === 0 ? (
        <p className="text-xs text-gray-400">Nenhum registro ainda.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {itens.map((i) => (
            <li key={i.id} className="bg-gray-50 rounded-lg px-3 py-2">
              <div className="flex flex-wrap justify-between gap-x-3 text-xs">
                <span className="text-gray-800">
                  <strong>{i.quem ?? "Sistema"}</strong> · {i.acao}
                </span>
                <span className="text-gray-400">{quando(i.quando)}</span>
              </div>
              {i.detalhes.map((d) => (
                <div key={d} className="text-[11px] text-gray-600 mt-0.5">
                  {d}
                </div>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
