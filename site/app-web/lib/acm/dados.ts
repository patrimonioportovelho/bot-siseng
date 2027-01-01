import type { acm_amostras } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { enderecosDasFotos } from "@/lib/acm/servidor";
import { FAIXAS, baseInicial, type Base, type Faixa } from "@/lib/acm/calculo";
import { fichaDoJson } from "@/lib/gestoes/ficha";

// Tudo o que a aba "Estudo de mercado" mostra, já em tipos simples para ir ao navegador.
export type AmostraTela = {
  id: string;
  tipo_imovel: string | null;
  titulo: string | null;
  anunciado_por: string | null;
  anunciado_em: string | null;
  endereco: string;
  area_total: number | null;
  area_construida: number | null;
  valor: number;
  valor_tipo: string;
  condominio: number | null;
  iptu: number | null;
  ano_construcao: number | null;
  dormitorios: number | null;
  suites: number | null;
  banheiros: number | null;
  vagas: number | null;
  observacoes: string | null;
  url: string | null;
  foto_caminho: string | null;
  fotoUrl: string | null;
  podeEditar: boolean;
  km?: number | null; // distância do imóvel avaliado, na busca do banco
};

export type EstudoTela = {
  imovel: {
    tipo: string | null;
    endereco: string;
    area_total: number | null;
    area_construida: number | null;
    dormitorios: number | null;
    suites: number | null;
    banheiros: number | null;
    vagas: number | null;
    fotoUrl: string | null;
  };
  base: Base;
  pct: Record<Faixa, number>;
  valor: Record<Faixa, number | null>;
  mostrar: Record<Faixa, boolean>;
  apresentar_como: "corretor" | "empresa";
  apresentar_parceiro_id: string;
  conclusao: string;
  amostras: AmostraTela[];
  corretores: { id: string; nome: string }[];
};

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const amostraParaTela = (a: acm_amostras, fotos: Map<string, string>, eu: string | null, admin: boolean): AmostraTela => ({
  id: a.id,
  tipo_imovel: a.tipo_imovel,
  titulo: a.titulo,
  anunciado_por: a.anunciado_por,
  anunciado_em: a.anunciado_em ? a.anunciado_em.toISOString().slice(0, 10) : null,
  endereco: a.endereco,
  area_total: n(a.area_total),
  area_construida: n(a.area_construida),
  valor: Number(a.valor),
  valor_tipo: a.valor_tipo,
  condominio: n(a.condominio),
  iptu: n(a.iptu),
  ano_construcao: a.ano_construcao,
  dormitorios: a.dormitorios,
  suites: a.suites,
  banheiros: a.banheiros,
  vagas: a.vagas,
  observacoes: a.observacoes,
  url: a.url,
  foto_caminho: a.foto_caminho,
  fotoUrl: a.foto_caminho ? (fotos.get(a.foto_caminho) ?? null) : null,
  podeEditar: admin || (!!eu && a.criado_por === eu)
});

// área digitada na ficha de captação ("120,5") aproveitada quando o imóvel ainda não tem
const daFicha = (v: string | undefined) => {
  const x = Number((v ?? "").replace(/[^\d,.]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", "."));
  return Number.isFinite(x) && x > 0 ? x : null;
};

export async function carregarEstudo(gestaoId: string, quem: { parceiroId: string | null; admin: boolean }): Promise<EstudoTela | null> {
  const gestao = await prisma.gestoes.findUnique({
    where: { id: gestaoId },
    select: {
      parceiro_id: true,
      ficha: true,
      imoveis: { select: { tipo_imovel: true, endereco: true, rua: true, n_predial: true, bairro: true, id_legado: true, area_total: true, area_construida: true, dormitorios: true, suites: true, banheiros: true, vagas: true, foto_caminho: true } }
    }
  });
  if (!gestao) return null;
  const [estudo, corretores] = await Promise.all([
    prisma.estudos_mercado.findUnique({ where: { gestao_id: gestaoId }, include: { amostras: { orderBy: { ordem: "asc" }, include: { amostra: true } } } }),
    prisma.parceiros.findMany({
      where: { OR: [{ funcao: { in: ["Corretor", "Corretor Estagiário"] }, status_funcao: "Ativo" }, ...(gestao.parceiro_id ? [{ id: gestao.parceiro_id }] : [])] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    })
  ]);
  const amostras = estudo?.amostras.map((x) => x.amostra) ?? [];
  const im = gestao.imoveis;
  const fotos = await enderecosDasFotos([im.foto_caminho, ...amostras.map((a) => a.foto_caminho)]);
  const ficha = fichaDoJson(gestao.ficha);

  const porFaixa = <T,>(f: (id: Faixa, padrao: number) => T) => Object.fromEntries(FAIXAS.map((x) => [x.id, f(x.id, x.pct)])) as Record<Faixa, T>;
  return {
    imovel: {
      tipo: im.tipo_imovel,
      endereco: im.endereco || [im.rua, im.n_predial, im.bairro].filter(Boolean).join(", ") || im.id_legado || "Imóvel",
      area_total: n(im.area_total) ?? daFicha(ficha.campos.areaTotal),
      area_construida: n(im.area_construida) ?? daFicha(ficha.campos.areaUtil),
      dormitorios: im.dormitorios,
      suites: im.suites,
      banheiros: im.banheiros,
      vagas: im.vagas,
      fotoUrl: im.foto_caminho ? (fotos.get(im.foto_caminho) ?? null) : null
    },
    base: (estudo?.base as Base) ?? baseInicial(im.tipo_imovel),
    pct: porFaixa((id, padrao) => n(estudo?.[`pct_${id}`]) ?? padrao),
    valor: porFaixa((id) => n(estudo?.[`valor_${id}`])),
    mostrar: porFaixa((id) => estudo?.[`mostrar_${id}`] ?? id !== "otimista"),
    apresentar_como: (estudo?.apresentar_como as "corretor" | "empresa") ?? "corretor",
    apresentar_parceiro_id: estudo?.apresentar_parceiro_id ?? (quem.admin ? gestao.parceiro_id : quem.parceiroId) ?? "",
    conclusao: estudo?.conclusao ?? "",
    amostras: amostras.map((a) => amostraParaTela(a, fotos, quem.parceiroId, quem.admin)),
    corretores
  };
}
