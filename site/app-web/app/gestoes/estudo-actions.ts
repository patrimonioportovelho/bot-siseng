"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAdminSession, requireEdicao } from "@/lib/auth";
import { requirePortalSession } from "@/lib/portal-auth";
import { ruaEBairro } from "@/lib/acm/endereco";
import { localizarAmostra } from "@/lib/acm/localizar";
import { baseInicial } from "@/lib/acm/calculo";
import { cidadeDoIbge } from "@/lib/imoveis/ibge";
import { amostraParaTela, type AmostraTela } from "@/lib/acm/dados";
import { enderecosDasFotos, guardarFoto, guardarFotoDoLink, lerLink } from "@/lib/acm/servidor";
import { TIPOS_AMOSTRA, numeroDigitado } from "@/lib/acm/opcoes";

// Estudo de mercado, usado no portal (corretor, só na etiqueta dele) e no administrativo (quem tem edição em
// Atividades). Quem é a pessoa sai sempre da sessão, nunca da tela.
type Area = "portal" | "admin";
type R<T = object> = ({ ok: true } & T) | { ok: false; erro: string };
type Ator = { parceiroId: string; admin: boolean };

const redirecionou = (e: unknown) => !!e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

async function quem(area: Area): Promise<Ator> {
  if (area === "admin") return { parceiroId: (await requireEdicao("atividades")).parceiroId, admin: true };
  return { parceiroId: (await requirePortalSession()).parceiroId, admin: false };
}
async function daEtiqueta(a: Ator, gestaoId: string) {
  return prisma.gestoes.findFirst({ where: { id: gestaoId, excluido: false, ...(a.admin ? {} : { parceiro_id: a.parceiroId }) }, select: { id: true, imovel_id: true } });
}

async function rodar<T extends object>(area: Area, gestaoId: string | null, fn: (a: Ator, g: { id: string; imovel_id: string } | null) => Promise<R<T>>): Promise<R<T>> {
  try {
    const a = await quem(area);
    const g = gestaoId ? await daEtiqueta(a, gestaoId) : null;
    if (gestaoId && !g) return { ok: false, erro: "Este imóvel não é do seu cadastro." };
    const r = await fn(a, g);
    if (r.ok && gestaoId) for (const p of [`/portal/gestao/${gestaoId}`, `/gestoes/${gestaoId}`]) revalidatePath(p);
    return r;
  } catch (e) {
    if (redirecionou(e)) throw e;
    console.error("estudo de mercado:", e instanceof Error ? e.message : e);
    return { ok: false, erro: "Não foi possível concluir agora. Tente de novo." };
  }
}

const txt = (f: FormData, c: string, max = 300) => String(f.get(c) ?? "").trim().slice(0, max) || null;
const dec = (f: FormData, c: string) => numeroDigitado(String(f.get(c) ?? ""));
const int = (f: FormData, c: string) => {
  const t = String(f.get(c) ?? "").trim();
  const n = Number(t);
  return t && Number.isInteger(n) && n >= 0 && n < 3000 ? n : null;
};
const arquivoDe = async (f: FormData) => {
  const a = f.get("foto");
  if (!(a instanceof File) || !a.size) return null;
  if (!a.type.startsWith("image/") || a.size > 1_900_000) throw new Error("foto inválida");
  return guardarFoto(Buffer.from(await a.arrayBuffer()));
};

async function estudoDa(gestaoId: string, a: Ator) {
  const g = await prisma.gestoes.findUnique({ where: { id: gestaoId }, select: { imoveis: { select: { tipo_imovel: true } } } });
  return prisma.estudos_mercado.upsert({ where: { gestao_id: gestaoId }, create: { gestao_id: gestaoId, criado_por: a.parceiroId, base: baseInicial(g?.imoveis.tipo_imovel) }, update: {}, select: { id: true } });
}

