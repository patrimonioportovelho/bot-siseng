import { createHash } from "crypto";
import { PontoImovel } from "@/components/ponto-imovel";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { formatData, formatDataCalendario, formatInscricao, formatMoeda } from "@/lib/format";
import { EtiquetaAbas, LinkPainel, type AbaEtiqueta } from "@/components/etiqueta-abas";
import { Campo, Secao } from "@/components/etiqueta-campos";
import { MovimentacoesTransacaoLista } from "@/components/movimentacoes-transacao-lista";
import { ImovelHistorico } from "@/components/imovel-historico";
import { historicoDoImovel } from "@/lib/imoveis/historico";
import { situacaoDoImovel, labelSituacao } from "@/lib/imoveis/situacao";
import { TIPO_GESTAO_LABEL, labelColuna as etapaDaGestao } from "@/lib/gestoes/opcoes";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Topbar } from "@/components/topbar";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { ImovelForm } from "@/components/imovel-form";
import { FUNCOES_CAPTADOR } from "@/lib/imoveis/opcoes";
import { URGENCIA_COR, URGENCIA_LABEL, labelColuna } from "@/lib/manutencao/opcoes";
import {
  labelColuna as labelColunaMarketing,
  pilarImpactoDaColuna,
  PILAR_IMPACTO_COR,
  slaDaOrdem
} from "@/lib/marketing/opcoes";
import { listarLojas } from "@/lib/lojas/filtro";
import { atualizarImovelAction, apagarImovelAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function ImovelDetalhePage({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ salvo?: string; embed?: string }>;
}) {
  const { id } = await params;
  const { salvo, embed } = await searchParams;
  const embutido = embed === "1";
  const session = await getAdminSession();
  const podeEditar = !!session && nivelEmModulos(acessosDaSessao(session), ["imoveis"]) === "editar";

  const [imovel, clientes, parceiros, estados, cidades, manutencoes, bairrosCadastrados, lojas, ordensMarketing] = await Promise.all([
    prisma.imoveis.findUnique({
      where: { id },
      include: {
        // só o nome: o cadastro do parceiro tem dados que não podem ir para o navegador
        parceiros: { select: { nome: true } },
        cidades: true,
        estados: true,
        lojas: true,
        imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, nome: true, id_legado: true, parceiro_id: true } } } },
        propostas: { orderBy: { created_at: "asc" }, select: { id: true, created_at: true, valor_proposta: true, parceiros: { select: { nome: true } }, clientes: { select: { nome: true } } } },
        adm_imoveis: { where: { excluido: false }, orderBy: { created_at: "desc" }, include: { parceiros: { select: { nome: true } } } },
        transacoes: {
          where: { excluido: false },
          orderBy: { created_at: "desc" },
          include: { clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } } }
        },
        gestoes: { where: { excluido: false }, orderBy: { created_at: "desc" }, include: { parceiros: { select: { nome: true } } } },
        andamentos: { where: { excluido: false }, orderBy: { created_at: "desc" }, select: { id: true, tipo_contrato: true, status_andamento: true, data_inicio: true } }
      }
    }),
    prisma.clientes.findMany({
      // NULL em status_cadastro conta como "não arquivado" — ver mesmo
      // comentário em app/imoveis/novo/page.tsx.
      where: { OR: [{ status_cadastro: null }, { status_cadastro: { not: "Arquivado" } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true, id_legado: true, parceiro_id: true }
    }),
    prisma.parceiros.findMany({
      // quem está gravado continua na lista (mesmo externo ou desligado), senão salvar apagaria o corretor
      where: { OR: [{ funcao: { in: FUNCOES_CAPTADOR } }, { imoveis: { some: { id } } }] },
      orderBy: { nome: "asc" },
      select: { id: true, nome: true }
    }),
    prisma.estados.findMany({ orderBy: { nome: "asc" } }),
    prisma.cidades.findMany({ orderBy: { nome: "asc" }, select: { id: true, nome: true, estado_id: true } }),
    // Relação inversa: manutenções abertas pra este imóvel — pedido do
    // usuário, pra dar pra ver o histórico de manutenção direto na ficha do
    // imóvel, sem precisar ir procurar no quadro de Manutenção.
    prisma.manutencoes.findMany({
      where: { imovel_id: id, excluido: false },
      orderBy: { created_at: "desc" },
      include: { parceiros: { select: { nome: true } } }
    }),
    // Autocomplete de Bairro por Cidade (tipo EnumList do AppSheet) — ver
    // mesmo comentário em app/imoveis/novo/page.tsx.
    prisma.imoveis.findMany({
      where: { excluido: false, bairro: { not: null }, cidade_id: { not: null } },
      select: { cidade_id: true, bairro: true },
      distinct: ["cidade_id", "bairro"]
    }),
    listarLojas(),
    // Relatório de Marketing do imóvel (pedido do usuário, 09/08/2026 —
    // "essas questões de marketing que implementamos ir para os imóveis
    // como relatório, assim como do Parceiro, como se fosse uma agenda de
    // atividades") — mesmo padrão da relação inversa de Manutenções acima.
    prisma.marketing_ordens.findMany({
      where: { imovel_id: id, excluido: false },
      orderBy: { created_at: "desc" },
      select: { id: true, id_legado: true, titulo: true, coluna: true, tipo: true, coluna_atualizada_em: true }
    })
  ]);

  if (!imovel) notFound();

  const acessos = session ? acessosDaSessao(session) : [];
  // o dinheiro só aparece para quem tem o módulo Financeiro
  const veFinanceiro = !!session && nivelEmModulos(acessos, ["financeiro"]) !== null;
  const movimentacoes = veFinanceiro
    ? await prisma.movimentacoes.findMany({
        where: { transacao_id: { in: imovel.transacoes.map((t) => t.id) } },
        orderBy: [{ vencimento: "asc" }, { created_at: "asc" }],
        include: { categorias_financeiras: { select: { nome: true } }, parceiros: { select: { nome: true } } }
      })
    : [];
  const historico = await historicoDoImovel(id, { financeiro: veFinanceiro });

  const enderecoMontado = [imovel.rua, imovel.n_predial].filter(Boolean).join(", ");
  const titulo = imovel.endereco || enderecoMontado || "Imóvel sem endereço";
  const proprietarios = imovel.imoveis_proprietarios.map((v) => v.clientes);
  const nomesProprietarios = proprietarios.map((c) => c.nome).join(", ");
  const situacao = labelSituacao(situacaoDoImovel(imovel));
  const exclusividade = !imovel.anuncio_contrato ? null : imovel.anuncio_contrato === "Com Representação" ? "Com exclusividade" : "Sem exclusividade";
  const moeda = (v: unknown) => (v === null || v === undefined ? null : formatMoeda(v));
  const data = (d: Date | null) => (d ? formatDataCalendario(d) : null);
  const linkExterno = (url: string | null, texto: string) =>
    url ? (
      <a href={url} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:underline">
        {texto}
      </a>
    ) : null;
  const grade = "grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4";
  const linha = "bg-gray-50 rounded-lg px-3 py-2 grid grid-cols-1 gap-1 md:grid-cols-[1.6fr_1.2fr_1fr_auto] md:gap-3 md:items-center text-xs";
  const totalNegocios = imovel.adm_imoveis.length + imovel.transacoes.length + imovel.gestoes.length + imovel.propostas.length + imovel.andamentos.length;

  const informacoes = (
    <>
      <Secao titulo="Identificação" subtitulo="Tipo, situação e responsável">
        <div className={grade}>
          <Campo label="Tipo de imóvel" valor={imovel.tipo_imovel} />
          <Campo label="Situação" valor={situacao} />
          <Campo label="Status do cadastro" valor={imovel.status_imovel} />
          <Campo label="Corretor (captador)" valor={imovel.parceiros?.nome} />
          <Campo label="Loja" valor={imovel.lojas?.nome} />
          <Campo label="Pasta (link)" valor={linkExterno(imovel.pasta_url, "Abrir pasta →")} />
        </div>
      </Secao>
      <Secao titulo="Proprietários">
        {proprietarios.length === 0 ? (
          <p className="text-xs text-gray-400">Nenhum proprietário cadastrado.</p>
        ) : (
          <div className={grade}>
            {proprietarios.map((c) => (
              <Campo
                key={c.id}
                label="Proprietário"
                valor={
                  <LinkPainel href={`/clientes/${c.id}`} titulo={`Cliente — ${c.nome}`}>
                    {c.nome}
                  </LinkPainel>
                }
              />
            ))}
          </div>
        )}
      </Secao>
      <Secao titulo="Endereço e registro">
        <div className={grade}>
          <Campo label="Rua" valor={[imovel.rua, imovel.n_predial].filter(Boolean).join(", ")} />
          <Campo label="Complemento" valor={imovel.complemento} />
          <Campo label="Bairro" valor={imovel.bairro} />
          <Campo label="Cidade" valor={[imovel.cidades?.nome, imovel.estados?.nome].filter(Boolean).join(" - ")} />
          <Campo label="CEP" valor={imovel.cep} />
          <Campo label="Inscrição municipal" valor={imovel.inscricao ? formatInscricao(imovel.inscricao) : null} />
          <Campo label="Matrícula" valor={imovel.matricula} />
        </div>
      </Secao>
      <PontoImovel imovelId={imovel.id} latitude={imovel.latitude} longitude={imovel.longitude} origem={imovel.localizacao_origem} podeEditar={podeEditar && !imovel.excluido} />
      <Secao titulo="Valores e anúncio">
        <div className={grade}>
          <Campo label="Valor de venda" valor={moeda(imovel.valor_venda)} />
          <Campo label="Valor de avaliação" valor={moeda(imovel.valor_avaliacao)} />
          <Campo label="Validade da avaliação" valor={data(imovel.validade_avaliacao)} />
          <Campo label="Anúncio no site" valor={imovel.anuncio_url ? linkExterno(imovel.anuncio_url, `${imovel.anuncio_id ?? "Abrir"} →`) : imovel.anuncio_id} />
          <Campo label="Contrato do anúncio" valor={exclusividade} />
          <Campo label="Validade do anúncio" valor={data(imovel.anuncio_validade)} />
        </div>
      </Secao>
      <Secao titulo="Descrição">
        <p className="text-xs text-gray-800 whitespace-pre-wrap">{imovel.descricao || "—"}</p>
      </Secao>
    </>
  );

  const vazio = (texto: string) => <p className="text-xs text-gray-400">{texto}</p>;
  const negocios = (
    <>
      <Secao titulo="Vendas e locações">
        {imovel.transacoes.length === 0 && vazio("Nenhuma venda ou locação deste imóvel.")}
        <div className="flex flex-col gap-1.5">
          {imovel.transacoes.map((t) => (
            <div key={t.id} className={linha}>
              <Link href={`/transacoes/${t.id}`} className="font-medium text-primary hover:underline truncate">
                {t.tipo === "Compra e Venda" ? "Venda" : "Locação"} · {t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? t.id_legado ?? "sem interessado"}
              </Link>
              <span className="text-gray-600">{t.status}</span>
              <span className="text-gray-500">{t.data_assinatura ? `assinada em ${formatDataCalendario(t.data_assinatura)}` : "sem assinatura"}</span>
              <span className="text-gray-600 md:text-right whitespace-nowrap">{moeda(t.valor_transacao) ?? "—"}</span>
            </div>
          ))}
        </div>
      </Secao>
      <Secao titulo="Administração">
        {imovel.adm_imoveis.length === 0 && vazio("Este imóvel não está em administração.")}
        <div className="flex flex-col gap-1.5">
          {imovel.adm_imoveis.map((a) => (
            <div key={a.id} className={linha}>
              <Link href={`/administracoes/${a.id}`} className="font-medium text-primary hover:underline truncate">
                {a.id_legado ?? "Administração"}
              </Link>
              <span className="text-gray-600">{a.status}</span>
              <span className="text-gray-500">{a.parceiros?.nome ?? "sem corretor"}</span>
              <span className="text-gray-600 md:text-right whitespace-nowrap">{moeda(a.valor_transacao) ?? "—"}</span>
            </div>
          ))}
        </div>
      </Secao>
      <Secao titulo="Captações e gestões">
        {imovel.gestoes.length === 0 && vazio("Nenhuma captação ou gestão deste imóvel.")}
        <div className="flex flex-col gap-1.5">
          {imovel.gestoes.map((g) => (
            <div key={g.id} className={linha}>
              <Link href={`/gestoes/${g.id}`} className="font-medium text-primary hover:underline truncate">
                {TIPO_GESTAO_LABEL[g.tipo] ?? "Gestão"} · {g.id_legado ?? formatDataCalendario(g.data_cadastro)}
              </Link>
              <span className="text-gray-600">{etapaDaGestao(g.coluna)}</span>
              <span className="text-gray-500">{g.parceiros?.nome ?? "sem corretor"}</span>
              <span className="text-gray-600 md:text-right whitespace-nowrap">{moeda(g.valor_venda) ?? "—"}</span>
            </div>
          ))}
        </div>
      </Secao>
      <Secao titulo="Propostas e financiamentos">
        {imovel.propostas.length + imovel.andamentos.length === 0 && vazio("Nenhuma proposta ou financiamento ligado a este imóvel.")}
        <div className="flex flex-col gap-1.5">
          {imovel.propostas.map((p) => (
            <div key={p.id} className={linha}>
              <span className="font-medium text-gray-800 truncate">Proposta · {p.clientes.nome}</span>
              <span className="text-gray-600">{p.parceiros.nome}</span>
              <span className="text-gray-500">{formatData(p.created_at)}</span>
              <span className="text-gray-600 md:text-right whitespace-nowrap">{moeda(p.valor_proposta)}</span>
            </div>
          ))}
          {imovel.andamentos.map((a) => (
            <div key={a.id} className={linha}>
              <Link href={`/financiamento/${a.id}`} className="font-medium text-primary hover:underline truncate">
                Financiamento · {a.tipo_contrato ?? "sem tipo"}
              </Link>
              <span className="text-gray-600">{a.status_andamento}</span>
              <span className="text-gray-500">{data(a.data_inicio) ?? "sem data"}</span>
              <span />
            </div>
          ))}
        </div>
      </Secao>
    </>
  );

  const abas: AbaEtiqueta[] = [
    { id: "informacoes", rotulo: "Informações", conteudo: informacoes },
    { id: "negocios", rotulo: totalNegocios ? `Negócios (${totalNegocios})` : "Negócios", conteudo: negocios },
    ...(veFinanceiro ? [{ id: "financeiro", rotulo: movimentacoes.length ? `Financeiro (${movimentacoes.length})` : "Financeiro", conteudo: <MovimentacoesTransacaoLista movimentacoes={movimentacoes} /> }] : []),
    {
      id: "servicos",
      rotulo: manutencoes.length + ordensMarketing.length ? `Serviços (${manutencoes.length + ordensMarketing.length})` : "Serviços",
      conteudo: (
        <>
          <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="text-sm font-bold text-gray-800">Manutenções ({manutencoes.length})</div>
              <Link
                href={`/manutencao/novo?imovel_id=${imovel.id}`}
                className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold"
              >
                + Nova manutenção
              </Link>
            </div>
            <div className="flex flex-col gap-2">
              {manutencoes.map((m) => (
                <Link
                  key={m.id}
                  href={`/manutencao/${m.id}`}
                  className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-800 truncate">{m.titulo}</div>
                    <div className="text-[11px] text-gray-400 truncate">
                      {labelColuna(m.coluna)}
                      {m.parceiros?.nome ? ` · Prestador: ${m.parceiros.nome}` : ""}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border shrink-0 ${
                      (URGENCIA_COR[m.urgencia] ?? URGENCIA_COR.media).bg
                    } ${(URGENCIA_COR[m.urgencia] ?? URGENCIA_COR.media).texto} ${
                      (URGENCIA_COR[m.urgencia] ?? URGENCIA_COR.media).borda
                    }`}
                  >
                    {URGENCIA_LABEL[m.urgencia] ?? m.urgencia}
                  </span>
                </Link>
              ))}
              {manutencoes.length === 0 && <p className="text-xs text-gray-400">Nenhuma manutenção registrada pra este imóvel.</p>}
            </div>
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5">
            <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
              <div className="text-sm font-bold text-gray-800">Marketing ({ordensMarketing.length})</div>
              <Link
                href={`/marketing/novo?imovel_id=${imovel.id}`}
                className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold"
              >
                + Nova ordem
              </Link>
            </div>
            <div className="flex flex-col gap-2">
              {ordensMarketing.map((o) => {
                const pilar = pilarImpactoDaColuna(o.coluna);
                const sla = slaDaOrdem(o.coluna, o.tipo, o.coluna_atualizada_em);
                return (
                  <Link
                    key={o.id}
                    href={`/marketing/${o.id}`}
                    className="border border-gray-100 rounded-lg px-3 py-2 flex items-center justify-between gap-2 hover:bg-gray-50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-gray-800 truncate">{o.titulo}</div>
                      <div className="text-[11px] text-gray-400 truncate">
                        {o.id_legado ?? "OM"} · {labelColunaMarketing(o.coluna)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {sla?.atrasado && (
                        <span className="text-[10px] font-bold rounded-full px-2 py-0.5 bg-red-50 text-red-600 border border-red-200">
                          Atrasado
                        </span>
                      )}
                      <span className={`text-[10px] font-semibold rounded-full px-2 py-0.5 border ${PILAR_IMPACTO_COR[pilar.id]}`}>
                        {pilar.letra} · {pilar.label}
                      </span>
                    </div>
                  </Link>
                );
              })}
              {ordensMarketing.length === 0 && <p className="text-xs text-gray-400">Nenhuma Ordem de Marketing vinculada a este imóvel.</p>}
            </div>
          </div>
        </>
      )
    },
    { id: "historico", rotulo: historico.length ? `Histórico (${historico.length})` : "Histórico", conteudo: <ImovelHistorico itens={historico} /> }
  ];

  // o formulário roda no navegador: recebe só os campos que ele usa
  const paraFormulario = {
    id: imovel.id,
    id_legado: imovel.id_legado,
    tipo_imovel: imovel.tipo_imovel,
    parceiro_id: imovel.parceiro_id,
    loja_id: imovel.loja_id,
    pasta_url: imovel.pasta_url,
    anuncio_id: imovel.anuncio_id,
    anuncio_url: imovel.anuncio_url,
    inscricao: imovel.inscricao,
    cep: imovel.cep,
    rua: imovel.rua,
    n_predial: imovel.n_predial,
    complemento: imovel.complemento,
    bairro: imovel.bairro,
    estado_id: imovel.estado_id,
    cidade_id: imovel.cidade_id,
    endereco: imovel.endereco,
    matricula: imovel.matricula,
    status_imovel: imovel.status_imovel,
    tipo_oferta: imovel.tipo_oferta,
    valor_venda: imovel.valor_venda?.toString() ?? null,
    valor_avaliacao: imovel.valor_avaliacao?.toString() ?? null,
    validade_avaliacao: imovel.validade_avaliacao,
    descricao: imovel.descricao
  };

  // depois de salvar o formulário a ficha volta para a visualização; mexer só no ponto do mapa não a reinicia
  const versao = createHash("sha1")
    .update(JSON.stringify([salvo, paraFormulario, proprietarios.map((c) => c.id)]))
    .digest("base64url");

  return (
    <div>
      {!embutido && <Topbar />}

      <div className="flex items-center justify-between mb-3">
        {embutido ? (
          <span />
        ) : (
          <Link href="/imoveis" className="text-xs text-gray-500 hover:text-gray-800">
            ← Voltar para Imóveis
          </Link>
        )}
        {session?.isAdm && !imovel.excluido && (
          <form action={apagarImovelAction}>
            <input type="hidden" name="imovelId" value={imovel.id} />
            <button
              type="submit"
              className="text-xs border border-red-200 text-red-600 rounded-lg px-3 py-1.5 hover:bg-red-50"
            >
              Apagar cadastro
            </button>
          </form>
        )}
      </div>

      {salvo === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Imóvel salvo com sucesso.
        </div>
      )}

      {imovel.origem === "externo" && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg px-3 py-2 mb-4">
          <strong>Imóvel externo.</strong> Entrou pelo item 2 de uma proposta de compra e venda
          {imovel.propostas.length > 0 && <>: {imovel.propostas.map((p) => `${p.parceiros.nome} (${formatData(p.created_at)})`).join(", ")}</>}.
          {!imovel.parceiro_id && " Quando um corretor reivindicar, escolha-o como parceiro captador ao editar a ficha."}
        </div>
      )}

      <EtiquetaAbas
        key={versao}
        chave={`imovel-${imovel.id}`}
        titulo={titulo}
        selo={situacao}
        subtitulo={[nomesProprietarios ? `Proprietário(s): ${nomesProprietarios}` : null, imovel.parceiros ? `Corretor: ${imovel.parceiros.nome}` : null, exclusividade].filter(Boolean).join(" · ")}
        resumo={
          <>
            <Campo label="Id" valor={imovel.id_legado ?? imovel.anuncio_id ?? imovel.id.slice(0, 8)} />
            <Campo label="Tipo" valor={imovel.tipo_imovel} />
            <Campo label="Valor de venda" valor={moeda(imovel.valor_venda)} />
            <Campo label="Corretor" valor={imovel.parceiros?.nome} />
            <Campo label="Anúncio" valor={imovel.anuncio_id} />
            <Campo label="Loja" valor={imovel.lojas?.nome} />
          </>
        }
        abas={abas}
        edicao={
          podeEditar && !imovel.excluido ? (
            <ImovelForm
              imovel={paraFormulario}
              clientes={clientes}
              proprietariosIniciais={proprietarios.map((c) => ({
                id: c.id,
                nome: c.nome,
                id_legado: c.id_legado,
                parceiro_id: c.parceiro_id
              }))}
              parceiros={parceiros}
              estados={estados}
              cidades={cidades}
              bairrosCadastrados={bairrosCadastrados}
              lojas={lojas}
              action={atualizarImovelAction}
              embutido={embutido}
            />
          ) : undefined
        }
      />
    </div>
  );
}
