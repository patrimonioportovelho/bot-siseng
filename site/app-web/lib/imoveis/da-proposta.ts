import { prisma } from "@/lib/prisma";
import { UF_PARA_ESTADO } from "@/lib/enderecos";
import { registrarEJogarErro } from "@/lib/erros";
import { ORIGEM_EXTERNO, chaveEndereco, mesmoImovel, partesDoEndereco } from "@/lib/imoveis/externo";
import { atualizarLocalizacao } from "@/lib/imoveis/localizacao";

// Liga a proposta de compra e venda a um imóvel do cadastro.
// Regra principal: imóvel escolhido ou já cadastrado NUNCA é alterado pela proposta. Só o externo criado pela
// própria proposta, e ainda sem corretor, acompanha as correções dela.

export type ImovelParaProposta = {
  id: string;
  codigo: string | null;
  endereco: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cep: string;
  cidade: string;
  estado: string;
  tipo: string | null;
  inscricao: string | null;
  valorVenda: number | null;
  descricao: string | null;
  corretor: string | null; // captador; nulo = sem corretor
  meu: boolean;
  externo: boolean;
};

// Lista para o corretor escolher. Sem dado de proprietário, de propósito.
export async function listarImoveisParaProposta(parceiroIdAtual: string): Promise<ImovelParaProposta[]> {
  const imoveis = await prisma.imoveis.findMany({
    where: { excluido: false },
    orderBy: { endereco: "asc" },
    select: {
      id: true, id_legado: true, endereco: true, rua: true, n_predial: true, complemento: true, bairro: true,
      tipo_imovel: true, inscricao: true, valor_venda: true, descricao: true, parceiro_id: true, origem: true,
      cidades: { select: { nome: true } },
      estados: { select: { nome: true } },
      parceiros: { select: { nome: true } }
    }
  });
  return imoveis.map((i) => ({
    id: i.id,
    codigo: i.id_legado,
    endereco: i.endereco ?? [i.rua, i.n_predial].filter(Boolean).join(", "),
    ...partesDoEndereco(i),
    cidade: i.cidades?.nome ?? "",
    estado: i.estados?.nome ?? "",
    tipo: i.tipo_imovel,
    inscricao: i.inscricao,
    valorVenda: i.valor_venda == null ? null : Number(i.valor_venda),
    descricao: i.descricao,
    corretor: i.parceiros?.nome ?? null,
    meu: i.parceiro_id === parceiroIdAtual,
    externo: i.origem === ORIGEM_EXTERNO
  }));
}

export type DadosImovelDeFora = {
  descricao: string | null;
  tipoImovel: string | null;
  inscricao: string | null;
  rua: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  estado: string | null;
  valor: number;
};

export type SituacaoImovel = "escolhido" | "criado" | "atualizado" | "ja_cadastrado";
type Resultado = { ok: true; imovelId: string; situacao: SituacaoImovel } | { ok: false; erro: string };

const igual = (a: string, b: string) => a.localeCompare(b, "pt-BR", { sensitivity: "base" }) === 0;

// A proposta guarda cidade e estado em texto; o cadastro de imóvel usa as listas.
async function localizar(cidade: string | null, estado: string | null) {
  if (!estado) return { estadoId: null, cidadeId: null, nomeEstado: null, nomeCidade: null };
  const nome = UF_PARA_ESTADO[estado.trim().toUpperCase()] ?? estado.trim();
  const est = (await prisma.estados.findMany({ select: { id: true, nome: true } })).find((e) => igual(e.nome, nome)) ?? null;
  const cid =
    est && cidade
      ? ((await prisma.cidades.findMany({ where: { estado_id: est.id }, select: { id: true, nome: true } })).find((c) => igual(c.nome, cidade.trim())) ?? null)
      : null;
  return { estadoId: est?.id ?? null, cidadeId: cid?.id ?? null, nomeEstado: est?.nome ?? estado, nomeCidade: cid?.nome ?? cidade };
}

