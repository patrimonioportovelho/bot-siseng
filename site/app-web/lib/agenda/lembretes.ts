import { atividadesVisiveis, novidadesDaAgenda } from "@/lib/agenda/servico";
import { hojeInputDate } from "@/lib/format";
import { dataBr } from "@/lib/agenda/regras";
import type { Notificacao } from "@/lib/notificacoes";

// Atividades e lembretes personalizados de hoje e de amanhã, para o sino.
export async function lembretesDaAgenda(parceiroId: string | null, href: (id: string, ymd: string) => string): Promise<Notificacao[]> {
  if (!parceiroId) return [];
  const hoje = new Date(`${hojeInputDate()}T00:00:00.000Z`);
  const limite = new Date(hoje.getTime() + 2 * 86_400_000);
  const itens = await atividadesVisiveis(parceiroId, hoje, limite);
  return itens.map((a) => {
    const ymd = a.data.toISOString().slice(0, 10);
    const ehHoje = a.data.getTime() === hoje.getTime();
    return {
      id: `agenda-${a.id}`,
      titulo: `${a.tipo === "lembrete" ? "Lembrete" : "Atividade"} ${ehHoje ? "hoje" : "amanhã"} — ${a.titulo}`,
      detalhe: [dataBr(ymd), a.hora, a.local].filter(Boolean).join(" · "),
      href: href(a.id, ymd),
      data: a.data,
      urgente: ehHoje,
      apenasData: true
    };
  });
}

// Sino do portal: avisa na hora em que a pessoa é marcada; depois do "Ciente" sobra o lembrete da véspera e do dia.
export async function avisosDaAgendaNoPortal(parceiroId: string, href: (ymd: string) => string): Promise<Notificacao[]> {
  const [novas, lembretes] = await Promise.all([novidadesDaAgenda(parceiroId), lembretesDaAgenda(parceiroId, (_id, ymd) => href(ymd))]);
  const jaAvisadas = new Set(novas.map((a) => `agenda-${a.id}`));
  return [
    ...novas.map((a) => {
      const ymd = a.data.toISOString().slice(0, 10);
      return {
        id: `agenda-nova-${a.id}`,
        titulo: `Você foi marcado — ${a.titulo}`,
        detalhe: [a.tipo === "lembrete" ? "Lembrete" : "Atividade", dataBr(ymd), a.hora, a.local].filter(Boolean).join(" · "),
        href: href(ymd),
        data: a.criado_em,
        urgente: true
      };
    }),
    ...lembretes.filter((l) => !jaAvisadas.has(l.id))
  ];
}
