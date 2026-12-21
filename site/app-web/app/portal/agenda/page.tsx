import Link from "next/link";
import { PortalHeader } from "@/components/portal-header";
import { CORES, PortalAgendaCalendario, type Item } from "@/components/portal-agenda-calendario";
import { PortalAgendaFiltro } from "@/components/portal-agenda-filtro";
import { PortalSolicitarAtividade } from "@/components/portal-solicitar-atividade";
import { atividadesVisiveis, novidadesDaAgenda } from "@/lib/agenda/servico";
import { bloqueiosAtivos } from "@/lib/agenda/bloqueios";
import { bloqueioDoDia, dataBr, descricaoBloqueio, enderecoDoImovel, horaFinal, rotuloTamanho, textoDuracao, urlGoogleAgenda } from "@/lib/agenda/regras";
import { prisma } from "@/lib/prisma";
import { requirePortalSession } from "@/lib/portal-auth";
import { formatDataCalendario, formatDataHora, hojeInputDate, hojePortoVelho } from "@/lib/format";
import { TIPO_ATIVIDADE_LABEL as TIPO_ATIVIDADE_LABEL_MANUTENCAO } from "@/lib/manutencao/opcoes";
import { TIPO_ATIVIDADE_LABEL as TIPO_ATIVIDADE_LABEL_GESTAO } from "@/lib/gestoes/opcoes";
import { TIPO_ATIVIDADE_LABEL as TIPO_ATIVIDADE_LABEL_MARKETING, TIPOS_MATERIAL, labelColuna as labelColunaMarketing } from "@/lib/marketing/opcoes";
import { resumoProducao } from "@/lib/marketing/producao";
import { BotaoSubmit } from "@/components/botao-submit";
import { ocorrenciasNoIntervalo } from "@/lib/eventos/ocorrencias";
import { aniversariantesClientes, coberturaDatasNascimento, tituloAniversario } from "@/lib/aniversarios";
import { podeVerEvento } from "@/lib/eventos/opcoes";
import { criarSolicitacaoAgendaAction, cancelarSolicitacaoAgendaCorretorAction, reagendarSolicitacaoAgendaCorretorAction, cienteNaAgendaAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  pendente: "Aguardando resposta",
  confirmada: "Confirmada",
  recusada: "Recusada",
  cancelada: "Cancelada"
};

const STATUS_COR: Record<string, string> = {
  pendente: "bg-[#A9822E]/10 text-[#A9822E] border-[#A9822E]/30",
  confirmada: "bg-green-50 text-green-700 border-green-200",
  recusada: "bg-red-50 text-red-600 border-red-200",
  cancelada: "bg-red-50 text-red-600 border-red-200"
};

const CANCELADO_POR_LABEL: Record<string, string> = {
  marketing: "Marketing",
  corretor: "Você"
};

const inteiro = (v: string | undefined) => (v && /^\d{1,4}$/.test(v) ? Number(v) : null);

// ?ano=2027&mes=3&dia=12 (mes 0 = ano inteiro, dia 0 = mês inteiro). "?mes=2027-03" (links antigos) continua valendo.
function parsePeriodo(q: { ano?: string; mes?: string; dia?: string }): { ano: number; mes: number; dia: number } {
  const hoje = hojePortoVelho();
  const antigo = q.mes && /^(\d{4})-(\d{2})$/.exec(q.mes);
  const anoLido = antigo ? Number(antigo[1]) : inteiro(q.ano);
  const mesLido = antigo ? Number(antigo[2]) : inteiro(q.mes);
  const ano = anoLido && anoLido >= 2020 && anoLido <= 2100 ? anoLido : hoje.getFullYear();
  const mes = mesLido !== null && mesLido >= 0 && mesLido <= 12 ? mesLido : hoje.getMonth() + 1;
  const diaLido = inteiro(q.dia) ?? 0;
  const dia = mes && diaLido >= 1 && diaLido <= new Date(Date.UTC(ano, mes, 0)).getUTCDate() ? diaLido : 0;
  return { ano, mes, dia };
}

const ymdUtc = (d: Date) => d.toISOString().slice(0, 10);
// coluna @db.Date (meia-noite UTC) -> o mesmo dia no calendário da tela
const diaDoBanco = (d: Date) => new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

