import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { BotaoSubmit } from "@/components/botao-submit";
import { prisma } from "@/lib/prisma";
import { resolverUrlDocumentoGerado } from "@/lib/supabase-admin";
import { GestaoEditarForm } from "@/components/gestao-editar-form";
import { GestaoChecklist } from "@/components/gestao-checklist";
import { GestaoAtividades } from "@/components/gestao-atividades";
import { GestaoAnuncioPendente } from "@/components/gestao-anuncio-pendente";
import { anuncioPendente } from "@/lib/gestoes/anuncio";
import { formatData } from "@/lib/format";
import { GestaoDocumento } from "@/components/gestao-documento";
import { carregarDocumentoGestao } from "@/lib/gestoes/documento";
import { requireAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { GestaoEtiqueta, SELECT_IMOVEL_DA_ETIQUETA } from "@/components/gestao-etiqueta";
import { LinkPainel } from "@/components/etiqueta-abas";
import { EstudoMercado } from "@/components/estudo-mercado";
import { carregarEstudo } from "@/lib/acm/dados";
import { historicoDaGestao } from "@/lib/gestoes/historico";
import {
  atualizarGestaoAction,
  apagarGestaoAction,
  adicionarChecklistItemAction,
  marcarChecklistItemAction,
  removerChecklistItemAction,
  criarAtividadeAction,
  marcarAtividadeFeitaAction,
  removerAtividadeAction,
  adicionarNotaAction,
  confirmarAnuncioAction
} from "../actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function GestaoDetalhePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string }>;
}) {
  const { id } = await params;
  const { salvo } = await searchParams;

  const gestao = await prisma.gestoes.findUnique({
    where: { id },
    include: {
      imoveis: {
        select: {
          ...SELECT_IMOVEL_DA_ETIQUETA,
          imoveis_proprietarios: { orderBy: { ordem: "asc" }, include: { clientes: { select: { id: true, nome: true } } } }
        }
      },
      clientes: { select: { id: true, nome: true } },
      parceiros: { select: { nome: true } },
      checklist_itens: { orderBy: { ordem: "asc" } },
      atividades: { orderBy: { data: "asc" } },
      notas: { orderBy: { criado_em: "desc" } }
    }
  });
  if (!gestao) notFound();
  const sessao = await requireAdminSession();
  const documento = await carregarDocumentoGestao(gestao.id);
  const podeEditarDocumento = nivelEmModulos(acessosDaSessao(sessao), ["atividades"]) === "editar";

  const [parceiros, ultimoDocumento, clientes] = await Promise.all([
    prisma.parceiros.findMany({
      // quem está gravado continua na lista (mesmo externo ou desligado), senão salvar apagaria o corretor
      where: { OR: [{ funcao: "Corretor", status_funcao: "Ativo" }, { gestoes: { some: { id } } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    prisma.documentos_gerados.findFirst({
      where: { entidade_tipo: "gestao", entidade_id: gestao.id, tipo_documento: gestao.tipo === "captacao" ? "ficha_captacao" : "contrato_gestao", status: "Sucesso" },
      orderBy: { gerado_em: "desc" }
    }),
    // Pra oferecer "+ Adicionar proprietário" direto na ficha da Gestão (ver
    // components/adicionar-proprietario-imovel.tsx) — mesma lista de
    // clientes já usada em Transações/Administração pra essa mesma busca.
    prisma.clientes.findMany({
      where: { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, id_legado: true, parceiro_id: true }
    })
  ]);

  // Resolve a URL na hora de renderizar — cobre tanto o registro antigo
  // (arquivo_url do bucket público) quanto o novo (arquivo_caminho,
  // resolvido por URL assinada fresca a cada carregamento da tela; ver
  // resolverUrlDocumentoGerado em lib/supabase-admin.ts).
  const urlDocumento = ultimoDocumento ? await resolverUrlDocumentoGerado(ultimoDocumento) : null;

  const outrosProprietarios = gestao.imoveis.imoveis_proprietarios
    .map((v) => v.clientes)
    .filter((c) => c.nome !== gestao.clientes.nome);

  const todosProprietarios = [{ id: gestao.clientes.id, nome: gestao.clientes.nome }, ...outrosProprietarios];

  const [historico, estudo] = await Promise.all([historicoDaGestao(gestao.id, { interno: true }), carregarEstudo(gestao.id, { parceiroId: sessao.parceiroId, admin: podeEditarDocumento })]);
  // o formulário roda no navegador: recebe só os campos que ele usa
  const paraFormulario = {
    id: gestao.id,
    parceiro_id: gestao.parceiro_id,
    valor_venda: gestao.valor_venda?.toString() ?? null,
    porc_honorario: gestao.porc_honorario?.toString() ?? null,
    prazo_gestao_dias: gestao.prazo_gestao_dias,
    data_assinatura: gestao.data_assinatura,
    chave_posse: gestao.chave_posse,
    chave_com: gestao.chave_com,
    coluna: gestao.coluna
  };

  return (
    <div>
      <Topbar />

      {/* Card que já estava em Comercialização antes da pergunta do anúncio existir: pede a confirmação ao abrir. */}
      {anuncioPendente(gestao, gestao.imoveis.anuncio_id) && (
        <GestaoAnuncioPendente
          gestaoId={gestao.id}
          endereco={gestao.imoveis.endereco ?? gestao.imoveis.id_legado ?? "Imóvel"}
          confirmar={confirmarAnuncioAction}
        />
      )}

      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <Link href="/gestoes" className="text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para Gestões / Captações
        </Link>
        {!gestao.excluido && (
          <form action={apagarGestaoAction}>
            <input type="hidden" name="gestaoId" value={gestao.id} />
            <BotaoSubmit variante="perigo" carregandoTexto="Apagando..." className="text-xs border border-red-200 text-red-600 rounded-lg px-3 py-1.5 hover:bg-red-50">
              Apagar cadastro
            </BotaoSubmit>
          </form>
        )}
      </div>

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Gestão salva com sucesso.
        </div>
      )}

      <GestaoEtiqueta
        chave={`gestao-${gestao.id}`}
        versao={`${gestao.updated_at.toISOString()}-${salvo ?? ""}`}
        gestao={gestao}
        imovel={gestao.imoveis}
        proprietarios={todosProprietarios.map((c) => (
          <LinkPainel key={c.id} href={`/clientes/${c.id}`} titulo={`Cliente — ${c.nome}`}>
            {c.nome}
          </LinkPainel>
        ))}
        corretor={gestao.parceiros?.nome ?? null}
        linkDoImovel={
          <Link href={`/imoveis/${gestao.imoveis.id}`} className="text-primary font-semibold hover:underline">
            Abrir ficha do imóvel →
          </Link>
        }
        historico={historico}
        estudo={
          estudo &&
          (podeEditarDocumento ? (
            <EstudoMercado area="admin" gestaoId={gestao.id} dados={estudo} />
          ) : (
            <a href={`/gestoes/${gestao.id}/estudo`} target="_blank" rel="noreferrer" className="text-xs text-primary underline self-start">
              Abrir o PDF do estudo de mercado ({estudo.amostras.length} amostra(s))
            </a>
          ))
        }
        documento={
          <>
            {urlDocumento && ultimoDocumento && !documento?.versoes.length && (
              <a href={urlDocumento} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline self-start">
                {gestao.tipo === "captacao" ? "Ver ficha de captação gerada" : "Ver contrato de gestão gerado"} ({formatData(ultimoDocumento.gerado_em)})
              </a>
            )}
            {documento && <GestaoDocumento area="admin" gestaoId={gestao.id} dados={documento} podeEditar={podeEditarDocumento} />}
          </>
        }
        acompanhamento={
          <>
            <GestaoChecklist
              gestaoId={gestao.id}
              itens={gestao.checklist_itens}
              adicionar={adicionarChecklistItemAction}
              marcar={marcarChecklistItemAction}
              remover={removerChecklistItemAction}
            />

            <GestaoAtividades
              gestaoId={gestao.id}
              atividades={gestao.atividades}
              adicionar={criarAtividadeAction}
              marcarFeita={marcarAtividadeFeitaAction}
              remover={removerAtividadeAction}
            />

            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-sm font-bold text-gray-800 mb-3">Notas</div>
              <form action={adicionarNotaAction} className="flex gap-2 mb-4">
                <input type="hidden" name="gestaoId" value={gestao.id} />
                <input
                  name="texto"
                  placeholder="Escreva uma nota..."
                  className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 flex-1 outline-none focus:border-primary"
                  required
                />
                <BotaoSubmit carregandoTexto="Adicionando..." className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
                  + Adicionar nota
                </BotaoSubmit>
              </form>
              <div className="flex flex-col gap-2">
                {gestao.notas.map((n) => (
                  <div key={n.id} className="border border-gray-100 rounded-lg px-3 py-2">
                    <div className="text-xs text-gray-700">{n.texto}</div>
                    <div className="text-[11px] text-gray-400 mt-0.5">{formatData(n.criado_em)}</div>
                  </div>
                ))}
                {gestao.notas.length === 0 && <p className="text-xs text-gray-400">Nenhuma nota ainda.</p>}
              </div>
            </div>
          </>
        }
        edicao={
          <GestaoEditarForm
            gestao={paraFormulario}
            parceiros={parceiros}
            clientes={clientes}
            proprietariosAtuais={todosProprietarios}
            imovel={{ endereco: gestao.imoveis.endereco, anuncio_id: gestao.imoveis.anuncio_id, anuncio_url: gestao.imoveis.anuncio_url }}
            action={atualizarGestaoAction}
          />
        }
      />
    </div>
  );
}
