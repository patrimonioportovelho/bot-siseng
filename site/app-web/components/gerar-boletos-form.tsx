"use client";

import { useMemo, useState } from "react";
import { useFormularioSemApagar } from "@/lib/forms/sem-apagar";
import { formatMoeda, formatValorEditavel, valorEditavelParaDecimal, hojeInputDate, somarMeses } from "@/lib/format";
import { BotaoComConfirmacao } from "@/components/botao-com-confirmacao";

type ResultadoBoletos = { erro: string } | undefined;

type CategoriaOpcao = { id: string; nome: string };

type TransacaoBoleto = {
  id: string;
  status: string | null;
  valor_transacao: unknown;
  valor_caucao: unknown;
  dia_vencimento: number | null;
  data_assinatura: Date | string | null;
};

type Linha = {
  categoriaId: string;
  rotulo: string;
  valorTexto: string;
  vencimento: string;
  descricao: string;
};

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const LABEL = "text-xs text-gray-600 block mb-1";

const CATEGORIA_CAUCAO = "Locações - cauções";
const CATEGORIA_HONORARIO = "Locações";
const CATEGORIA_MENSAL = "Administração de Imóveis Locados";

// Soma meses a uma data ISO (YYYY-MM-DD) e, se tiver um dia de vencimento
// combinado no contrato, troca o dia do mês pra ele (limitado ao último dia
// do mês de destino, pra não estourar em fevereiro etc.).
// Usa somarMeses de lib/format (aritmética de ano/mês, sem Date.setMonth, que
// transbordava — "31/jan + 1 mês" virava março e pulava fevereiro).
function somarMesesComDia(dataISO: string, meses: number, diaVencimento: number | null): string {
  const base = meses === 0 ? dataISO : somarMeses(dataISO, meses);
  if (!base) return "";
  if (!diaVencimento) return base;
  const [anoTxt, mesTxt] = base.split("-");
  const ano = Number(anoTxt);
  const mes = Number(mesTxt); // 1-12
  const ultimoDiaDoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const dia = Math.min(diaVencimento, ultimoDiaDoMes);
  return `${anoTxt}-${mesTxt}-${String(dia).padStart(2, "0")}`;
}

// Monta a linha padrão pro índice global do boleto (1 = primeiro Recebimento
// já gerado pra essa transação, contando os que já existem): 1 = caução,
// 2 = honorários, 3 em diante = mensal + administração. É só um chute
// inicial — a tela deixa cada linha 100% editável, porque tem contrato
// atípico (sem caução, já veio direto pro mensal, etc.) que não segue essa
// régua certinha.
function linhaPadrao(
  indiceGlobal: number,
  transacao: TransacaoBoleto,
  categorias: CategoriaOpcao[],
  baseData: string
): Linha {
  const porNome = (nome: string) => categorias.find((c) => c.nome === nome)?.id ?? "";
  const vencimento = somarMesesComDia(baseData, indiceGlobal - 1, transacao.dia_vencimento);

  if (indiceGlobal === 1 && Number(transacao.valor_caucao ?? 0) > 0) {
    return {
      categoriaId: porNome(CATEGORIA_CAUCAO),
      rotulo: `Mês ${indiceGlobal} — Caução`,
      valorTexto: formatValorEditavel(transacao.valor_caucao),
      vencimento,
      descricao: "Caução"
    };
  }
  if (indiceGlobal === 1 || indiceGlobal === 2) {
    return {
      categoriaId: porNome(CATEGORIA_HONORARIO),
      rotulo: `Mês ${indiceGlobal} — Honorários`,
      valorTexto: formatValorEditavel(transacao.valor_transacao),
      vencimento,
      descricao: "Primeiro mês (honorários)"
    };
  }
  return {
    categoriaId: porNome(CATEGORIA_MENSAL),
    rotulo: `Mês ${indiceGlobal} — Mensal`,
    valorTexto: formatValorEditavel(transacao.valor_transacao),
    vencimento,
    descricao: "Aluguel mensal"
  };
}

