// Composição de um lançamento (o que soma e o que diminui) e as regras do Demonstrativo de Repasse.
// Sem acesso a banco: usado tanto na tela quanto na geração do PDF e da planilha.

export type ItemComposicao = { descricao: string; somar: number; diminuir: number };

export type ContaCredito = {
  titular: string;
  banco: string;
  agencia: string;
  conta: string;
  tipo_pix: string;
  pix: string;
};

export type Composicao = {
  itens: ItemComposicao[];
  referencia: string; // "2026-11"
  referente: string; // como aparece no histórico: "aluguel de novembro"
  forma: string; // PIX, TED...
  conta: ContaCredito;
  observacao: string;
};

export const TAXA_ADM = "Taxa de administração";

// Linhas que sempre aparecem no demonstrativo, mesmo zeradas — o cliente vê o que foi e o que não foi cobrado.
export const ITENS_PADRAO = [
  "Aluguel",
  "IPTU / TRSD",
  "Condomínio",
  "Água",
  "Internet",
  "Juros / multa",
  "Caução",
  TAXA_ADM,
  "Manutenção do imóvel",
  "Outras taxas"
];

export const FORMAS_PAGAMENTO = ["PIX", "TED", "Depósito", "Dinheiro", "Boleto"];

export const CATEGORIA_REPASSE_PRIMEIRA = "Repasse Proprietários Primeira Locação";
export const CATEGORIAS_REPASSE_LOCACAO = ["Repassa Proprietários Locações", CATEGORIA_REPASSE_PRIMEIRA];

export const CONTA_ORIGEM = "Sicredi, cooperativa/conta 0821/75738-8, JV Serviços de Engenharia, Consultoria e Negócios Imobiliários Ltda";

export const CONTA_VAZIA: ContaCredito = { titular: "", banco: "", agencia: "", conta: "", tipo_pix: "", pix: "" };

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const centavos = (v: number) => Math.round((Number.isFinite(v) ? v : 0) * 100);

export function totais(itens: readonly ItemComposicao[]) {
  const somar = itens.reduce((t, i) => t + centavos(i.somar), 0);
  const diminuir = itens.reduce((t, i) => t + centavos(i.diminuir), 0);
  return { somar: somar / 100, diminuir: diminuir / 100, liquido: (somar - diminuir) / 100 };
}

export const mesmoValor = (a: number, b: number) => centavos(a) === centavos(b);

// O aluguel de um mês é repassado no mês seguinte: a referência sugerida é o mês anterior ao vencimento.
export function referenciaSugerida(vencimento: Date): string {
  const d = new Date(Date.UTC(vencimento.getUTCFullYear(), vencimento.getUTCMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function mesPorExtenso(referencia: string): string {
  const [ano, mes] = referencia.split("-").map(Number);
  return MESES[mes - 1] ? `${MESES[mes - 1]}/${ano}` : referencia;
}

export const nomeDoMes = (referencia: string) => MESES[Number(referencia.split("-")[1]) - 1] ?? referencia;

// Lê o que está gravado no banco sem confiar no formato.
export function lerComposicao(json: unknown): Composicao | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.itens)) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const conta = (o.conta ?? {}) as Record<string, unknown>;
  return {
    itens: o.itens.map((i) => {
      const item = (i ?? {}) as Record<string, unknown>;
      return { descricao: s(item.descricao), somar: n(item.somar), diminuir: n(item.diminuir) };
    }),
    referencia: s(o.referencia),
    referente: s(o.referente),
    forma: s(o.forma),
    conta: {
      titular: s(conta.titular),
      banco: s(conta.banco),
      agencia: s(conta.agencia),
      conta: s(conta.conta),
      tipo_pix: s(conta.tipo_pix),
      pix: s(conta.pix)
    },
    observacao: s(o.observacao)
  };
}

// As linhas na ordem do demonstrativo: primeiro as padrão (somando repetidas), depois as criadas à mão.
export function linhasDoDemonstrativo(itens: readonly ItemComposicao[]): ItemComposicao[] {
  const chave = (t: string) => t.trim().toLowerCase();
  const padrao = ITENS_PADRAO.map((descricao) => {
    const iguais = itens.filter((i) => chave(i.descricao) === chave(descricao));
    const t = totais(iguais);
    return { descricao, somar: t.somar, diminuir: t.diminuir };
  });
  const extras = itens.filter((i) => !ITENS_PADRAO.some((p) => chave(p) === chave(i.descricao)) && (i.somar || i.diminuir));
  return [...padrao, ...extras];
}

