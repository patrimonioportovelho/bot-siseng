import { prisma } from "@/lib/prisma";
import { enviarEmail, enviarLoteResend } from "@/lib/email";
import { dataBr, horaFinal, urlGoogleAgenda } from "@/lib/agenda/regras";

const limpar = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export type DadosConvite = {
  tipo: string;
  titulo: string;
  descricao: string | null;
  local: string | null;
  data: string;
  hora: string | null;
  duracaoMin: number | null;
  criador: string;
};

export function emailDoConvite(c: DadosConvite, nome: string): { subject: string; html: string } {
  const fim = horaFinal(c.hora, c.duracaoMin);
  const quando = `${dataBr(c.data)}${c.hora ? ` às ${c.hora}${fim ? ` (até ${fim})` : ""}` : ""}`;
  const oQue = c.tipo === "lembrete" ? "um lembrete" : "uma atividade";
  const link = urlGoogleAgenda(c);
  return {
    subject: `SisEng — ${c.titulo} (${quando})`,
    html: `
      <div style="font-family: sans-serif; font-size: 14px; color: #1f2937; max-width: 520px;">
        <p>Olá, ${limpar(nome.split(" ")[0])}!</p>
        <p>${limpar(c.criador)} marcou você em ${oQue}:</p>
        <p style="border-left:3px solid #1d1d6b;padding-left:10px;">
          <strong>${limpar(c.titulo)}</strong><br>${quando}
          ${c.local ? `<br>${limpar(c.local)}` : ""}
          ${c.descricao ? `<br><span style="color:#6b7280;">${limpar(c.descricao)}</span>` : ""}
        </p>
        <p>Quer colocar na sua agenda do Google?</p>
        <p><a href="${limpar(link)}" style="display:inline-block;background:#1d1d6b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;">Adicionar ao Google Agenda</a></p>
        <p style="color:#6b7280;font-size:12px;">Se não quiser, é só ignorar: a atividade continua no calendário do SisEng.</p>
      </div>`
  };
}

export type ResultadoConvite = { enviados: number; semEmail: string[]; falhas: string[] };

// Um e-mail por pessoa (ninguém vê o endereço dos outros).
export async function enviarConvites(atividadeId: string): Promise<ResultadoConvite> {
  const a = await prisma.agenda_atividades.findUnique({ where: { id: atividadeId }, include: { participantes: true } });
  if (!a || a.excluido) return { enviados: 0, semEmail: [], falhas: [] };
  const [pessoas, criador] = await Promise.all([
    prisma.parceiros.findMany({ where: { id: { in: a.participantes.map((p) => p.parceiro_id) } }, select: { nome: true, email: true } }),
    prisma.parceiros.findUnique({ where: { id: a.criado_por }, select: { nome: true } })
  ]);
  const dados: DadosConvite = {
    tipo: a.tipo,
    titulo: a.titulo,
    descricao: a.descricao,
    local: a.local,
    data: a.data.toISOString().slice(0, 10),
    hora: a.hora,
    duracaoMin: a.duracao_min,
    criador: criador?.nome ?? "O administrativo"
  };
  const semEmail = pessoas.filter((p) => !p.email?.trim()).map((p) => p.nome);
  const destinos = pessoas.filter((p) => p.email?.trim());
  const mensagens = destinos.map((p) => ({ to: p.email!.trim(), ...emailDoConvite(dados, p.nome) }));
  const falhas: string[] = [];
  let enviados = 0;
  for (let i = 0; i < mensagens.length; i += 100) {
    const lote = mensagens.slice(i, i + 100);
    const r = await enviarLoteResend(lote, { nomeRemetente: "SisEng", idempotencyKey: `agenda-${a.id}-${i}-${Date.now()}` });
    if (r.ok) {
      r.resultados.forEach((x, j) => (x.ok ? enviados++ : falhas.push(destinos[i + j].nome)));
      continue;
    }
    // sem o envio em lote, manda um a um (tem o Gmail como reserva)
    for (let j = 0; j < lote.length; j++) {
      const um = await enviarEmail(lote[j]);
      if (um.ok) enviados++;
      else falhas.push(destinos[i + j].nome);
    }
  }
  if (enviados > 0) await prisma.agenda_atividades.update({ where: { id: a.id }, data: { email_enviado_em: new Date() } });
  return { enviados, semEmail, falhas };
}
