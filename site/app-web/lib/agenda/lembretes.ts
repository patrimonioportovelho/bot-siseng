import { atividadesVisiveis } from "@/lib/agenda/servico";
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
