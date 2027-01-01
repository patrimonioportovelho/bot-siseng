import { prisma } from "@/lib/prisma";
import { historicoDe, type Tipo } from "@/lib/transacoes/historico";
import { COLUNAS_KANBAN, labelColuna, TIPO_GESTAO_LABEL } from "@/lib/gestoes/opcoes";
import type { ItemDoImovel, GrupoHistorico } from "@/lib/imoveis/historico";

export const CAMPOS_GESTAO: [string, string, Tipo][] = [
  ["coluna", "Etapa", "texto"],
  ["valor_venda", "Valor", "moeda"],
  ["porc_honorario", "Honorário", "percentual"],
  ["data_assinatura", "Data de assinatura", "data"],
  ["prazo_gestao_dias", "Prazo (dias)", "texto"],
  ["parceiro_id", "Corretor", "pessoa"],
  ["chave_com", "Chave com", "texto"],
  ["excluido", "Apagada", "simnao"]
];

const idsDasEtapas = new RegExp(`\\b(${COLUNAS_KANBAN.map((c) => c.id).join("|")})\\b`, "g");
// nos registros o quadro aparece pelo código da coluna: troca pelo nome
export const nomearEtapas = (detalhe: string) => detalhe.replace(idsDasEtapas, (id) => labelColuna(id));

// O que aconteceu com uma captação/gestão. `interno` inclui anotações e atividades, que só o administrativo vê.
export async function historicoDaGestao(gestaoId: string, { interno }: { interno: boolean }): Promise<ItemDoImovel[]> {
  const [gestao, logs] = await Promise.all([
    prisma.gestoes.findUnique({
      where: { id: gestaoId },
      select: {
        tipo: true,
        data_cadastro: true,
        data_assinatura: true,
        anuncio_confirmado_em: true,
        atividades: { select: { id: true, titulo: true, data: true, feito: true, notas: true } },
        notas: { select: { id: true, texto: true, criado_em: true } }
      }
    }),
    historicoDe(gestaoId, [], CAMPOS_GESTAO)
  ]);
  if (!gestao) return [];

  const nome = TIPO_GESTAO_LABEL[gestao.tipo] ?? "Gestão";
  const itens: ItemDoImovel[] = logs.map((l) => ({ ...l, grupo: "negocios", detalhes: l.detalhes.map(nomearEtapas) }));
  const marco = (id: string, quando: Date | null, grupo: GrupoHistorico, acao: string, detalhes: (string | null)[] = [], soData = false) => {
    if (!quando || quando.getTime() > Date.now()) return;
    itens.push({ id, quando: quando.toISOString(), quem: null, acao, grupo, soData, detalhes: detalhes.filter((d): d is string => !!d) });
  };

  if (!logs.some((l) => l.acao.startsWith("Cadastrou"))) marco("cadastro", gestao.data_cadastro, "cadastro", `${nome} aberta`, [], true);
  marco("assinatura", gestao.data_assinatura, "negocios", gestao.tipo === "captacao" ? "Data da ficha de captação" : "Data do contrato de gestão", [], true);
  marco("anuncio", gestao.anuncio_confirmado_em, "negocios", "Anúncio no site confirmado");
  if (interno) {
    for (const a of gestao.atividades) marco(`a-${a.id}`, a.data, "servicos", `${a.feito ? "Atividade feita" : "Atividade marcada"}: ${a.titulo}`, [a.notas], true);
    for (const n of gestao.notas) marco(`n-${n.id}`, n.criado_em, "negocios", "Anotação", [n.texto]);
  }
  return itens.sort((a, b) => b.quando.localeCompare(a.quando));
}
