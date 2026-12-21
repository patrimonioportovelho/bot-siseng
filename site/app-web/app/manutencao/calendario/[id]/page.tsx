import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { AgendaAtividadeAcoes } from "@/components/agenda-atividade-acoes";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/auth";
import { formatDataHora } from "@/lib/format";
import { dataBr, horaFinal, textoDuracao, urlGoogleAgenda } from "@/lib/agenda/regras";

export const dynamic = "force-dynamic";

export default async function AtividadeDaAgendaPage({ params }: { params: Promise<{ id: string }> }) {
  const sessao = await requireAdminSession();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const a = await prisma.agenda_atividades.findUnique({ where: { id }, include: { participantes: true } });
  if (!a || a.excluido) notFound();
  const marcado = a.participantes.some((p) => p.parceiro_id === sessao.parceiroId);
  if (a.publico !== "todos" && a.criado_por !== sessao.parceiroId && !marcado && !sessao.isAdm) notFound();

  const pessoas = await prisma.parceiros.findMany({
    where: { id: { in: [...a.participantes.map((p) => p.parceiro_id), a.criado_por] } },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true }
  });
  const marcados = pessoas.filter((p) => a.participantes.some((x) => x.parceiro_id === p.id));
  const data = a.data.toISOString().slice(0, 10);
  const fim = horaFinal(a.hora, a.duracao_min);
  const google = urlGoogleAgenda({ titulo: a.titulo, data, hora: a.hora, duracaoMin: a.duracao_min, descricao: a.descricao, local: a.local });

  return (
    <div>
      <Topbar />
      <Link href={`/manutencao/calendario?mes=${data.slice(0, 7)}`} className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
        ← Voltar para o calendário
      </Link>
      <div className="bg-white border border-gray-200 rounded-xl p-4 max-w-2xl flex flex-col gap-3">
        <div>
          <div className="text-[11px] font-semibold text-gray-400 uppercase">{a.tipo === "lembrete" ? "Lembrete" : "Atividade"}</div>
          <div className="text-base font-bold text-gray-900">{a.titulo}</div>
          <div className="text-xs text-gray-600 mt-1">
            {dataBr(data)}
            {a.hora ? ` às ${a.hora}${fim ? ` até ${fim} (${textoDuracao(a.duracao_min)})` : ""}` : ""}
            {a.local ? ` · ${a.local}` : ""}
          </div>
          {a.descricao && <p className="text-xs text-gray-700 mt-2 whitespace-pre-line">{a.descricao}</p>}
        </div>
        <div className="text-xs text-gray-600">
          <span className="font-semibold">Participam ({marcados.length}):</span> {marcados.map((p) => (p.id !== a.criado_por && a.participantes.some((x) => x.parceiro_id === p.id && x.visto_em) ? `${p.nome} ✓ ciente` : p.nome)).join(", ")}
        </div>
        <div className="text-[11px] text-gray-400">
          Criado por {pessoas.find((p) => p.id === a.criado_por)?.nome ?? "—"} em {formatDataHora(a.criado_em)}
          {a.email_enviado_em ? ` · e-mail enviado em ${formatDataHora(a.email_enviado_em)}` : ""}
        </div>
        <a href={google} target="_blank" rel="noreferrer" className="text-xs font-semibold text-white bg-primary rounded-lg px-3 py-1.5 self-start">
          Adicionar ao meu Google Agenda
        </a>
        <AgendaAtividadeAcoes id={a.id} podeExcluir={a.criado_por === sessao.parceiroId || sessao.isAdm} temOutros={a.participantes.some((p) => p.parceiro_id !== sessao.parceiroId)} />
      </div>
    </div>
  );
}
