import { PontoImovel } from "@/components/ponto-imovel";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { formatData } from "@/lib/format";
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
        parceiros: true,
        cidades: true,
        estados: true,
        imoveis_proprietarios: { include: { clientes: true }, orderBy: { ordem: "asc" } },
        propostas: { orderBy: { created_at: "asc" }, select: { created_at: true, parceiros: { select: { nome: true } } } }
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

  const enderecoMontado = [imovel.rua, imovel.n_predial].filter(Boolean).join(", ");
  const titulo = imovel.endereco || enderecoMontado || "Imóvel sem endereço";
  const proprietarios = imovel.imoveis_proprietarios.map((v) => v.clientes);
  const nomesProprietarios = proprietarios.map((c) => c.nome).join(", ");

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

      <div className="text-sm font-bold text-gray-800 mb-1">{titulo}</div>
      <div className="text-xs text-gray-500 mb-0.5">
        {imovel.tipo_imovel ?? "—"}
        {nomesProprietarios && (
          <>
            {" "}
            · {proprietarios.length > 1 ? "Proprietários" : "Proprietário"}: {nomesProprietarios}
          </>
        )}
      </div>
      <div className="text-xs text-gray-400 mb-4">
        Id imóvel: {imovel.id_legado ?? imovel.id}
        {imovel.anuncio_contrato && (
          <span className="text-gray-600">
            {" "}
            · Anúncio {imovel.anuncio_id}: {imovel.anuncio_contrato === "Com Representação" ? "com exclusividade" : "sem exclusividade"}
            {imovel.anuncio_validade && `, vence ${formatData(imovel.anuncio_validade)}`}
          </span>
        )}
      </div>

      {imovel.origem === "externo" && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-lg px-3 py-2 mb-4">
          <strong>Imóvel externo.</strong> Entrou pelo item 2 de uma proposta de compra e venda
          {imovel.propostas.length > 0 && <>: {imovel.propostas.map((p) => `${p.parceiros.nome} (${formatData(p.created_at)})`).join(", ")}</>}.
          {!imovel.parceiro_id && " Quando um corretor reivindicar, escolha-o como parceiro captador aqui na ficha."}
        </div>
      )}

      <PontoImovel imovelId={imovel.id} latitude={imovel.latitude} longitude={imovel.longitude} origem={imovel.localizacao_origem} podeEditar={podeEditar && !imovel.excluido} />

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

      <ImovelForm
        imovel={imovel}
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
    </div>
  );
}
