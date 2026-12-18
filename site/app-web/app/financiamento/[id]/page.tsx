import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { AvaliacaoForm } from "@/components/avaliacao-form";
import { AndamentoForm } from "@/components/andamento-form";
import { LancamentosLista } from "@/components/lancamentos-lista";
import { formatDataCalendario } from "@/lib/format";
import { criarUrlAssinadaImagemConsulta } from "@/lib/supabase-admin";
import { distratosDaAvaliacao } from "@/lib/transacoes/distrato";
import {
  atualizarAvaliacaoAction,
  criarAndamentoAction,
  atualizarAndamentoAction,
  sincronizarLancamentosAction,
  apagarAvaliacaoAction,
  apagarAndamentoAction,
  enviarImagemConsultaCorretorAction
} from "../actions";

export const dynamic = "force-dynamic";

export default async function AvaliacaoDetalhePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string; embed?: string; voltar?: string }>;
}) {
  const { id } = await params;
  const { salvo, embed, voltar } = await searchParams;
  // embed=1: aberta dentro do painel lateral da etiqueta (sem menu nem voltar).
  // voltar=etiqueta: veio da etiqueta (celular) — o "Voltar" retorna a ela.
  const embutido = embed === "1";
  const voltarParaEtiqueta = voltar === "etiqueta";
  const session = await getAdminSession();

  const avaliacao = await prisma.avaliacoes.findUnique({
    where: { id },
    include: {
      clientes: true,
      bancos: true,
      parceiros: true,
      avaliacoes_clientes: {
        orderBy: { ordem: "asc" },
        include: { clientes: { select: { id: true, nome: true, cpf: true, telefone: true, parceiro_id: true } } }
      }
    }
  });

  if (!avaliacao || avaliacao.excluido) notFound();

  // Vendas ligadas a este processo com pedido de distrato aberto ou aceito
  const distratos = await distratosDaAvaliacao(avaliacao.id);

  // URL assinada da imagem da consulta (bucket privado) — recalculada do
  // zero a cada carregamento da tela, mesmo padrão de resolverUrlDocumentoGerado.
  const imagemConsultaUrl = avaliacao.imagem_consulta_caminho
    ? await criarUrlAssinadaImagemConsulta(avaliacao.imagem_consulta_caminho)
    : null;

  const [clientes, bancos, parceiros, avaliadores, imoveis, andamentos, estados, cidades] = await Promise.all([
    prisma.clientes.findMany({
      where: { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, cpf: true, telefone: true, parceiro_id: true }
    }),
    prisma.bancos.findMany({ orderBy: { nome: "asc" } }),
    prisma.parceiros.findMany({ where: { OR: [{ funcao: { not: "Recrutados" } }, { avaliacoes: { some: { id } } }] }, orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
    // Só parceiros com a função "Avaliador Bancário" — é o banco de dados
    // dos avaliadores dos bancos parceiros (pedido do usuário), separado da
    // lista geral de parceiros usada em outros campos desta mesma tela.
    prisma.parceiros.findMany({
      where: { funcao: "Avaliador Bancário", status_funcao: "Ativo" },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, empresa: true }
    }),
    prisma.imoveis.findMany({
      where: { excluido: false },
      orderBy: { created_at: "desc" },
      select: {
        id: true,
        endereco: true,
        inscricao: true,
        imoveis_proprietarios: {
          orderBy: { ordem: "asc" },
          select: { clientes: { select: { id: true, nome: true } } }
        }
      }
    }),
    prisma.andamentos.findMany({
      where: { avaliacao_id: id, excluido: false },
      orderBy: { created_at: "desc" },
      include: { lancamentos_financiamento: { orderBy: { created_at: "asc" } } }
    }),
    // Pro cadastro completo do cliente novo direto aqui (Sexo, Endereço,
    // Nome da mãe/pai) — pedido do usuário, 09/08/2026: "alinhamento do
    // cadastro de cliente em todos os pontos de entrada".
    prisma.estados.findMany({ orderBy: { nome: "asc" } }),
    prisma.cidades.findMany({ orderBy: { nome: "asc" }, select: { id: true, nome: true, estado_id: true } })
  ]);

  // Cliente vendedor e Imóvel andam juntos no Andamento (mesmo padrão do
  // cadastro de Administração) — aqui já resolve os proprietários de cada
  // imóvel pra alimentar a busca em cascata dentro do AndamentoForm.
  const imoveisComProprietarios = imoveis.map((i) => ({
    id: i.id,
    endereco: i.endereco,
    inscricao: i.inscricao,
    proprietarios: i.imoveis_proprietarios.map((v) => v.clientes)
  }));

  return (
    <div>
      {!embutido && <Topbar />}

      {!embutido && (
        <div className="flex items-center justify-between mb-3">
          <Link
            href={voltarParaEtiqueta ? `/financiamento/${id}/etiqueta` : "/financiamento"}
            className="text-xs text-gray-500 hover:text-gray-800"
          >
            {voltarParaEtiqueta ? "← Voltar para a etiqueta" : "← Voltar para Financiamento"}
          </Link>
        </div>
      )}

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Salvo com sucesso.
        </div>
      )}

      {distratos.map((d) => (
        <div key={`${d.transacaoId}-${d.status}-${d.solicitadoEm.toISOString()}`} className="bg-red-50 border border-red-300 text-red-700 text-xs rounded-lg px-3 py-2 mb-4">
          <span className="font-bold uppercase text-[10px] text-white bg-red-600 rounded-full px-2 py-0.5 mr-2">Distrato</span>
          <span className="font-semibold">
            {d.status === "pendente"
              ? `Distrato solicitado na venda ${d.codigo ?? ""} — aguardando decisão do administrativo.`
              : `Distrato aceito na venda ${d.codigo ?? ""} — o negócio foi desfeito; revise este processo.`}
          </span>{" "}
          <Link href={`/transacoes/${d.transacaoId}`} className="underline font-semibold whitespace-nowrap">
            Ver a venda
          </Link>
          <div className="text-gray-700 mt-1 whitespace-pre-wrap">Condições: {d.condicoes}</div>
        </div>
      ))}

      <div className="flex items-center gap-2 mb-1">
        <div className="text-sm font-bold text-gray-800">{avaliacao.clientes?.nome ?? "Cliente sem cadastro"}</div>
        <span className="text-[11px] font-semibold text-primary bg-primary/10 rounded-full px-2 py-0.5">
          Id: {avaliacao.id_legado ?? avaliacao.id}
        </span>
      </div>
      <div className="text-xs text-gray-500 mb-0.5">
        {avaliacao.tipo_avaliacao ?? "Avaliação"} · {avaliacao.status}
        {avaliacao.bancos?.nome && <> · {avaliacao.bancos.nome}</>}
      </div>
      <div className="text-xs text-gray-400 mb-4">
        Avaliada em {formatDataCalendario(avaliacao.data_avaliacao)}
        {avaliacao.parceiros?.nome && <> · Parceiro: {avaliacao.parceiros.nome}</>}
      </div>

      <AvaliacaoForm
        avaliacao={avaliacao}
        clientes={clientes}
        cotitularesIniciais={avaliacao.avaliacoes_clientes.map((v) => v.clientes)}
        bancos={bancos}
        parceiros={parceiros}
        estados={estados}
        cidades={cidades}
        parceiroEmail={avaliacao.parceiros?.email ?? null}
        imagemConsultaUrl={imagemConsultaUrl}
        action={atualizarAvaliacaoAction}
        actionApagar={apagarAvaliacaoAction}
        podeApagar={!!session?.isAdm}
        actionEnviarImagem={enviarImagemConsultaCorretorAction}
      />

      {/* Andamento só faz sentido depois que o crédito foi Aprovado — é
          quando a avaliação vira negócio de verdade. Se já existe algum
          Andamento cadastrado, continua aparecendo pra edição mesmo que o
          status tenha mudado depois (ex.: Concluído, pelo sincronismo
          automático em sincronizarStatusAvaliacao). */}
      {avaliacao.status !== "Aprovado" && andamentos.length === 0 ? (
        <div className="mt-6 bg-gray-50 border border-gray-200 rounded-xl p-4 text-xs text-gray-500">
          Andamento só é iniciado quando a Avaliação estiver com status <strong>Aprovado</strong> — é quando o
          crédito vira negócio de fato e entra o processo do imóvel.
        </div>
      ) : (
        <>
          <div className="mt-6 mb-2">
            <div className="text-sm font-bold text-gray-800">
              Andamento{andamentos.length !== 1 ? "s" : ""}
            </div>
            <p className="text-[11px] text-gray-400 mt-0.5">
              É o processo de fato, depois que a avaliação vira negócio — quando o Andamento chega em
              &quot;Concluído&quot;, esta avaliação acompanha e também fecha como Concluída.
            </p>
          </div>

          {andamentos.length === 0 ? (
            <AndamentoForm
              andamento={null}
              avaliacaoId={avaliacao.id}
              clientes={clientes}
              imoveis={imoveisComProprietarios}
              avaliadores={avaliadores}
              valorAprovadoCliente={avaliacao.valor_aprovado}
              actionCriar={criarAndamentoAction}
              actionAtualizar={atualizarAndamentoAction}
              actionApagar={apagarAndamentoAction}
              podeApagar={!!session?.isAdm}
            />
          ) : (
            <div className="flex flex-col gap-6">
              {andamentos.map((and) => (
                <div key={and.id} className="flex flex-col gap-4">
                  <AndamentoForm
                    andamento={and}
                    avaliacaoId={avaliacao.id}
                    clientes={clientes}
                    imoveis={imoveisComProprietarios}
                    avaliadores={avaliadores}
                    valorAprovadoCliente={avaliacao.valor_aprovado}
                    actionCriar={criarAndamentoAction}
                    actionAtualizar={atualizarAndamentoAction}
                    actionApagar={apagarAndamentoAction}
                    podeApagar={!!session?.isAdm}
                  />
                  <LancamentosLista
                    andamentoId={and.id}
                    lancamentosIniciais={and.lancamentos_financiamento}
                    action={sincronizarLancamentosAction}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
