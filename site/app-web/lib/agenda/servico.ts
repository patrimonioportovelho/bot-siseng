import { prisma } from "@/lib/prisma";
import { FUNCOES_EQUIPE } from "@/lib/parceiros/opcoes";
import { bloqueioDoDia, dataBr, type Bloqueio } from "@/lib/agenda/regras";
import { hojeInputDate } from "@/lib/format";

// quem pode ser marcado numa atividade: a equipe ativa
export function equipeDaAgenda() {
  return prisma.parceiros.findMany({
    where: { status_funcao: "Ativo", funcao: { in: FUNCOES_EQUIPE } },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, funcao: true, email: true }
  });
}

export type EntradaBloqueio = { modo: "dia" | "periodo" | "semanal"; inicio: string; fim: string; diaSemana: number; motivo: string };

const ehData = (t: string) => /^\d{4}-\d{2}-\d{2}$/.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) && new Date(`${t}T00:00:00Z`).toISOString().startsWith(t);
const comoData = (t: string) => new Date(`${t}T00:00:00.000Z`);

export function validarBloqueio(e: EntradaBloqueio, hoje: string): { ok: true; dados: { tipo: string; data_inicio: Date; data_fim: Date | null; dia_semana: number | null; motivo: string } } | { ok: false; erro: string } {
  const motivo = e.motivo.trim();
  if (!motivo) return { ok: false, erro: "Informe o motivo do bloqueio." };
  if (motivo.length > 200) return { ok: false, erro: "O motivo pode ter até 200 caracteres." };
  if (e.modo === "semanal") {
    if (!(e.diaSemana >= 0 && e.diaSemana <= 6)) return { ok: false, erro: "Escolha o dia da semana." };
    const inicio = e.inicio || hoje;
    if (!ehData(inicio)) return { ok: false, erro: "Data inicial inválida." };
    if (e.fim && (!ehData(e.fim) || e.fim < inicio)) return { ok: false, erro: "A data final não pode ser antes da inicial." };
    return { ok: true, dados: { tipo: "semanal", data_inicio: comoData(inicio), data_fim: e.fim ? comoData(e.fim) : null, dia_semana: e.diaSemana, motivo } };
  }
  if (!ehData(e.inicio)) return { ok: false, erro: "Informe a data do bloqueio." };
  const fim = e.modo === "periodo" ? e.fim : e.inicio;
  if (!ehData(fim) || fim < e.inicio) return { ok: false, erro: "A data final não pode ser antes da inicial." };
  if (fim < hoje) return { ok: false, erro: `Essa data já passou (${dataBr(fim)}).` };
  return { ok: true, dados: { tipo: "data", data_inicio: comoData(e.inicio), data_fim: comoData(fim), dia_semana: null, motivo } };
}

// quantos compromissos do marketing já estavam marcados em dias que agora ficam bloqueados (eles continuam valendo)
export async function compromissosNoBloqueio(b: Bloqueio, hoje: string): Promise<number> {
  const atividades = await prisma.marketing_atividades.findMany({
    where: { data: { gte: comoData(b.inicio > hoje ? b.inicio : hoje) }, cancelado: false, feito: false, marketing_ordens: { excluido: false } },
    select: { data: true }
  });
  return atividades.filter((a) => bloqueioDoDia(a.data.toISOString().slice(0, 10), [b])).length;
}

export type EntradaAtividade = {
  tipo: "atividade" | "lembrete";
  titulo: string;
  descricao: string;
  local: string;
  data: string;
  hora: string;
  duracaoMin: number;
  publico: "todos" | "alguns" | "so_eu";
  pessoas: string[];
};

export async function criarAtividadeDaAgenda(criadorId: string, e: EntradaAtividade): Promise<{ ok: true; id: string; participantes: number } | { ok: false; erro: string }> {
  const titulo = e.titulo.trim();
  if (!titulo) return { ok: false, erro: "Dê um título." };
  if (titulo.length > 150) return { ok: false, erro: "O título pode ter até 150 caracteres." };
  if (!ehData(e.data)) return { ok: false, erro: "Informe a data." };
  if (e.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(e.hora)) return { ok: false, erro: "Horário inválido." };
  if (!["atividade", "lembrete"].includes(e.tipo) || !["todos", "alguns", "so_eu"].includes(e.publico)) return { ok: false, erro: "Dados inválidos." };

  let ids = [criadorId];
  if (e.publico !== "so_eu") {
    const equipe = new Set((await equipeDaAgenda()).map((p) => p.id));
    ids = e.publico === "todos" ? [...equipe] : [...new Set(e.pessoas)].filter((id) => equipe.has(id));
    if (ids.length === 0) return { ok: false, erro: "Marque pelo menos uma pessoa." };
  }

  const criada = await prisma.agenda_atividades.create({
    data: {
      tipo: e.tipo,
      titulo,
      descricao: e.descricao.trim() || null,
      local: e.local.trim() || null,
      data: comoData(e.data),
      hora: e.hora || null,
      duracao_min: e.hora && e.duracaoMin > 0 ? Math.min(Math.round(e.duracaoMin), 24 * 60) : null,
      publico: e.publico,
      criado_por: criadorId,
      // quem criou já sabe: não recebe aviso de "você foi marcado"
      participantes: { createMany: { data: ids.map((parceiro_id) => ({ parceiro_id, visto_em: parceiro_id === criadorId ? new Date() : null })) } }
    }
  });
  return { ok: true, id: criada.id, participantes: ids.length };
}

// atividades que a pessoa enxerga: as de todo mundo, as em que foi marcada e as que ela criou
export function atividadesVisiveis(parceiroId: string | null, de: Date, ate: Date) {
  return prisma.agenda_atividades.findMany({
    where: {
      excluido: false,
      data: { gte: de, lt: ate },
      OR: [{ publico: "todos" }, ...(parceiroId ? [{ criado_por: parceiroId }, { participantes: { some: { parceiro_id: parceiroId } } }] : [])]
    },
    orderBy: [{ data: "asc" }, { hora: "asc" }]
  });
}

// atividades em que a pessoa foi marcada, de hoje em diante, e que ela ainda não deu "Ciente"
export function novidadesDaAgenda(parceiroId: string) {
  return prisma.agenda_atividades.findMany({
    where: {
      excluido: false,
      data: { gte: comoData(hojeInputDate()) },
      criado_por: { not: parceiroId },
      participantes: { some: { parceiro_id: parceiroId, visto_em: null } }
    },
    orderBy: [{ data: "asc" }, { hora: "asc" }]
  });
}

export async function darCienciaNaAgenda(parceiroId: string, atividadeId?: string): Promise<void> {
  await prisma.agenda_participantes.updateMany({ where: { parceiro_id: parceiroId, visto_em: null, ...(atividadeId ? { atividade_id: atividadeId } : {}) }, data: { visto_em: new Date() } });
}
