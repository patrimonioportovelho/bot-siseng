import { formatDataCalendario } from "@/lib/format";
import type { DadosDimob } from "@/lib/financeiro/dimob";
import { MESES_CURTOS } from "@/lib/financeiro/dimob-regras";
import { EMPRESA } from "@/lib/financeiro/pdf-padrao";
import { E, criarPlanilha } from "@/lib/financeiro/planilha";

const data = (iso: string) => (iso ? formatDataCalendario(new Date(`${iso}T00:00:00Z`)) : "–");
const cep = (v: string | undefined) => (v ? `${v.slice(0, 5)}-${v.slice(5)}` : "–");

// Planilha de conferência para o contador: uma linha por mês de cada locação, depois as vendas e as pendências.
export function gerarDimobXlsx(d: DadosDimob, modelo: Buffer): Buffer {
  const p = criarPlanilha([30, 18, 30, 18, 44, 11, 12, 8, 15, 15, 34]);
  const ultima = p.ultima;
  const secao = (titulo: string) => {
    p.vazia();
    p.linha({ 0: { v: titulo, e: E.secao, ate: ultima } }, 18);
  };
  const cabecalho = (titulos: string[]) =>
    p.linha(Object.fromEntries(titulos.map((v, i) => [i, { v, e: v.startsWith("R$") ? E.cabDir : E.cab }])), 28);
  const texto = (v: string) => ({ v: v || "–", e: E.texto });
  const moeda = (v: number) => ({ v, e: E.moeda });

  p.faixa();
  p.vazia();
  p.linha({ 0: { v: `Conferência DIMOB – ano ${d.ano}`, e: E.titulo, ate: ultima } }, 24);
  p.linha({ 0: { v: `${EMPRESA}. Relatório de conferência: não é o arquivo de entrega.`, e: E.pequeno, ate: ultima } });

  secao("Locações");
  cabecalho(["Locador", "CPF/CNPJ", "Locatário", "CPF/CNPJ", "Imóvel", "CEP", "Contrato", "Mês", "R$ Aluguel", "R$ Comissão", "Observação"]);
  const primeira = p.proxima();
  for (const l of d.locacoes) {
    for (const m of l.meses) {
      p.linha(
        {
          0: texto(l.locador.nome), 1: texto(l.locador.documento), 2: texto(l.locatario.nome), 3: texto(l.locatario.documento),
          4: texto(l.imovel?.endereco ?? ""), 5: texto(cep(l.imovel?.cep)), 6: texto(data(l.contrato)), 7: texto(MESES_CURTOS[m.mes - 1]),
          8: moeda(m.aluguel), 9: moeda(m.comissao), 10: { v: m.aviso, e: E.texto }
        },
        28
      );
    }
  }
  const fim = p.proxima() - 1;
  if (fim >= primeira) {
    const soma = (campo: "aluguel" | "comissao") => Math.round(d.locacoes.reduce((s, l) => s + l[campo], 0) * 100) / 100;
    p.linha({
      0: { v: "Total das locações", e: E.total, ate: 7 },
      8: { v: soma("aluguel"), e: E.totalMoeda, f: `SUM(I${primeira}:I${fim})` },
      9: { v: soma("comissao"), e: E.totalMoeda, f: `SUM(J${primeira}:J${fim})` },
      10: { v: "", e: E.total }
    });
  }

  secao("Vendas intermediadas");
  cabecalho(["Vendedor", "CPF/CNPJ", "Comprador", "CPF/CNPJ", "Imóvel", "CEP", "Contrato", "Loja", "R$ Venda", "R$ Comissão", "R$ Recebido"]);
  for (const v of d.vendas) {
    p.linha(
      {
        0: texto(v.vendedor.nome), 1: texto(v.vendedor.documento), 2: texto(v.comprador.nome), 3: texto(v.comprador.documento),
        4: texto(v.imovel?.endereco ?? ""), 5: texto(cep(v.imovel?.cep)), 6: texto(data(v.contrato)), 7: texto(v.loja),
        8: moeda(v.valor), 9: moeda(v.comissao), 10: moeda(v.recebido)
      },
      28
    );
  }

  secao(`Pendências (${d.pendencias.length})`);
  for (const q of d.pendencias) p.linha({ 0: { v: q.onde, e: E.texto, ate: 4 }, 5: { v: q.texto, e: E.texto, ate: ultima } }, 28);

  return p.gerar({ aba: `DIMOB ${d.ano}`, rodape: `Conferência DIMOB ${d.ano}`, modelo, paisagem: true });
}