// Composição sugerida para um repasse de locação ainda não detalhado: aluguel e taxa de administração da transação.
// Só vale se fechar com o valor lançado; senão fica tudo numa linha, pra pessoa detalhar.
export function sugerirComposicao(o: { aluguel: number; condominio: number; taxaAdm: number; valor: number }): { itens: ItemComposicao[]; fecha: boolean } {
  const itens: ItemComposicao[] = [
    { descricao: "Aluguel", somar: o.aluguel - o.condominio, diminuir: 0 },
    ...(o.condominio > 0 ? [{ descricao: "Condomínio", somar: o.condominio, diminuir: 0 }] : []),
    ...(o.taxaAdm > 0 ? [{ descricao: TAXA_ADM, somar: 0, diminuir: o.taxaAdm }] : [])
  ];
  const fecha = mesmoValor(totais(itens).liquido, o.valor);
  return { itens: fecha ? itens : [{ descricao: "Aluguel", somar: o.valor, diminuir: 0 }], fecha };
}

// ----- Relatório de repasses por período -----

export type Repasse = {
  id: string;
  referente: string;
  vencimento: string; // "2026-11-15"
  pagamento: string | null; // nulo = ainda não marcado como pago
  valor: number;
  itens: ItemComposicao[];
  detalhado: boolean; // false = sem composição conferida: entrou como uma linha só
};

export type Periodo = { de: string; ate: string }; // meses "2026-10"; vazio = sem limite

const dentro = (mes: string, p: Periodo) => (!p.de || mes >= p.de) && (!p.ate || mes <= p.ate);

// Soma dos centavos de cada linha: o período vale pelo mês do pagamento (o que foi efetivado).
export function resumoDoPeriodo(repasses: readonly Repasse[], periodo: Periodo, hoje: string) {
  const pagos = repasses
    .filter((r) => r.pagamento && dentro(r.pagamento.slice(0, 7), periodo))
    .sort((a, b) => a.pagamento!.localeCompare(b.pagamento!) || a.vencimento.localeCompare(b.vencimento));
  const emAberto = repasses.filter((r) => !r.pagamento && r.vencimento < hoje && dentro(r.vencimento.slice(0, 7), periodo)).length;
  const todos = pagos.flatMap((r) => r.itens);
  const nomes = [...new Set([...ITENS_PADRAO, ...todos.map((i) => i.descricao)])];
  const porItem = nomes
    .map((descricao) => {
      const t = totais(todos.filter((i) => i.descricao === descricao));
      return { descricao, somar: t.somar, diminuir: t.diminuir };
    })
    .filter((i) => i.somar || i.diminuir);
  return { pagos, emAberto, porItem, ...totais(todos) };
}

export function mesAnterior(mes: string, quantos: number): string {
  const [ano, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(ano, m - 1 - quantos, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function descreverPeriodo(p: Periodo): string {
  if (!p.de && !p.ate) return "todo o contrato";
  if (p.de === p.ate) return mesPorExtenso(p.de);
  if (!p.de) return `até ${mesPorExtenso(p.ate)}`;
  if (!p.ate) return `a partir de ${mesPorExtenso(p.de)}`;
  return `${mesPorExtenso(p.de)} a ${mesPorExtenso(p.ate)}`;
}

export const textoDaComposicao = (itens: readonly ItemComposicao[], moeda: (v: number) => string) =>
  itens
    .flatMap((i) => [i.somar ? `${i.descricao} + ${moeda(i.somar)}` : "", i.diminuir ? `${i.descricao} – ${moeda(i.diminuir)}` : ""])
    .filter(Boolean)
    .join("  ·  ");

// Depois de um reajuste do aluguel, os repasses antigos só fecham com os valores de antes.
export function sugerirComHistorico(base: Parameters<typeof sugerirComposicao>[0], anteriores: readonly { aluguel: number; taxaAdm: number }[]) {
  const atual = sugerirComposicao(base);
  if (atual.fecha) return atual;
  for (const valores of anteriores) {
    const sugestao = sugerirComposicao({ ...base, ...valores });
    if (sugestao.fecha) return sugestao;
  }
  return atual;
}