export function GerarBoletosForm({
  transacao,
  categorias,
  mesesJaGerados,
  action
}: {
  transacao: TransacaoBoleto;
  categorias: CategoriaOpcao[];
  mesesJaGerados: number;
  action: (prevState: ResultadoBoletos, formData: FormData) => Promise<ResultadoBoletos>;
}) {
  // useActionState (16/08/2026, revisão P1) — antes um erro ao gerar
  // derrubava a tela e perdia a prévia editada linha a linha. Agora volta
  // inline, sem sair da tela, com a prévia intacta (mesmo padrão de
  // transacao-form.tsx/rateio-form.tsx).
  const [resultado, formAction, travaLimpeza] = useFormularioSemApagar(action);

  const comAdministracao = transacao.status === "Imóvel em Locação";
  const semAdministracao = transacao.status === "Imóvel em locação sem administração";

  const baseData = useMemo(() => {
    if (!transacao.data_assinatura) return hojeInputDate();
    return new Date(transacao.data_assinatura).toISOString().slice(0, 10);
  }, [transacao.data_assinatura]);

  const [qtdMeses, setQtdMeses] = useState(mesesJaGerados === 0 ? 3 : 1);
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    Array.from({ length: semAdministracao ? 1 : mesesJaGerados === 0 ? 3 : 1 }, (_, i) =>
      linhaPadrao(mesesJaGerados + i + 1, transacao, categorias, baseData)
    )
  );

  function montarPrevia() {
    const n = semAdministracao ? 1 : Math.max(1, qtdMeses);
    setLinhas(Array.from({ length: n }, (_, i) => linhaPadrao(mesesJaGerados + i + 1, transacao, categorias, baseData)));
  }

  function atualizarLinha(indice: number, campo: keyof Linha, valor: string) {
    setLinhas((prev) => prev.map((l, i) => (i === indice ? { ...l, [campo]: valor } : l)));
  }

  function removerLinha(indice: number) {
    setLinhas((prev) => prev.filter((_, i) => i !== indice));
  }

  // Linha extra manual — com opção de Recorrência pra quando a mesma cobrança
  // se repete por vários meses (ex.: uma taxa fixa lançada por 12 meses
  // seguidos). Diferente do Parcelado do Financeiro (que DIVIDE um valor
  // total em N pedaços), a Recorrência aqui REPETE o mesmo Valor informado
  // em cada uma das N linhas, uma por mês a partir do Vencimento — dividir
  // um valor total em parcelas só fica disponível lá no Financeiro.
  const [novaLinha, setNovaLinha] = useState({
    categoriaId: "",
    descricao: "",
    valorTexto: "",
    vencimento: hojeInputDate(),
    recorrente: false,
    parcelasTexto: ""
  });

  function adicionarLinhaExtra() {
    const qtd = novaLinha.recorrente ? Math.max(1, Number(novaLinha.parcelasTexto) || 1) : 1;
    const categoriaId = novaLinha.categoriaId || categorias.find((c) => c.nome === CATEGORIA_MENSAL)?.id || "";

    const novasLinhas: Linha[] = Array.from({ length: qtd }, (_, indice) => {
      const i = indice + 1;
      const vencimentoOcorrencia = i === 1 ? novaLinha.vencimento : somarMeses(novaLinha.vencimento, i - 1) || novaLinha.vencimento;
      return {
        categoriaId,
        rotulo: qtd > 1 ? `Extra — recorrência ${i}/${qtd}` : "Extra",
        valorTexto: novaLinha.valorTexto,
        vencimento: vencimentoOcorrencia,
        descricao: novaLinha.descricao
      };
    });

    setLinhas((prev) => [...prev, ...novasLinhas]);
    setNovaLinha({ categoriaId: "", descricao: "", valorTexto: "", vencimento: hojeInputDate(), recorrente: false, parcelasTexto: "" });
  }

  const linhasParaEnviar = useMemo(
    () =>
      linhas.map((l) => ({
        categoria_id: l.categoriaId,
        valor: valorEditavelParaDecimal(l.valorTexto) ?? 0,
        vencimento: l.vencimento,
        descricao: l.descricao
      })),
    [linhas]
  );

  const totalPrevia = linhasParaEnviar.reduce((acc, l) => acc + l.valor, 0);

  if (!comAdministracao && !semAdministracao) return null;

  if (semAdministracao && mesesJaGerados > 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">Movimentação</div>
        <p className="text-xs text-gray-400">
          Essa Locação sem administração já teve a movimentação gerada — veja a lista de movimentações abaixo. Sem
          administração só gera 1 (pra rodar o rateio uma vez).
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="text-sm font-bold text-gray-800">
          Gerar movimentação {mesesJaGerados > 0 && <span className="text-gray-400 font-normal">(continuando do mês {mesesJaGerados + 1})</span>}
        </div>
        {comAdministracao && (
          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-600">Quantos meses gerar agora</label>
            <input
              type="number"
              min={1}
              className="text-xs border border-gray-300 rounded-lg px-2 py-1 w-16"
              value={qtdMeses}
              onChange={(e) => setQtdMeses(Number(e.target.value) || 1)}
            />
            <button
              type="button"
              onClick={montarPrevia}
              className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 font-semibold text-gray-700 hover:bg-gray-50"
            >
              Montar prévia
            </button>
          </div>
        )}
      </div>

      <p className="text-[11px] text-gray-400 mb-3">
        Prévia editável — confira categoria, valor e vencimento de cada linha antes de confirmar (contrato atípico?
        ajusta aqui mesmo, sem problema).
      </p>

      <div className="flex flex-col gap-2">
        {linhas.map((linha, indice) => (
          <div
            key={indice}
            className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_110px_130px_36px] md:items-center border border-gray-100 rounded-lg p-2"
          >
            <div>
              <label className={LABEL}>{linha.rotulo}</label>
              <select
                className={CAMPO}
                value={linha.categoriaId}
                onChange={(e) => atualizarLinha(indice, "categoriaId", e.target.value)}
              >
                <option value="">—</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={LABEL}>Descrição</label>
              <input
                className={CAMPO}
                value={linha.descricao}
                onChange={(e) => atualizarLinha(indice, "descricao", e.target.value)}
              />
            </div>
            <div>
              <label className={LABEL}>Valor</label>
              <input
                className={CAMPO}
                value={linha.valorTexto}
                onChange={(e) => atualizarLinha(indice, "valorTexto", e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div>
              <label className={LABEL}>Vencimento</label>
              <input
                type="date"
                className={CAMPO}
                value={linha.vencimento}
                onChange={(e) => atualizarLinha(indice, "vencimento", e.target.value)}
              />
            </div>
            <button
              type="button"
              onClick={() => removerLinha(indice)}
              className="text-xs text-red-500 hover:text-red-700 self-end pb-2"
              title="Remover linha"
            >
              ✕
            </button>
          </div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_110px_130px_auto] md:items-end bg-gray-50/50 border border-dashed border-gray-200 rounded-lg p-3">
        <div>
          <label className={LABEL}>Categoria</label>
          <select
            className={CAMPO}
            value={novaLinha.categoriaId}
            onChange={(e) => setNovaLinha((a) => ({ ...a, categoriaId: e.target.value }))}
          >
            <option value="">—</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL}>Descrição</label>
          <input
            className={CAMPO}
            value={novaLinha.descricao}
            onChange={(e) => setNovaLinha((a) => ({ ...a, descricao: e.target.value }))}
          />
        </div>
        <div>
          <label className={LABEL}>{novaLinha.recorrente ? "Valor (repete em cada mês)" : "Valor"}</label>
          <input
            className={CAMPO}
            placeholder="0,00"
            value={novaLinha.valorTexto}
            onChange={(e) => setNovaLinha((a) => ({ ...a, valorTexto: e.target.value }))}
          />
        </div>
        <div>
          <label className={LABEL}>{novaLinha.recorrente ? "Vencimento da 1ª ocorrência" : "Vencimento"}</label>
          <input
            type="date"
            className={CAMPO}
            value={novaLinha.vencimento}
            onChange={(e) => setNovaLinha((a) => ({ ...a, vencimento: e.target.value }))}
          />
        </div>
        <button
          type="button"
          onClick={adicionarLinhaExtra}
          className="text-xs bg-white border border-gray-300 text-gray-700 rounded-lg px-3 py-1.5 font-semibold h-fit"
        >
          + Adicionar linha
        </button>

        <div className="md:col-span-5 flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={novaLinha.recorrente}
              onChange={(e) => setNovaLinha((a) => ({ ...a, recorrente: e.target.checked }))}
            />
            Recorrência (mesmo valor todo mês)
          </label>
          {novaLinha.recorrente && (
            <>
              <label className="text-xs text-gray-600">Quantos meses</label>
              <input
                type="number"
                min={2}
                className="text-xs border border-gray-300 rounded-lg px-2 py-1 w-20"
                value={novaLinha.parcelasTexto}
                onChange={(e) => setNovaLinha((a) => ({ ...a, parcelasTexto: e.target.value }))}
              />
              <span className="text-[11px] text-gray-400">
                Lança o mesmo valor em N meses seguidos, a partir do vencimento acima (não divide — pra dividir um
                valor total em parcelas, use o Financeiro).
              </span>
            </>
          )}
        </div>
      </div>

      {resultado?.erro && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg px-3 py-2 mt-3">
          {resultado.erro} — a prévia acima continua aí, é só corrigir e confirmar de novo.
        </div>
      )}

      <div className="flex items-center justify-between mt-4">
        <span className="text-xs text-gray-500">
          Total da prévia: <span className="font-semibold text-gray-800">{formatMoeda(totalPrevia)}</span> em{" "}
          {linhas.length} movimentação(ões)
        </span>
        <form
          action={formAction} ref={travaLimpeza}
          onSubmit={(e) => {
            if (linhas.length === 0) e.preventDefault();
          }}
        >
          <input type="hidden" name="transacao_id" value={transacao.id} />
          <input type="hidden" name="linhas" value={JSON.stringify(linhasParaEnviar)} />
          <BotaoComConfirmacao
            mensagem={`Gerar ${linhas.length} movimentação(ões) conforme a prévia acima?`}
            className="text-xs bg-primary text-white rounded-lg px-5 py-2 font-semibold"
            onClickAntes={() => linhas.length > 0}
          >
            Confirmar e gerar movimentação
          </BotaoComConfirmacao>
        </form>
      </div>
    </div>
  );
}