export async function resolverImovelDaProposta(params: {
  modo: "siseng" | "fora";
  imovelId: string | null;
  propostaId: string | null;
  imovelAtualId: string | null;
  dados: DadosImovelDeFora;
}): Promise<Resultado> {
  const { modo, imovelId, propostaId, imovelAtualId, dados } = params;

  if (modo === "siseng") {
    if (!imovelId) return { ok: false, erro: "Escolha o imóvel do SisEng (ou marque \"Imóvel de fora\")." };
    const imovel = await prisma.imoveis.findFirst({ where: { id: imovelId, excluido: false }, select: { id: true } });
    if (!imovel) return { ok: false, erro: "Esse imóvel não está mais no cadastro. Atualize a página e escolha de novo." };
    return { ok: true, imovelId: imovel.id, situacao: "escolhido" };
  }

  const inscricaoDigitos = (dados.inscricao ?? "").replace(/\D/g, "");
  const local = await localizar(dados.cidade, dados.estado);
  const endereco = { rua: dados.rua, numero: dados.numero, complemento: dados.complemento };
  const registro = {
    descricao: dados.descricao,
    tipo_imovel: dados.tipoImovel,
    inscricao: inscricaoDigitos.length === 14 ? inscricaoDigitos : dados.inscricao,
    rua: dados.rua,
    n_predial: dados.numero,
    complemento: dados.complemento,
    bairro: dados.bairro,
    estado_id: local.estadoId,
    cidade_id: local.cidadeId,
    endereco:
      [[dados.rua, dados.numero].filter(Boolean).join(", "), dados.complemento, dados.bairro, local.nomeCidade, local.nomeEstado]
        .filter(Boolean)
        .join(" - ") || null,
    valor_venda: dados.valor
  };

  const atual = imovelAtualId
    ? await prisma.imoveis.findFirst({
        where: { id: imovelAtualId, excluido: false },
        select: { id: true, origem: true, parceiro_id: true, endereco: true, rua: true, n_predial: true, complemento: true, propostas: { select: { id: true } } }
      })
    : null;
  // externo criado por esta proposta, que ninguém reivindicou e nenhuma outra proposta usa
  const meuRascunho = !!atual && atual.origem === ORIGEM_EXTERNO && !atual.parceiro_id && atual.propostas.every((p) => p.id === propostaId);

  async function atualizar(id: string): Promise<Resultado> {
    await prisma.imoveis
      .update({ where: { id }, data: { ...registro, tipo_imovel: dados.tipoImovel ?? undefined, inscricao: registro.inscricao ?? undefined, updated_at: new Date() } })
      .catch((erro: unknown) => registrarEJogarErro({ entidadeTipo: "imoveis", acao: "atualizar_externo_via_proposta", erro }));
    await atualizarLocalizacao(id, 4000);
    return { ok: true, imovelId: id, situacao: "atualizado" };
  }

  if (atual && chaveEndereco(partesDoEndereco(atual)) === chaveEndereco(endereco)) {
    return meuRascunho ? atualizar(atual.id) : { ok: true, imovelId: atual.id, situacao: "ja_cadastrado" };
  }

  const digitosNumero = (dados.numero ?? "").match(/\d+/)?.[0];
  if (digitosNumero) {
    const candidatos = await prisma.imoveis.findMany({
      // o número pode estar no campo próprio ou só no texto do endereço
      where: {
        excluido: false,
        OR: [{ n_predial: { contains: digitosNumero } }, { endereco: { contains: digitosNumero } }, { rua: { contains: digitosNumero } }],
        ...(atual ? { id: { not: atual.id } } : {})
      },
      select: { id: true, endereco: true, rua: true, n_predial: true, complemento: true, cidade_id: true },
      orderBy: { created_at: "asc" }
    });
    const achado = candidatos.find(
      (c) => (!c.cidade_id || !local.cidadeId || c.cidade_id === local.cidadeId) && mesmoImovel(endereco, partesDoEndereco(c))
    );
    if (achado) return { ok: true, imovelId: achado.id, situacao: "ja_cadastrado" };
  }

  if (atual && meuRascunho) return atualizar(atual.id);

  const novo = await prisma.imoveis
    .create({ data: { ...registro, origem: ORIGEM_EXTERNO }, select: { id: true } })
    .catch((erro: unknown) => registrarEJogarErro({ entidadeTipo: "imoveis", acao: "criar_externo_via_proposta", erro }));
  await atualizarLocalizacao(novo.id, 4000);
  return { ok: true, imovelId: novo.id, situacao: "criado" };
}