async function incluir(gestaoId: string, a: Ator, amostraId: string) {
  const estudo = await estudoDa(gestaoId, a);
  const ultima = await prisma.estudos_mercado_amostras.findFirst({ where: { estudo_id: estudo.id }, orderBy: { ordem: "desc" }, select: { ordem: true } });
  await prisma.estudos_mercado_amostras.upsert({
    where: { estudo_id_amostra_id: { estudo_id: estudo.id, amostra_id: amostraId } },
    create: { estudo_id: estudo.id, amostra_id: amostraId, ordem: (ultima?.ordem ?? -1) + 1 },
    update: {}
  });
}

export async function salvarImovelDoEstudoAction(area: Area, gestaoId: string, f: FormData) {
  return rodar(area, gestaoId, async (a, g) => {
    const foto = await arquivoDe(f);
    const novo = {
      area_total: dec(f, "area_total"),
      area_construida: dec(f, "area_construida"),
      dormitorios: int(f, "dormitorios"),
      suites: int(f, "suites"),
      banheiros: int(f, "banheiros"),
      vagas: int(f, "vagas")
    };
    const antes = await prisma.imoveis.findUniqueOrThrow({
      where: { id: g!.imovel_id },
      select: { area_total: true, area_construida: true, dormitorios: true, suites: true, banheiros: true, vagas: true }
    });
    await prisma.imoveis.update({ where: { id: g!.imovel_id }, data: { ...novo, ...(foto ? { foto_caminho: foto } : {}), updated_at: new Date() } });
    const mudou = (Object.keys(novo) as (keyof typeof novo)[]).filter((k) => (antes[k] === null ? null : Number(antes[k])) !== novo[k]);
    if (mudou.length)
      await prisma.logs_alteracao.create({
        data: {
          parceiro_id: a.parceiroId,
          entidade_tipo: "imoveis",
          entidade_id: g!.imovel_id,
          acao: "editar",
          dados_antes: Object.fromEntries(mudou.map((k) => [k, antes[k] === null ? null : Number(antes[k])])),
          dados_depois: Object.fromEntries(mudou.map((k) => [k, novo[k]]))
        }
      });
    return { ok: true };
  });
}

// O ponto no mapa é um extra: sem ele a amostra é salva do mesmo jeito. Imóvel do sistema usa o ponto do cadastro.
async function pontoNoMapa(imovelOrigem: string | null, endereco: string, titulo: string, etiqueta: { imovel_id: string } | null) {
  const semPonto = { latitude: null, longitude: null, localizacao_origem: null };
  try {
    if (imovelOrigem) {
      const im = await prisma.imoveis.findUnique({ where: { id: imovelOrigem }, select: { latitude: true, longitude: true } });
      return im?.latitude != null && im.longitude != null ? { latitude: im.latitude, longitude: im.longitude, localizacao_origem: "cadastro" } : semPonto;
    }
    const alvo = etiqueta
      ? await prisma.imoveis.findUnique({ where: { id: etiqueta.imovel_id }, select: { endereco: true, cidades: { select: { nome: true } }, lojas: { select: { nome: true } } } })
      : null;
    return (await localizarAmostra(endereco, alvo ? cidadeDoIbge(alvo.cidades?.nome, alvo.lojas?.nome, alvo.endereco) : null, titulo)) ?? semPonto;
  } catch (e) {
    console.error("ponto da amostra:", e instanceof Error ? e.message : e);
    return {};
  }
}

