// Envios para assinatura que estão parados. A Clicksign não conta ao sistema quando um e-mail volta (o aviso vai só para
// a caixa de quem opera a conta), então o que dá para acompanhar é quem continua sem assinar e para onde foi o pedido.
import { prisma } from "@/lib/prisma";
import type { SignatarioGestao } from "@/lib/gestoes/assinatura-tipos";

export const HORAS_ALERTA_ASSINATURA = 4;
export const HORAS_URGENTE_ASSINATURA = 24;

export type AssinaturaParada = {
  id: string;
  codigo: string;
  href: string;
  enviadoEm: Date;
  esperaMs: number;
  urgente: boolean;
  recusa: boolean;
  total: number;
  faltam: { nome: string; papel: string; destino: string; recusou: string | null }[];
};

type Envio = { id: string; codigo: string; href: string; enviadoEm: Date; signatarios: SignatarioGestao[] };

// Só a conta (sem banco): quais envios merecem aviso e quem falta em cada um.
export function paradas(envios: Envio[], agora = new Date()): AssinaturaParada[] {
  const lista: AssinaturaParada[] = [];
  for (const e of envios) {
    const faltam = e.signatarios
      .filter((s) => !s.fora && !s.assinado_em)
      .map((s) => ({ nome: s.nome, papel: s.papel, destino: s.canal === "whatsapp" ? "WhatsApp" : s.email, recusou: s.recusou ?? null }));
    if (!faltam.length) continue;
    const esperaMs = Math.max(0, agora.getTime() - e.enviadoEm.getTime());
    const horas = esperaMs / 3600000;
    const recusa = faltam.some((f) => f.recusou);
    if (horas < HORAS_ALERTA_ASSINATURA && !recusa) continue;
    lista.push({ id: e.id, codigo: e.codigo, href: e.href, enviadoEm: e.enviadoEm, esperaMs, urgente: recusa || horas >= HORAS_URGENTE_ASSINATURA, recusa, total: e.signatarios.length, faltam });
  }
  return lista.sort((a, b) => Number(b.urgente) - Number(a.urgente) || a.enviadoEm.getTime() - b.enviadoEm.getTime());
}

export async function assinaturasParadas(): Promise<AssinaturaParada[]> {
  const envios = await prisma.contratos_cv_assinaturas.findMany({ where: { status: "enviado" }, select: { id: true, contrato_id: true, criado_em: true, signatarios: true }, take: 100 });
  if (!envios.length) return [];
  const contratos = await prisma.contratos_cv.findMany({ where: { id: { in: envios.map((e) => e.contrato_id) } }, select: { id: true, transacao_id: true, gestao_id: true, parceiro_id: true, adm_imovel_id: true } });
  const de = <K extends "transacao_id" | "gestao_id" | "parceiro_id" | "adm_imovel_id">(campo: K) => contratos.map((c) => c[campo]).filter((x): x is string => !!x);
  const [transacoes, gestoes, parceiros, administracoes] = await Promise.all([
    prisma.transacoes.findMany({ where: { id: { in: de("transacao_id") }, excluido: false }, select: { id: true, id_legado: true } }),
    prisma.gestoes.findMany({ where: { id: { in: de("gestao_id") }, excluido: false }, select: { id: true, id_legado: true, clientes: { select: { nome: true } } } }),
    prisma.parceiros.findMany({ where: { id: { in: de("parceiro_id") } }, select: { id: true, nome: true } }),
    prisma.adm_imoveis.findMany({ where: { id: { in: de("adm_imovel_id") }, excluido: false }, select: { id: true, id_legado: true, clientes: { select: { nome: true } } } })
  ]);

  // documento de cadastro excluído não vira aviso
  const donoDe = (contratoId: string): { codigo: string; href: string } | null => {
    const c = contratos.find((x) => x.id === contratoId);
    const t = transacoes.find((x) => x.id === c?.transacao_id);
    if (t) return { codigo: t.id_legado ?? "Transação", href: `/transacoes/${t.id}` };
    const g = gestoes.find((x) => x.id === c?.gestao_id);
    if (g) return { codigo: g.id_legado ?? `Gestão de ${g.clientes?.nome ?? "cliente"}`, href: `/gestoes/${g.id}` };
    const a = administracoes.find((x) => x.id === c?.adm_imovel_id);
    if (a) return { codigo: a.id_legado ?? `Administração de ${a.clientes?.nome ?? "cliente"}`, href: `/administracoes/${a.id}?aba=contrato` };
    const p = parceiros.find((x) => x.id === c?.parceiro_id);
    if (p) return { codigo: p.nome, href: `/parceiros/${p.id}?aba=contrato` };
    return null;
  };

  return paradas(
    envios.flatMap((e) => {
      const dono = donoDe(e.contrato_id);
      return dono ? [{ id: e.id, ...dono, enviadoEm: e.criado_em, signatarios: (e.signatarios ?? []) as unknown as SignatarioGestao[] }] : [];
    })
  );
}