// Agenda do corretor — calendário só leitura (editorial do Marketing já
// confirmado + as próprias atividades de Gestões/Manutenções dele) e o
// formulário de "Solicitar atividade", que não agenda nada sozinho: só
// registra o pedido pro setor responder (ver app/marketing/agenda/page.tsx,
// do lado do admin). Pedido do usuário em 09/08/2026.
export default async function PortalAgendaPage({
  searchParams
}: {
  searchParams: Promise<{ ano?: string; mes?: string; dia?: string; erro?: string; ok?: string }>;
}) {
  const session = await requirePortalSession();
  const parametros = await searchParams;
  const { ano, mes, dia } = parsePeriodo(parametros);
  const vista = !mes ? "ano" : dia ? "dia" : "mes";
  const mesIndice = mes ? mes - 1 : 0;

  // período mostrado: [de, ate) em datas puras, como o banco guarda; "inicio" é o primeiro dia para exibir
  const de = new Date(Date.UTC(ano, mesIndice, dia || 1));
  const ate = vista === "ano" ? new Date(Date.UTC(ano + 1, 0, 1)) : vista === "dia" ? new Date(Date.UTC(ano, mesIndice, dia + 1)) : new Date(Date.UTC(ano, mes, 1));
  const inicio = diaDoBanco(de);
  const periodo = { gte: de, lt: ate };

  const [atividadesMarketing, atividadesGestao, atividadesManutencao, solicitacoes, meusImoveis, parceiro, eventos, clientesAniv, cobertura, atividadesClientes] = await Promise.all([
    // Editorial do Marketing — qualquer marketing_atividades já É um
    // compromisso com data real (é uma atividade explicitamente agendada,
    // não um prazo solto). Antes isso excluía coluna "recebido"/"aguardando
    // briefing" achando que essas etapas nunca tinham atividade de verdade
    // — só que confirmarSolicitacaoAgendaAction (pedido do corretor pela
    // Agenda) cria a Ordem direto em "recebido" JÁ com uma atividade de
    // captação agendada, e esse filtro escondia exatamente esse caso
    // (bug relatado pelo usuário em 09/08/2026 — "calendário não atualiza").
    prisma.marketing_atividades.findMany({
      where: {
        data: periodo,
        marketing_ordens: { excluido: false }
      },
      include: { marketing_ordens: { select: { titulo: true } } }
    }),
    prisma.gestao_atividades.findMany({
      where: { data: periodo, gestoes: { excluido: false, parceiro_id: session.parceiroId } },
      include: { gestoes: { select: { imoveis: { select: { endereco: true, id_legado: true } } } } }
    }),
    prisma.manutencao_atividades.findMany({
      where: {
        data: periodo,
        manutencoes: { excluido: false, imoveis: { parceiro_id: session.parceiroId } }
      },
      include: { manutencoes: { select: { titulo: true } } }
    }),
    prisma.solicitacoes_agenda.findMany({
      where: { parceiro_id: session.parceiroId, excluido: false },
      orderBy: { created_at: "desc" },
      take: 20,
      // só o que o corretor pode ver da demanda: etapa, previsão e o link dos materiais
      include: { marketing_ordens: { select: { coluna: true, prazo_entrega: true, link_arquivos: true, producoes: { where: { excluido: false }, orderBy: { created_at: "asc" }, select: { id: true, peca: true, status: true, marcos: true } } } } }
    }),
    // Imóveis já cadastrados em nome do corretor (contrato de gestão ou de
    // administração) — "cadastro inteligente" da OM, 09/08/2026: ele escolhe
    // um em vez de digitar endereço/valor de novo no pedido.
    prisma.imoveis.findMany({
      where: { parceiro_id: session.parceiroId, excluido: false },
      orderBy: { endereco: "asc" },
      select: { id: true, endereco: true, id_legado: true, rua: true, n_predial: true, bairro: true, lojas: { select: { cidade: true } } }
    }),
    prisma.parceiros.findUnique({ where: { id: session.parceiroId }, select: { funcao: true } }),
    // Eventos marcados pra aparecer no portal (portal_corretor) — a
    // visibilidade (quem, pela função, pode ver) é filtrada depois, em JS,
    // porque depende do resultado da consulta do parceiro acima (rodando em
    // paralelo aqui).
    prisma.eventos.findMany({
      where: {
        excluido: false,
        ativo: true,
        portal_corretor: true,
        OR: [
          { recorrencia: "Nenhuma", data_inicio: periodo },
          { recorrencia: { not: "Nenhuma" }, data_inicio: { lt: ate }, recorrencia_ate: { gte: de } }
        ]
      }
    }),
    // Aniversários dos clientes DESTE corretor (só os dele, só leitura).
    vista === "ano" ? Promise.resolve([]) : aniversariantesClientes({ ano, mesIndice, parceiroId: session.parceiroId }),
    coberturaDatasNascimento({ parceiroId: session.parceiroId }),
    // Atividades dos clientes dele (marcadas por ele ou pelo administrativo na etiqueta do cliente).
    prisma.clientes_atividades.findMany({
      where: { data: periodo, OR: [{ responsavel_id: session.parceiroId }, { cliente_id: { in: (await prisma.clientes.findMany({ where: { parceiro_id: session.parceiroId }, select: { id: true } })).map((c) => c.id) } }] },
      orderBy: { data: "asc" },
      take: 1000
    })
  ]);
  const nomesClientesAtividades = new Map(
    (await prisma.clientes.findMany({ where: { id: { in: [...new Set(atividadesClientes.map((a) => a.cliente_id))] } }, select: { id: true, nome: true } })).map((c) => [c.id, c.nome])
  );

  const [personalizadas, bloqueios, novidades] = await Promise.all([atividadesVisiveis(session.parceiroId, de, ate), bloqueiosAtivos(), novidadesDaAgenda(session.parceiroId)]);
  const quemMarcou = new Map(
    (await prisma.parceiros.findMany({ where: { id: { in: [...new Set(novidades.map((a) => a.criado_por))] } }, select: { id: true, nome: true } })).map((p) => [p.id, p.nome.split(" ")[0]])
  );
  const diasDoPeriodo: string[] = [];
  for (let t = de.getTime(); t < ate.getTime(); t += 86_400_000) diasDoPeriodo.push(ymdUtc(new Date(t)));

  const eventosVisiveis = eventos.filter((ev) => podeVerEvento(ev.visibilidade, parceiro?.funcao ?? null));
  const itensEventos = eventosVisiveis.flatMap((ev) =>
    ocorrenciasNoIntervalo(ev.data_inicio, ev.recorrencia, ev.recorrencia_ate, de, ate).map((data) => ({
      id: `evt-${ev.id}-${data.getTime()}`,
      tipoLabel: ev.tipo ?? "Evento",
      titulo: ev.nome,
      data: diaDoBanco(data),
      contexto: ev.local ?? "Evento",
      cor: "amarelo" as const
    }))
  );

  const itensAniversarios = clientesAniv.filter((a) => !dia || a.dia === dia).map((a) => ({
    id: `aniv-${a.id}`,
    tipoLabel: "Aniversário de cliente",
    titulo: tituloAniversario(a, ano),
    data: new Date(ano, mesIndice, a.dia),
    contexto: "Seu cliente",
    cor: "rosa" as const
  }));

  const itensBloqueados = diasDoPeriodo.flatMap((d) => {
    const b = bloqueioDoDia(d, bloqueios);
    return b ? [{ id: `bloq-${d}`, tipoLabel: "Marketing não atende", titulo: `🔒 ${b.motivo}`, data: diaDoBanco(new Date(`${d}T00:00:00Z`)), contexto: descricaoBloqueio(b), cor: "cinza" as const }] : [];
  });
  const itensPersonalizados = personalizadas.map((a) => {
    const final = horaFinal(a.hora, a.duracao_min);
    return {
      id: `agd-${a.id}`,
      tipoLabel: a.tipo === "lembrete" ? "Lembrete" : "Atividade",
      titulo: a.titulo,
      data: diaDoBanco(a.data),
      hora: final ? `${a.hora}–${final}` : a.hora,
      contexto: [a.local, a.descricao].filter(Boolean).join(" · ") || "Escritório",
      cor: "azul" as const,
      google: urlGoogleAgenda({ titulo: a.titulo, data: ymdUtc(a.data), hora: a.hora, duracaoMin: a.duracao_min, descricao: a.descricao, local: a.local })
    };
  });

  const itens: (Item & { google?: string })[] = [
    ...itensBloqueados,
    ...itensPersonalizados,
    ...itensEventos,
    ...itensAniversarios,
    ...atividadesClientes.map((a) => ({
      id: `cli-${a.id}`,
      tipoLabel: `Cliente · ${a.tipo}${a.feito ? " ✓" : ""}`,
      titulo: a.titulo,
      data: diaDoBanco(a.data),
      hora: a.hora,
      contexto: nomesClientesAtividades.get(a.cliente_id) ?? "Cliente",
      cor: "laranja" as const
    })),
    ...atividadesMarketing.map((a) => ({
      id: `mkt-${a.id}`,
      tipoLabel: TIPO_ATIVIDADE_LABEL_MARKETING[a.tipo] ?? a.tipo,
      titulo: a.titulo,
      data: diaDoBanco(a.data),
      hora: horaFinal(a.hora, a.duracao_min) ? `${a.hora}–${horaFinal(a.hora, a.duracao_min)}` : a.hora,
      contexto: a.marketing_ordens.titulo,
      cor: "roxo" as const,
      cancelado: a.cancelado,
      canceladoMotivo: a.cancelado_motivo
    })),
    ...atividadesGestao.map((a) => ({
      id: `gst-${a.id}`,
      tipoLabel: TIPO_ATIVIDADE_LABEL_GESTAO[a.tipo] ?? a.tipo,
      titulo: a.titulo,
      data: diaDoBanco(a.data),
      contexto: a.gestoes.imoveis.endereco ?? a.gestoes.imoveis.id_legado ?? "Gestão",
      cor: "azul" as const
    })),
    ...atividadesManutencao.map((a) => ({
      id: `man-${a.id}`,
      tipoLabel: TIPO_ATIVIDADE_LABEL_MANUTENCAO[a.tipo] ?? a.tipo,
      titulo: a.titulo,
      data: diaDoBanco(a.data),
      contexto: a.manutencoes.titulo,
      cor: "verde" as const
    }))
  ];

  // Abrir a Agenda já marca como vista qualquer resposta que ainda não
  // tinha sido aberta — some o destaque/notificação (ver banner em
  // app/portal/page.tsx).
  await prisma.solicitacoes_agenda.updateMany({
    where: { parceiro_id: session.parceiroId, status: { not: "pendente" }, visto_pelo_corretor: false },
    data: { visto_pelo_corretor: true }
  });

  const hoje = hojePortoVelho();
  const endereco = (a: number, m: number, d: number) => `/portal/agenda?ano=${a}&mes=${m}&dia=${d}`;
  const vizinho = (passo: number) => {
    if (vista === "ano") return endereco(ano + passo, 0, 0);
    const d = vista === "dia" ? new Date(Date.UTC(ano, mesIndice, dia + passo)) : new Date(Date.UTC(ano, mesIndice + passo, 1));
    return endereco(d.getUTCFullYear(), d.getUTCMonth() + 1, vista === "dia" ? d.getUTCDate() : 0);
  };
  const hojeHref = vista === "ano" ? endereco(hoje.getFullYear(), 0, 0) : endereco(hoje.getFullYear(), hoje.getMonth() + 1, vista === "dia" ? hoje.getDate() : 0);
  const anos = [...new Set([2025, 2026, hoje.getFullYear() - 1, hoje.getFullYear(), hoje.getFullYear() + 1, hoje.getFullYear() + 2, ano])].sort((a, b) => a - b);
  const titulo =
    vista === "ano"
      ? String(ano)
      : inicio.toLocaleDateString("pt-BR", vista === "dia" ? { weekday: "long", day: "2-digit", month: "long", year: "numeric" } : { month: "long", year: "numeric" });
  const ordenados = [...itens].sort((a, b) => a.data.getTime() - b.data.getTime() || (a.hora ?? "").localeCompare(b.hora ?? ""));
  const hojeYmd = hojeInputDate();

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6">
        <div className="text-lg font-bold text-gray-900 mb-1">Agenda</div>
        <p className="text-xs text-gray-500 mb-6">
          Acompanhe as atividades do escritório (Marketing, suas Gestões, Manutenções dos seus imóveis, Eventos e o que o administrativo marcar para
          você) e os aniversários dos seus clientes. Busque por dia, mês ou ano. Pra marcar algo novo, use "Solicitar atividade" abaixo — o setor
          responde e confirma o horário.
        </p>

        {novidades.length > 0 && (
          <div className="border border-primary/40 bg-primary/5 rounded-xl p-3 mb-4">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <div className="text-sm font-bold text-gray-900">
                🔔 Você foi marcado em {novidades.length === 1 ? "uma atividade" : `${novidades.length} atividades`}
              </div>
              {novidades.length > 1 && (
                <form action={cienteNaAgendaAction}>
                  <BotaoSubmit className="text-[11px] underline text-gray-500" carregandoTexto="Salvando...">
                    Ciente de todas
                  </BotaoSubmit>
                </form>
              )}
            </div>
            <div className="flex flex-col gap-2">
              {novidades.map((a) => {
                const ymd = ymdUtc(a.data);
                const final = horaFinal(a.hora, a.duracao_min);
                return (
                  <div key={a.id} className="bg-white border border-gray-200 rounded-lg px-3 py-2 flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-gray-800">{a.titulo}</div>
                      <div className="text-[11px] text-gray-600">
                        {a.tipo === "lembrete" ? "Lembrete" : "Atividade"} · {dataBr(ymd)}
                        {a.hora ? ` às ${a.hora}${final ? ` (até ${final})` : ""}` : ""}
                        {a.local ? ` · ${a.local}` : ""} · marcado por {quemMarcou.get(a.criado_por) ?? "o administrativo"}
                      </div>
                      {a.descricao && <div className="text-[11px] text-gray-500 whitespace-pre-line">{a.descricao}</div>}
                      <div className="flex gap-3 mt-1">
                        <Link href={`/portal/agenda?ano=${ymd.slice(0, 4)}&mes=${Number(ymd.slice(5, 7))}&dia=${Number(ymd.slice(8, 10))}`} className="text-[11px] text-primary underline">
                          Ver no dia
                        </Link>
                        <a
                          href={urlGoogleAgenda({ titulo: a.titulo, data: ymd, hora: a.hora, duracaoMin: a.duracao_min, descricao: a.descricao, local: a.local })}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-primary underline"
                        >
                          Adicionar ao Google Agenda
                        </a>
                      </div>
                    </div>
                    <form action={cienteNaAgendaAction}>
                      <input type="hidden" name="atividadeId" value={a.id} />
                      <BotaoSubmit className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold" carregandoTexto="Salvando...">
                        Ciente
                      </BotaoSubmit>
                    </form>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {parametros.erro && <div className="text-xs rounded-lg px-3 py-2 border bg-red-50 border-red-200 text-red-700 mb-3">{parametros.erro}</div>}
        {parametros.ok && <div className="text-xs rounded-lg px-3 py-2 border bg-green-50 border-green-200 text-green-700 mb-3">Pedido enviado. O marketing vai responder e confirmar o horário.</div>}

        <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
          <div className="flex gap-2">
            <Link href={vizinho(-1)} className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5">
              ← Anterior
            </Link>
            <Link href={hojeHref} className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5">
              Hoje
            </Link>
            <Link href={vizinho(1)} className="text-xs border border-gray-300 bg-white rounded-lg px-3 py-1.5">
              Próximo →
            </Link>
          </div>
          <PortalAgendaFiltro ano={ano} mes={mes} dia={dia} anos={anos} />
          <div className="text-sm font-bold text-gray-800 capitalize">{titulo}</div>
        </div>

        {vista === "mes" && <PortalAgendaCalendario ano={ano} mesIndice={mesIndice} itens={itens} />}

        {vista === "dia" && (
          <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col gap-2">
            {ordenados.length === 0 && <p className="text-xs text-gray-400">Nada marcado neste dia.</p>}
            {ordenados.map((it) => (
              <div key={it.id} className={`border rounded-lg px-3 py-2 ${it.cancelado ? "bg-red-50 text-red-500 border-red-200 line-through" : CORES[it.cor]}`}>
                <div className="text-xs font-semibold">
                  {it.hora ? `${it.hora} · ` : ""}
                  {it.titulo}
                </div>
                <div className="text-[11px] opacity-80">
                  {it.tipoLabel} — {it.contexto}
                  {it.cancelado && it.canceladoMotivo ? `: "${it.canceladoMotivo}"` : ""}
                </div>
                {it.google && (
                  <a href={it.google} target="_blank" rel="noreferrer" className="text-[11px] underline">
                    Adicionar ao Google Agenda
                  </a>
                )}
              </div>
            ))}
            <Link href={endereco(ano, mes, 0)} className="text-xs text-primary underline self-start">
              Ver o mês inteiro
            </Link>
          </div>
        )}

        {vista === "ano" && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Array.from({ length: 12 }, (_, m) => {
              const doMes = ordenados.filter((it) => it.data.getMonth() === m);
              return (
                <div key={m} className="bg-white border border-gray-200 rounded-xl p-3">
                  <Link href={endereco(ano, m + 1, 0)} className="text-xs font-bold text-gray-800 capitalize flex justify-between hover:text-primary">
                    <span>{new Date(ano, m, 1).toLocaleDateString("pt-BR", { month: "long" })}</span>
                    <span className="text-gray-400 font-normal">{doMes.length} item(ns)</span>
                  </Link>
                  <div className="mt-2 flex flex-col gap-1 max-h-44 overflow-y-auto">
                    {doMes.length === 0 && <span className="text-[11px] text-gray-300">—</span>}
                    {doMes.map((it) => (
                      <Link
                        key={it.id}
                        href={endereco(ano, m + 1, it.data.getDate())}
                        title={`${it.tipoLabel} — ${it.contexto}`}
                        className={`text-[10px] rounded px-1.5 py-0.5 truncate border ${it.cancelado ? "bg-red-50 text-red-500 border-red-200 line-through" : CORES[it.cor]}`}
                      >
                        {String(it.data.getDate()).padStart(2, "0")} · {it.titulo}
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] text-gray-400 mt-2">
          {vista === "ano" ? (
            "🎂 Os aniversários dos clientes aparecem na busca por mês ou por dia."
          ) : (
            <>
              🎂 Aniversários dos seus clientes ({clientesAniv.length} neste mês). Aparecem os clientes que têm data de nascimento no cadastro: {cobertura.clientes.com} de{" "}
              {cobertura.clientes.total} dos seus.
            </>
          )}
        </p>

        <div className="grid md:grid-cols-2 gap-4 mt-5">
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-sm font-bold text-gray-800 mb-3">Solicitar atividade</div>
            <PortalSolicitarAtividade
              acao={criarSolicitacaoAgendaAction}
              tipos={TIPOS_MATERIAL}
              bloqueios={bloqueios}
              hoje={hojeYmd}
              dataInicial={dia && ymdUtc(de) >= hojeYmd ? ymdUtc(de) : hojeYmd}
              imoveis={meusImoveis.map((im) => ({ id: im.id, rotulo: im.endereco ?? enderecoDoImovel(im) ?? im.id_legado ?? "Imóvel", temEndereco: !!enderecoDoImovel(im) }))}
            />
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-sm font-bold text-gray-800 mb-3">Meus pedidos</div>
            <div className="flex flex-col gap-2">
              {solicitacoes.map((s) => (
                <div key={s.id} className="border border-gray-100 rounded-lg px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-gray-800 truncate">{s.titulo}</span>
                    <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border shrink-0 ${STATUS_COR[s.status] ?? STATUS_COR.pendente}`}>
                      {STATUS_LABEL[s.status] ?? s.status}
                    </span>
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5">
                    Sugerido: {formatDataHora(s.data_hora_sugerida)}
                    {s.duracao_min ? ` · cerca de ${textoDuracao(s.duracao_min)}` : ""}
                    {rotuloTamanho(s.tamanho_imovel) ? ` · ${rotuloTamanho(s.tamanho_imovel)}` : ""}
                  </div>
                  {s.marketing_ordens && s.status !== "recusada" && (
                    <div className="flex items-center justify-between gap-2 mt-0.5 flex-wrap">
                      <span className="text-[11px] text-gray-600">
                        Etapa: <span className="font-semibold">{labelColunaMarketing(s.marketing_ordens.coluna)}</span>
                        {s.marketing_ordens.prazo_entrega && <> · entrega prevista {formatDataCalendario(s.marketing_ordens.prazo_entrega)}</>}
                      </span>
                      {s.marketing_ordens.link_arquivos && /^https?:\/\//i.test(s.marketing_ordens.link_arquivos) && (
                        <a href={s.marketing_ordens.link_arquivos} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-primary border border-primary/30 rounded-lg px-2 py-0.5">
                          Acessar materiais
                        </a>
                      )}
                    </div>
                  )}
                  {s.data_hora_confirmada && (
                    <div className="text-[11px] text-green-700 mt-0.5">Confirmado: {formatDataHora(s.data_hora_confirmada)}</div>
                  )}
                  {s.marketing_ordens?.producoes.map((p) => (
                    <div key={p.id} className="text-[11px] text-gray-500 pl-3">
                      {p.peca}: {resumoProducao(p.status, p.marcos)}
                    </div>
                  ))}
                  {s.resposta_texto && <div className="text-[11px] text-gray-500 mt-0.5">"{s.resposta_texto}"</div>}

                  {s.status === "cancelada" && s.cancelado_motivo && (
                    <div className="text-[11px] text-red-600 mt-1 bg-red-50 border border-red-100 rounded-lg px-2 py-1">
                      Cancelado por {CANCELADO_POR_LABEL[s.cancelado_por_tipo ?? ""] ?? s.cancelado_por_tipo}: "{s.cancelado_motivo}"
                    </div>
                  )}

                  {s.status === "confirmada" && (
                    <details className="mt-1.5">
                      <summary className="text-[11px] text-red-500 cursor-pointer select-none">Cancelar agendamento</summary>
                      <form action={cancelarSolicitacaoAgendaCorretorAction} className="flex flex-col gap-1.5 mt-1.5">
                        <input type="hidden" name="solicitacaoId" value={s.id} />
                        <textarea
                          name="motivo"
                          required
                          rows={2}
                          placeholder="Por que precisa cancelar?"
                          className="text-[11px] border border-gray-300 rounded-lg px-2 py-1 w-full outline-none focus:border-primary"
                        />
                        <BotaoSubmit className="text-[11px] bg-red-600 text-white rounded-lg px-2 py-1 font-semibold self-start" carregandoTexto="Cancelando...">
                          Confirmar cancelamento
                        </BotaoSubmit>
                      </form>
                    </details>
                  )}

                  {s.status === "cancelada" && (
                    <details className="mt-1.5">
                      <summary className="text-[11px] text-primary cursor-pointer select-none">Propor novo horário</summary>
                      <form action={reagendarSolicitacaoAgendaCorretorAction} className="flex flex-col gap-1.5 mt-1.5">
                        <input type="hidden" name="solicitacaoId" value={s.id} />
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="date"
                            name="nova_data"
                            defaultValue={hojeInputDate()}
                            required
                            className="text-[11px] border border-gray-300 rounded-lg px-2 py-1 w-full outline-none focus:border-primary"
                          />
                          <input
                            type="time"
                            name="novo_horario"
                            defaultValue="09:00"
                            className="text-[11px] border border-gray-300 rounded-lg px-2 py-1 w-full outline-none focus:border-primary"
                          />
                        </div>
                        <BotaoSubmit className="text-[11px] bg-primary text-white rounded-lg px-2 py-1 font-semibold self-start" carregandoTexto="Enviando...">
                          Enviar novo horário
                        </BotaoSubmit>
                      </form>
                    </details>
                  )}
                </div>
              ))}
              {solicitacoes.length === 0 && <p className="text-xs text-gray-400">Nenhum pedido feito ainda.</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
