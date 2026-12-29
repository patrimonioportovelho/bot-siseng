"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { salvarComposicaoAction } from "@/app/financeiro/composicao-actions";
import { formatMoeda, formatValorEditavel, valorEditavelParaDecimal } from "@/lib/format";
import {
  FORMAS_PAGAMENTO,
  ITENS_PADRAO,
  TAXA_ADM,
  linhasDoDemonstrativo,
  mesmoValor,
  totais,
  type Composicao
} from "@/lib/financeiro/demonstrativo";

type Linha = { descricao: string; somar: string; diminuir: string; fixa: boolean };

type Props = {
  movimentacaoId: string;
  composicao: Composicao;
  salva: boolean;
  valorLancamento: number;
  repasseLocacao: boolean;
  taxaPercentual: string;
  repassesEmAberto: number;
};

const campo = "w-full border border-gray-200 rounded-lg px-2 py-1.5 text-xs text-gray-800 focus:outline-none focus:border-primary";
const rotulo = "text-[11px] text-gray-400";
const numero = (t: string) => Math.abs(valorEditavelParaDecimal(t) ?? 0);
const texto = (v: number) => (v ? formatValorEditavel(v) : "");

export function ComposicaoMovimentacao({ movimentacaoId, composicao, salva, valorLancamento, repasseLocacao, taxaPercentual, repassesEmAberto }: Props) {
  const router = useRouter();
  const [salvando, iniciar] = useTransition();
  // No repasse de locação a tela espelha o demonstrativo: as linhas padrão já aparecem, mesmo zeradas.
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    (repasseLocacao ? linhasDoDemonstrativo(composicao.itens) : composicao.itens).map((i) => ({
      descricao: i.descricao,
      somar: texto(i.somar),
      diminuir: texto(i.diminuir),
      fixa: repasseLocacao && ITENS_PADRAO.includes(i.descricao)
    }))
  );
  const [dados, setDados] = useState(composicao);
  const [aberto, setAberto] = useState(repasseLocacao || salva);
  const [alterado, setAlterado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const itens = linhas.map((l) => ({ descricao: l.descricao, somar: numero(l.somar), diminuir: numero(l.diminuir) }));
  const t = totais(itens);
  const fecha = mesmoValor(t.liquido, valorLancamento);
  const podeBaixar = !alterado && fecha;

  const mudarLinha = (i: number, parte: Partial<Linha>) => {
    setLinhas(linhas.map((l, k) => (k === i ? { ...l, ...parte } : l)));
    setAlterado(true);
  };
  const mudar = (parte: Partial<Composicao>) => {
    setDados({ ...dados, ...parte });
    setAlterado(true);
  };
  const mudarConta = (parte: Partial<Composicao["conta"]>) => mudar({ conta: { ...dados.conta, ...parte } });

  const salvar = () => {
    setErro(null);
    iniciar(async () => {
      const r = await salvarComposicaoAction(movimentacaoId, { ...dados, itens });
      if (r.erro) setErro(r.erro);
      else {
        setAlterado(false);
        router.refresh();
      }
    });
  };

  const titulo = repasseLocacao ? "Demonstrativo de repasse" : "Composição do valor";

  if (!aberto) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <div className="text-sm font-bold text-gray-800">{titulo}</div>
          <div className={rotulo}>Detalhe o que soma e o que diminui neste lançamento.</div>
        </div>
        <button type="button" onClick={() => setAberto(true)} className="text-xs font-semibold text-primary hover:underline">
          Detalhar valores →
        </button>
      </div>
    );
  }

  const baixar = (formato: "pdf" | "xlsx", nome: string) =>
    podeBaixar ? (
      <a
        href={`/financeiro/${movimentacaoId}/demonstrativo?formato=${formato}`}
        target="_blank"
        rel="noreferrer"
        className="text-xs font-semibold rounded-lg px-3 py-2 border border-gray-200 text-gray-700 hover:bg-gray-50"
      >
        {nome}
      </a>
    ) : (
      <span className="text-xs font-semibold rounded-lg px-3 py-2 border border-gray-100 text-gray-300 cursor-not-allowed">{nome}</span>
    );

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
        <div className="text-sm font-bold text-gray-800">{titulo}</div>
        {repasseLocacao && (
          <div className="flex items-center gap-2">
            {baixar("pdf", "Baixar PDF")}
            {baixar("xlsx", "Baixar Excel")}
          </div>
        )}
      </div>
      <p className={`${rotulo} mb-3`}>
        O líquido (somar – diminuir) é o valor deste lançamento.
        {repasseLocacao && !podeBaixar && (alterado ? " Salve para baixar o demonstrativo." : " Ajuste os valores e salve para baixar o demonstrativo.")}
      </p>

      {repassesEmAberto > 0 && (
        <div className="bg-amber-50 border border-amber-200 text-amber-700 text-[11px] rounded-lg px-3 py-2 mb-3">
          {repassesEmAberto === 1 ? "Há 1 repasse vencido desta locação ainda não marcado" : `Há ${repassesEmAberto} repasses vencidos desta locação ainda não marcados`} como
          Pago. O quadro “Total pago a cada mês” só soma os que estão como Pago.
        </div>
      )}

      {repasseLocacao && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
          <label className={rotulo}>
            Referência (mês do aluguel)
            <input type="month" value={dados.referencia} onChange={(e) => mudar({ referencia: e.target.value })} className={campo} />
          </label>
          <label className={rotulo}>
            No histórico aparece como
            <input value={dados.referente} onChange={(e) => mudar({ referente: e.target.value })} placeholder="aluguel de novembro" className={campo} />
          </label>
          <label className={rotulo}>
            Forma de pagamento
            <select value={dados.forma} onChange={(e) => mudar({ forma: e.target.value })} className={campo}>
              {[...new Set([...FORMAS_PAGAMENTO, dados.forma].filter(Boolean))].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
        </div>
      )}

      <div className="grid grid-cols-[1fr_92px_92px_20px] gap-2 text-[11px] text-gray-400 border-b border-gray-100 pb-1">
        <span>Descrição</span>
        <span className="text-right">Somar (+)</span>
        <span className="text-right">Diminuir (–)</span>
        <span />
      </div>
      <datalist id="itens-composicao">
        {ITENS_PADRAO.map((i) => (
          <option key={i} value={i} />
        ))}
      </datalist>
      {linhas.map((l, i) => (
        <div key={i} className="grid grid-cols-[1fr_92px_92px_20px] gap-2 items-center py-1">
          {l.fixa ? (
            <span className="text-xs text-gray-700">
              {l.descricao}
              {l.descricao === TAXA_ADM && taxaPercentual && <span className="text-gray-400"> ({taxaPercentual}%)</span>}
            </span>
          ) : (
            <input aria-label="Descrição" list="itens-composicao" value={l.descricao} onChange={(e) => mudarLinha(i, { descricao: e.target.value })} placeholder="Descrição" className={campo} />
          )}
          {(["somar", "diminuir"] as const).map((lado) => (
            <input
              key={lado}
              aria-label={`${l.descricao || "Linha"}: ${lado}`}
              inputMode="decimal"
              value={l[lado]}
              onChange={(e) => mudarLinha(i, { [lado]: e.target.value })}
              onBlur={() => l[lado] && mudarLinha(i, { [lado]: texto(numero(l[lado])) })}
              placeholder="–"
              className={`${campo} text-right`}
            />
          ))}
          {l.fixa ? (
            <span />
          ) : (
            <button
              type="button"
              aria-label="Remover linha"
              onClick={() => {
                setLinhas(linhas.filter((_, k) => k !== i));
                setAlterado(true);
              }}
              className="text-gray-300 hover:text-red-600 text-sm"
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button type="button" onClick={() => setLinhas([...linhas, { descricao: "", somar: "", diminuir: "", fixa: false }])} className="text-xs font-semibold text-primary hover:underline mt-1">
        + Adicionar linha
      </button>

      <div className="grid grid-cols-[1fr_92px_92px_20px] gap-2 border-t border-gray-100 mt-2 pt-2 text-xs font-bold text-gray-800">
        <span>Totais</span>
        <span className="text-right">{formatMoeda(t.somar)}</span>
        <span className="text-right">{formatMoeda(t.diminuir)}</span>
        <span />
      </div>
      <div className="flex items-center justify-between gap-2 rounded-lg bg-[#000E35] text-white px-3 py-2.5 mt-2">
        <span className="text-xs font-bold">Valor líquido</span>
        <span className="text-sm font-bold">{formatMoeda(t.liquido)}</span>
      </div>
      {!fecha && (
        <p className="text-[11px] text-amber-600 mt-1">
          O lançamento está em {formatMoeda(valorLancamento)}. Ao salvar, passa a ser {formatMoeda(t.liquido)}.
        </p>
      )}

      {repasseLocacao && (
        <>
          <div className="text-xs font-bold text-gray-800 mt-4 mb-2">Conta para crédito</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                ["titular", "Titular"],
                ["banco", "Banco"],
                ["agencia", "Agência"],
                ["conta", "Conta"],
                ["tipo_pix", "Tipo da chave PIX"],
                ["pix", "Chave PIX"]
              ] as const
            ).map(([chave, nome]) => (
              <label key={chave} className={rotulo}>
                {nome}
                <input value={dados.conta[chave]} onChange={(e) => mudarConta({ [chave]: e.target.value })} className={campo} />
              </label>
            ))}
          </div>
          <label className={`${rotulo} block mt-3`}>
            Observação para o cliente (opcional)
            <textarea value={dados.observacao} onChange={(e) => mudar({ observacao: e.target.value })} rows={2} className={campo} />
          </label>
        </>
      )}

      {erro && <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mt-3">{erro}</div>}
      <div className="flex justify-end mt-3">
        <button type="button" onClick={salvar} disabled={salvando} className="text-xs font-semibold rounded-lg px-4 py-2 bg-primary text-white disabled:opacity-60">
          {salvando ? "Salvando…" : "Salvar composição"}
        </button>
      </div>
    </div>
  );
}