// Cria ou corrige uma amostra do banco e, vindo de uma etiqueta, já a inclui no estudo.
export async function salvarAmostraAction(area: Area, gestaoId: string | null, f: FormData) {
  return rodar(area, gestaoId, async (a, g) => {
    const id = txt(f, "id");
    const endereco = txt(f, "endereco");
    const valor = dec(f, "valor");
    const area_total = dec(f, "area_total");
    const area_construida = dec(f, "area_construida");
    if (!endereco) return { ok: false, erro: "Informe o endereço." };
    if (!valor) return { ok: false, erro: "Informe o valor." };
    if (!area_total && !area_construida) return { ok: false, erro: "Informe a área construída ou a área total." };

    const atual = id ? await prisma.acm_amostras.findUnique({ where: { id }, select: { criado_por: true, foto_caminho: true, imovel_id: true } }) : null;
    if (id && (!atual || (!a.admin && atual.criado_por !== a.parceiroId))) return { ok: false, erro: "Só quem cadastrou a amostra (ou o administrativo) pode alterá-la." };

    const link = txt(f, "url", 1000);
    const fotoLink = txt(f, "foto_url", 1000);
    const foto = (await arquivoDe(f)) ?? (fotoLink ? await guardarFotoDoLink(fotoLink) : null);
    const tipo = txt(f, "tipo_imovel");
    const data = /^\d{4}-\d{2}-\d{2}$/.test(String(f.get("anunciado_em") ?? "")) ? new Date(`${f.get("anunciado_em")}T12:00:00Z`) : null;
    const origem = txt(f, "imovel_id");
    const doSistema = atual ? atual.imovel_id : origem && /^[0-9a-f-]{36}$/i.test(origem) ? origem : null;
    const dados = {
      ...(await pontoNoMapa(doSistema, endereco, txt(f, "titulo") ?? "", g)),
      tipo_imovel: tipo && TIPOS_AMOSTRA.includes(tipo) ? tipo : null,
      titulo: txt(f, "titulo", 200),
      anunciado_por: txt(f, "anunciado_por", 120),
      anunciado_em: data,
      endereco,
      area_total,
      area_construida,
      valor,
      valor_tipo: f.get("valor_tipo") === "vendido" ? "vendido" : "anunciado",
      condominio: dec(f, "condominio"),
      iptu: dec(f, "iptu"),
      ano_construcao: int(f, "ano_construcao"),
      dormitorios: int(f, "dormitorios"),
      suites: int(f, "suites"),
      banheiros: int(f, "banheiros"),
      vagas: int(f, "vagas"),
      observacoes: txt(f, "observacoes", 1000),
      url: link && /^https?:\/\//i.test(link) ? link : null,
      foto_caminho: foto ?? atual?.foto_caminho ?? null,
      updated_at: new Date()
    };
    const salva = id
      ? await prisma.acm_amostras.update({ where: { id }, data: dados, select: { id: true } })
      : await prisma.acm_amostras.create({ data: { ...dados, imovel_id: doSistema, criado_por: a.parceiroId }, select: { id: true } });
    if (gestaoId) await incluir(gestaoId, a, salva.id);
    return { ok: true };
  });
}

export async function incluirAmostraAction(area: Area, gestaoId: string, amostraId: string) {
  return rodar(area, gestaoId, async (a) => {
    await incluir(gestaoId, a, amostraId);
    return { ok: true };
  });
}

// apaga do banco (e de todos os estudos): quem cadastrou ou o administrativo
export async function apagarAmostraAction(area: Area, gestaoId: string, amostraId: string) {
  return rodar(area, gestaoId, async (a) => {
    const r = await prisma.acm_amostras.deleteMany({ where: { id: amostraId, ...(a.admin ? {} : { criado_por: a.parceiroId }) } });
    return r.count ? { ok: true } : { ok: false, erro: "Só quem cadastrou a amostra (ou o administrativo) pode apagar." };
  });
}

// tira do estudo; a amostra continua no banco
export async function tirarAmostraAction(area: Area, gestaoId: string, amostraId: string) {
  return rodar(area, gestaoId, async () => {
    await prisma.estudos_mercado_amostras.deleteMany({ where: { amostra_id: amostraId, estudo: { is: { gestao_id: gestaoId } } } });
    return { ok: true };
  });
}

