import { prisma } from "@/lib/prisma";
import { bloqueioDoDia, type Bloqueio } from "@/lib/agenda/regras";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

export async function bloqueiosAtivos(): Promise<Bloqueio[]> {
  const linhas = await prisma.agenda_bloqueios.findMany({ where: { removido_em: null }, orderBy: [{ tipo: "asc" }, { data_inicio: "asc" }] });
  return linhas.map((b) => ({
    id: b.id,
    tipo: b.tipo === "semanal" ? "semanal" : "data",
    inicio: ymd(b.data_inicio),
    fim: b.data_fim ? ymd(b.data_fim) : null,
    diaSemana: b.dia_semana,
    motivo: b.motivo
  }));
}

// o bloqueio que impede agendar nesse dia, se houver
export async function bloqueioNaData(data: string): Promise<Bloqueio | null> {
  return bloqueioDoDia(data, await bloqueiosAtivos());
}
