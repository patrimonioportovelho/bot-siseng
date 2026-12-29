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