export async function moverAmostraAction(area: Area, gestaoId: string, amostraId: string, passo: -1 | 1) {
  return rodar(area, gestaoId, async () => {
    const lista = await prisma.estudos_mercado_amostras.findMany({ where: { estudo: { is: { gestao_id: gestaoId } } }, orderBy: { ordem: "asc" }, select: { estudo_id: true, amostra_id: true } });
    const i = lista.findIndex((x) => x.amostra_id === amostraId);
    const j = i + (passo === 1 ? 1 : -1);
    if (i < 0 || j < 0 || j >= lista.length) return { ok: true };
    [lista[i], lista[j]] = [lista[j], lista[i]];
    await prisma.$transaction(lista.map((x, ordem) => prisma.estudos_mercado_amostras.update({ where: { estudo_id_amostra_id: { estudo_id: x.estudo_id, amostra_id: x.amostra_id } }, data: { ordem } })));
    return { ok: true };
  });
}

export async function salvarEstudoAction(area: Area, gestaoId: string, f: FormData) {
  return rodar(area, gestaoId, async (a) => {
    const estudo = await estudoDa(gestaoId, a);
    const pct = (c: string, padrao: number) => {
      const n = Number(String(f.get(c) ?? "").replace("−", "-").replace(",", "."));
      return String(f.get(c) ?? "").trim() && Number.isFinite(n) && n > -100 && n < 300 ? n : padrao;
    };
    const presente = txt(f, "apresentar_parceiro_id");
    await prisma.estudos_mercado.update({
      where: { id: estudo.id },
      data: {
        base: f.get("base") === "total" ? "total" : "construida",
        pct_otimista: pct("pct_otimista", 15),
        pct_mercado: pct("pct_mercado", -15),
        pct_competitivo: pct("pct_competitivo", -30),
        valor_otimista: dec(f, "valor_otimista"),
        valor_mercado: dec(f, "valor_mercado"),
        valor_competitivo: dec(f, "valor_competitivo"),
        mostrar_otimista: f.get("mostrar_otimista") === "1",
        mostrar_mercado: f.get("mostrar_mercado") === "1",
        mostrar_competitivo: f.get("mostrar_competitivo") === "1",
        apresentar_como: f.get("apresentar_como") === "empresa" ? "empresa" : "corretor",
        apresentar_parceiro_id: presente && /^[0-9a-f-]{36}$/i.test(presente) ? presente : null,
        conclusao: txt(f, "conclusao", 4000),
        updated_at: new Date()
      }
    });
    return { ok: true };
  });
}

export async function lerAnuncioAction(area: Area, url: string) {
  await quem(area);
  return lerLink(url.trim());
}

export type DoSistema = { imovelId: string; tipo: string | null; endereco: string; valor: number; valor_tipo: "anunciado" | "vendido"; area_total: number | null; area_construida: number | null; dormitorios: number | null; banheiros: number | null; vagas: number | null; km: number | null };

const km = (a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) => {
  const r = Math.PI / 180;
  const x = (b.longitude - a.longitude) * r * Math.cos(((a.latitude + b.latitude) / 2) * r);
  const y = (b.latitude - a.latitude) * r;
  return Math.hypot(x, y) * 6371;
};

// Amostras já cadastradas (de qualquer estudo) que ainda não estão neste.
export async function buscarBancoAction(area: Area, gestaoId: string, busca: string): Promise<R<{ amostras: AmostraTela[] }>> {
  const a = await quem(area);
  const g = await daEtiqueta(a, gestaoId);
  if (!g) return { ok: false, erro: "Este imóvel não é do seu cadastro." };
  const alvo = await prisma.imoveis.findUnique({ where: { id: g.imovel_id }, select: { latitude: true, longitude: true } });
  const q = busca.trim().slice(0, 80);
  const lista = await prisma.acm_amostras.findMany({
    where: {
      estudos: { none: { estudo: { is: { gestao_id: gestaoId } } } },
      ...(q ? { OR: [{ endereco: { contains: q, mode: "insensitive" } }, { titulo: { contains: q, mode: "insensitive" } }, { tipo_imovel: { contains: q, mode: "insensitive" } }] } : {})
    },
    orderBy: { created_at: "desc" },
    take: 300
  });
  // as mais perto do imóvel avaliado primeiro; sem ponto no mapa ficam no fim, das mais novas para as mais antigas
  const tem = alvo?.latitude != null && alvo.longitude != null;
  const perto = lista
    .map((x) => ({ x, km: tem && x.latitude != null && x.longitude != null ? km(alvo as { latitude: number; longitude: number }, x as { latitude: number; longitude: number }) : null }))
    .sort((p, q) => (p.km ?? 9999) - (q.km ?? 9999))
    .slice(0, 30);
  const fotos = await enderecosDasFotos(perto.map((p) => p.x.foto_caminho));
  return { ok: true, amostras: perto.map((p) => ({ ...amostraParaTela(p.x, fotos, a.parceiroId, a.admin), km: p.km })) };
}

// Há cadastros de administração com o aluguel no campo do valor de venda (até R$ 12 mil); abaixo disto não é venda.
const MENOR_PRECO_DE_VENDA = 20_000;

// Imóveis nossos mais próximos do avaliado. Endereço sem o número (é imóvel de outro cliente). O valor de venda
// fechada só aparece para o administrativo.
export async function buscarDoSistemaAction(area: Area, gestaoId: string): Promise<R<{ itens: DoSistema[] }>> {
  const a = area === "admin" ? { parceiroId: (await requireAdminSession()).parceiroId, admin: true } : await quem(area);
  const g = await daEtiqueta(a, gestaoId);
  if (!g) return { ok: false, erro: "Este imóvel não é do seu cadastro." };
  const alvo = await prisma.imoveis.findUnique({ where: { id: g.imovel_id }, select: { latitude: true, longitude: true, bairro: true, cidade_id: true } });
  const campos = { id: true, tipo_imovel: true, endereco: true, rua: true, n_predial: true, bairro: true, latitude: true, longitude: true, area_total: true, area_construida: true, dormitorios: true, banheiros: true, vagas: true, cidades: { select: { nome: true } } } as const;

  const [anunciados, vendas] = await Promise.all([
    prisma.imoveis.findMany({ where: { excluido: false, id: { not: g.imovel_id }, valor_venda: { gte: MENOR_PRECO_DE_VENDA } }, select: { ...campos, valor_venda: true } }),
    a.admin
      ? prisma.transacoes.findMany({ where: { excluido: false, tipo: "Compra e Venda", status: "Transação Finalizada", valor_transacao: { gt: 0 }, imovel_id: { not: g.imovel_id } }, select: { valor_transacao: true, imoveis: { select: campos } } })
      : Promise.resolve([])
  ]);

  const tem = alvo?.latitude != null && alvo.longitude != null;
  const montar = (im: (typeof anunciados)[number] | NonNullable<(typeof vendas)[number]["imoveis"]>, valor: number, valor_tipo: "anunciado" | "vendido"): DoSistema | null => {
    const { rua, bairro } = ruaEBairro(im);
    const endereco = [rua, bairro, im.cidades?.nome].filter(Boolean).join(" - ");
    if (!endereco) return null;
    const distancia = tem && im.latitude != null && im.longitude != null ? km(alvo as { latitude: number; longitude: number }, im as { latitude: number; longitude: number }) : null;
    const perto = distancia !== null ? distancia <= 5 : !!alvo?.bairro && im.bairro === alvo.bairro;
    if (!perto) return null;
    const num = (v: unknown) => (v == null ? null : Number(v));
    return { imovelId: im.id, tipo: im.tipo_imovel, endereco, valor, valor_tipo, area_total: num(im.area_total), area_construida: num(im.area_construida), dormitorios: im.dormitorios, banheiros: im.banheiros, vagas: im.vagas, km: distancia };
  };

  const itens = [
    ...vendas.map((v) => (v.imoveis ? montar(v.imoveis, Number(v.valor_transacao), "vendido") : null)),
    ...anunciados.map((im) => montar(im, Number(im.valor_venda), "anunciado"))
  ].filter((x): x is DoSistema => !!x);
  return { ok: true, itens: itens.sort((x, y) => (x.km ?? 99) - (y.km ?? 99)).slice(0, 30) };
}
