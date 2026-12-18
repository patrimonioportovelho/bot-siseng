import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { lojasSelecionadas, whereLojaFiltroObrigatorio } from "@/lib/lojas/filtro";
import {
  formatMoeda,
  formatDataCalendario,
  formatInscricao,
  calcularPrazoRestante,
  formatarPrazoContrato,
  diasParaVencimento,
  situacaoContratoLocacao,
  statusTone,
  STATUS_TRANSACAO_TODOS,
  type Tone
} from "@/lib/format";
import { ehNovo, SELO_NOVO_CLASSES, LINHA_NOVA_CLASSES } from "@/lib/novo";
import { vendasComDistratoPendente } from "@/lib/transacoes/distrato";
import { buscarResumoHonorarios } from "@/lib/financeiro/honorario-lancado";
import { SeloHonorario } from "@/components/selo-honorario";
import { buscaDeTransacoes, corretoresComTransacao, ehId, transacoesDoCorretor } from "@/lib/busca/transacoes";

// Elaboração de Contrato de Locação precisa aparecer primeiro no dashboard
// de Locação (é o que precisa de atenção pra virar contrato) — o resto dos
// status segue a mesma ordem de sempre (STATUS_TRANSACAO_TODOS).
const PRIORIDADE_LOCACAO = "Elaboração de Contrato de Locação";

// Cor de destaque do cabeçalho de cada grupo de Status, pra separar
// visualmente as locações em andamento das finalizadas/canceladas.
const TONE_CLASSES: Record<Tone, string> = {
  ativa: "bg-blue-50 text-blue-700 border-blue-200",
  concluida: "bg-green-50 text-green-700 border-green-200",
  pendente: "bg-gray-50 text-gray-600 border-gray-200",
  cancelada: "bg-red-50 text-red-600 border-red-200"
};

// Quem são os corretores gravados no contrato (aparece abaixo do imóvel).
function LinhaCorretores({ nomes }: { nomes: (string | undefined)[] }) {
  const unicos = [...new Set(nomes.filter((n): n is string => !!n))];
  return (
    <span className={`block truncate text-[10px] ${unicos.length ? "text-gray-400" : "text-amber-600"}`} title={unicos.join(" · ")}>
      {unicos.length ? `Corretor: ${unicos.map((n) => n.split(" ").slice(0, 2).join(" ")).join(" · ")}` : "Sem corretor informado"}
    </span>
  );
}

// Listagem compartilhada por /transacoes/locacao e /transacoes/venda — cada
// uma chama isso com o Tipo já fixo (menu separado, sem aba de trocar tipo).
// Agrupa por Loja e, dentro da loja, por Status (mesmo padrão da tela de
// Administrações). Linha inteira é clicável e abre o detalhe.
export async function TransacoesLista({ tipo, q, corretor, novoHref }: { tipo: "Locação" | "Compra e Venda"; q?: string; corretor?: string; novoHref: string }) {
  const termo = (q ?? "").trim();
  const corretorId = ehId(corretor) ? corretor : "";
  const somenteLocacao = tipo === "Locação";
  const lojasFiltro = await lojasSelecionadas();

  const where = {
    tipo,
    excluido: false,
    // Filtro de Loja (seletor no Topbar) — loja_id é obrigatório em
    // transacoes no banco, então não precisa (e não pode) do "OR loja_id
    // null" que whereLojaFiltro usa pros models onde loja é opcional.
    AND: [
      whereLojaFiltroObrigatorio(lojasFiltro),
      ...(termo ? [buscaDeTransacoes(termo)] : []),
      ...(corretorId ? [transacoesDoCorretor(corretorId)] : [])
    ]
  };

  // Compra e Venda ordena pela data de cadastro (mais recentes primeiro).
  //
  // Locação ordena pela Data de vencimento, do mais próximo pro mais
  // distante — quem precisa de atenção (entrou nos 90 dias finais = alerta,
  // ou já passou = vencido, ver situacaoContratoLocacao) sobe sozinho pro
  // topo da lista assim que entra nessa janela, ficando em evidência pro
  // administrativo negociar renovação ou retirada. Contrato tranquilo (fora
  // da janela de alerta) fica mais pra baixo. Ao renovar (a Data de
  // vencimento muda pra uma data futura mais distante — ver
  // components/transacao-form.tsx), o contrato desce sozinho de novo e o
  // destaque vermelho/âmbar some (é derivado da própria data).
  const orderBy = somenteLocacao
    ? ([{ data_vencimento: { sort: "asc" as const, nulls: "last" as const } }, { created_at: "desc" as const }])
    : ([
        // Mais recém-cadastradas primeiro: transação nova nasce SEM data de
        // assinatura (o administrativo informa depois) e, ordenando só por
        // assinatura, afundaria no fim da lista atrás de todas as antigas.
        { data_cadastro: "desc" as const },
        { data_assinatura: { sort: "desc" as const, nulls: "last" as const } },
        { created_at: "desc" as const }
      ]);

  const transacoes = await prisma.transacoes.findMany({
    where,
    orderBy,
    include: {
      lojas: true,
      imoveis: { include: { imoveis_proprietarios: { include: { clientes: true }, orderBy: { ordem: "asc" } } } },
      transacoes_contrapartes: { include: { clientes: true }, orderBy: { ordem: "asc" } },
      parceiros_transacoes_corretor_proprietario_idToparceiros: { select: { nome: true } },
      parceiros_transacoes_corretor_contraparte_idToparceiros: { select: { nome: true } }
    }
  });
  const corretores = await corretoresComTransacao(tipo);
  const filtrando = !!termo || !!corretorId;
  const valorTotal = transacoes.reduce((soma, t) => soma + Number(t.valor_transacao), 0);

  // Situação do honorário no Financeiro (Não lançado / Pendente / Parcial /
  // Pago) — uma consulta só pra lista inteira.
  const resumoHonorarioPorTransacao = await buscarResumoHonorarios(transacoes);

  // Vendas com pedido de distrato do corretor aguardando decisão: sobem no grupo e ganham a etiqueta vermelha.
  const comDistrato = somenteLocacao ? new Set<string>() : await vendasComDistratoPendente(transacoes.map((t) => t.id));

  const porLoja = new Map<string, typeof transacoes>();
  for (const t of transacoes) {
    const nomeLoja = t.lojas?.nome ?? "Sem loja";
    if (!porLoja.has(nomeLoja)) porLoja.set(nomeLoja, []);
    porLoja.get(nomeLoja)!.push(t);
  }
  const lojasOrdenadas = [...porLoja.keys()].sort((x, y) => {
    const ordem = ["Porto Velho", "Jaru"];
    const ix = ordem.indexOf(x);
    const iy = ordem.indexOf(y);
    if (ix === -1 && iy === -1) return x.localeCompare(y);
    if (ix === -1) return 1;
    if (iy === -1) return -1;
    return ix - iy;
  });

  // Id é o identificador que sai no rodapé do contrato — primeira coluna,
  // sempre visível, mesmo padrão usado em Administrações. Locação tem mais
  // colunas pra acompanhamento diário: assinatura, vencimento do contrato,
  // dia de pagamento e prazo (com alerta de renovação/cancelamento).
  // Importante: cada linha (e o cabeçalho) é um grid independente, então
  // colunas com largura "auto" ficam do tamanho do conteúdo daquela linha
  // específica e desalinham tudo entre as linhas — por isso as colunas de
  // data/valor usam px fixo, garantindo a mesma largura em todas as linhas.
  // Prefixo md: — abaixo disso a linha vira empilhada de coluna única (ver
  // classes do cabeçalho/linha mais abaixo), porque essas colunas fixas em
  // px/fr espremiam ou cortavam o conteúdo no celular.
  const colunas = somenteLocacao
    ? "md:grid-cols-[0.6fr_1fr_1fr_1fr_84px_84px_56px_190px_100px_92px]"
    : "md:grid-cols-[0.8fr_1.6fr_1.4fr_1.4fr_90px_110px_92px]";

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="text-sm font-bold text-gray-800">
          {tipo} ({transacoes.length})
          {filtrando && <span className="ml-2 text-xs font-semibold text-gray-500">Valor somado: {formatMoeda(valorTotal)}</span>}
        </div>
        <div className="flex gap-2 flex-wrap">
          <form className="flex gap-2 flex-wrap">
            <input
              type="text"
              name="q"
              defaultValue={termo}
              placeholder="Buscar por imóvel, cliente, corretor ou Id..."
              className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full sm:w-64 outline-none focus:border-primary"
            />
            <select name="corretor" defaultValue={corretorId} className="text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-primary max-w-full">
              <option value="">Todos os corretores</option>
              {corretores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            <button type="submit" className="text-xs bg-white border border-gray-300 text-gray-600 rounded-lg px-3 py-1.5">
              Buscar
            </button>
          </form>
          <Link
            href={novoHref}
            className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap"
          >
            + Adicionar transação
          </Link>
        </div>
      </div>

      {transacoes.length === 0 && (
        <div className="py-6 text-center text-gray-400 text-xs">Nenhuma transação encontrada.</div>
      )}

      {lojasOrdenadas.map((nomeLoja) => {
        const doLoja = porLoja.get(nomeLoja)!;
        const porStatus = new Map<string, typeof transacoes>();
        for (const t of doLoja) {
          const s = t.status ?? "Sem status";
          if (!porStatus.has(s)) porStatus.set(s, []);
          porStatus.get(s)!.push(t);
        }
        const statusOrdenados = [...porStatus.keys()].sort((x, y) => {
          if (somenteLocacao) {
            if (x === PRIORIDADE_LOCACAO) return -1;
            if (y === PRIORIDADE_LOCACAO) return 1;
          }
          const ix = STATUS_TRANSACAO_TODOS.indexOf(x);
          const iy = STATUS_TRANSACAO_TODOS.indexOf(y);
          if (ix === -1 && iy === -1) return x.localeCompare(y);
          if (ix === -1) return 1;
          if (iy === -1) return -1;
          return ix - iy;
        });

        return (
          <div key={nomeLoja} className="mb-6 last:mb-0">
            <div className="text-xs font-bold text-gray-700 bg-gray-50 rounded-lg px-3 py-2 mb-2">
              {nomeLoja} ({doLoja.length})
            </div>

            {statusOrdenados.map((status) => {
              const doStatus = [...porStatus.get(status)!].sort((a, b) => Number(comDistrato.has(b.id)) - Number(comDistrato.has(a.id)));
              const tone = statusTone(status === "Sem status" ? null : status);
              // Bolinha de acompanhamento de boleto — pedido do usuário, só
              // faz sentido pro status "Imóvel em Locação" (é o único que
              // tem cobrança recorrente de verdade rodando mês a mês).
              const ehImovelEmLocacao = somenteLocacao && status === "Imóvel em Locação";
              const colunasStatus = ehImovelEmLocacao
                ? "md:grid-cols-[0.6fr_20px_1fr_1fr_1fr_84px_84px_56px_190px_100px_92px]"
                : colunas;
              return (
                <div key={status} className="mb-3 last:mb-0">
                  <div
                    className={`text-xs font-bold px-3 py-1.5 mb-1 rounded-lg border ${TONE_CLASSES[tone]}`}
                  >
                    {status} ({doStatus.length})
                  </div>
                  <div className={`hidden md:grid ${colunasStatus} gap-3 px-3 py-1 text-[11px] text-gray-400 border-b border-gray-100`}>
                    <span>Id</span>
                    {ehImovelEmLocacao && <span />}
                    <span>{somenteLocacao ? "Imóvel" : "Inscrição"}</span>
                    <span>Cliente Proprietário</span>
                    <span>Cliente Interessado</span>
                    <span>Assinatura</span>
                    {somenteLocacao && <span>Vencimento</span>}
                    {somenteLocacao && <span>Dia pgto.</span>}
                    {somenteLocacao && <span>Prazo do contrato</span>}
                    <span className="text-right">Valor</span>
                    <span title="Situação do honorário no Financeiro">Honorário</span>
                  </div>
                  {/* divide-y + zebra (linha par com fundo cinza clarinho) — antes
                      as linhas eram todas brancas sem nenhuma borda entre elas,
                      ficava tudo colado/difícil de acompanhar numa tabela larga
                      com várias colunas (pedido do usuário em 06/08/2026). */}
                  <div className="flex flex-col divide-y divide-gray-100">
                    {doStatus.map((t, indice) => {
                      const proprietarios = t.imoveis?.imoveis_proprietarios.map((v) => v.clientes) ?? [];
                      const interessados = t.transacoes_contrapartes.map((v) => v.clientes);

                      // Vencido/alerta só faz sentido pra locação em andamento
                      // (não destaca contrato já finalizado/cancelado).
                      const situacao =
                        somenteLocacao && tone === "ativa" ? situacaoContratoLocacao(t.data_vencimento) : null;

                      // Vencido/alerta tem prioridade sobre o selo "Novo" — se
                      // já entrou na janela de renovar/cancelar, isso importa
                      // mais que ter sido cadastrado há pouco tempo.
                      const distrato = comDistrato.has(t.id);
                      const nova = !situacao && !distrato && ehNovo(t.created_at);

                      const corLinha =
                        distrato
                          ? "bg-red-50 border border-red-200 hover:bg-red-100"
                          : situacao === "vencido"
                          ? "bg-red-50 border border-red-200 hover:bg-red-100"
                          : situacao === "alerta"
                          ? "bg-amber-50 border border-amber-200 hover:bg-amber-100"
                          : nova
                          ? LINHA_NOVA_CLASSES
                          : indice % 2 === 1
                          ? "bg-gray-50/70 hover:bg-gray-100"
                          : "hover:bg-gray-50";

                      return (
                        <Link
                          key={t.id}
                          href={`/transacoes/${t.id}`}
                          className={`grid grid-cols-1 gap-1 ${colunasStatus} md:gap-3 md:items-center px-3 py-2.5 rounded-lg transition-colors ${corLinha}`}
                        >
                          <span
                            className={`text-xs truncate flex items-center gap-1.5 ${situacao === "vencido" ? "text-red-700" : "text-gray-500"}`}
                          >
                            {distrato && <span className="text-[10px] font-bold uppercase text-white bg-red-600 rounded-full px-1.5 py-0.5 shrink-0">Distrato</span>}
                            {nova && <span className={SELO_NOVO_CLASSES}>Novo</span>}
                            {t.id_legado ?? t.id}
                          </span>
                          {ehImovelEmLocacao && (
                            <span className="flex items-center md:justify-center">
                              {t.forma_pagamento === "Boleto" && (
                                <span
                                  className={`inline-block w-2.5 h-2.5 rounded-full ${
                                    t.boleto_emitido ? "bg-blue-500" : "bg-red-500"
                                  }`}
                                  title={t.boleto_emitido ? "Boleto emitido" : "Boleto pendente"}
                                />
                              )}
                            </span>
                          )}
                          <span className={`text-xs min-w-0 ${situacao === "vencido" ? "text-red-700" : "text-gray-500"}`}>
                            <span className="block truncate">{somenteLocacao ? t.imoveis?.endereco ?? "—" : formatInscricao(t.imoveis?.inscricao) || "—"}</span>
                            <LinhaCorretores nomes={[t.parceiros_transacoes_corretor_proprietario_idToparceiros?.nome, t.parceiros_transacoes_corretor_contraparte_idToparceiros?.nome]} />
                          </span>
                          <span
                            className={`text-xs font-medium truncate ${situacao === "vencido" ? "text-red-800" : "text-gray-800"}`}
                          >
                            {proprietarios[0]?.nome ?? "—"}
                            {proprietarios.length > 1 && (
                              <span className="text-gray-400 font-normal"> +{proprietarios.length - 1}</span>
                            )}
                          </span>
                          <span className={`text-xs truncate ${situacao === "vencido" ? "text-red-700" : "text-gray-700"}`}>
                            {interessados[0]?.nome ?? "—"}
                            {interessados.length > 1 && (
                              <span className="text-gray-400 font-normal"> +{interessados.length - 1}</span>
                            )}
                          </span>
                          <span className={`text-xs whitespace-nowrap ${situacao === "vencido" ? "text-red-700" : "text-gray-500"}`}>
                            {t.data_assinatura ? (
                              formatDataCalendario(t.data_assinatura)
                            ) : (
                              <span title="Data de assinatura ainda não informada — mostrando a data do cadastro">
                                cad. {formatDataCalendario(t.data_cadastro)}
                              </span>
                            )}
                          </span>
                          {somenteLocacao && (
                            <span
                              className={`text-xs whitespace-nowrap ${situacao === "vencido" ? "text-red-700" : "text-gray-500"}`}
                            >
                              {formatDataCalendario(t.data_vencimento)}
                            </span>
                          )}
                          {somenteLocacao && (
                            <span
                              className={`text-xs whitespace-nowrap ${situacao === "vencido" ? "text-red-700" : "text-gray-500"}`}
                            >
                              {t.dia_vencimento ?? "—"}
                            </span>
                          )}
                          {somenteLocacao && (
                            <span
                              className={`text-xs whitespace-nowrap font-medium ${
                                situacao === "vencido"
                                  ? "text-red-700"
                                  : situacao === "alerta"
                                  ? "text-amber-700"
                                  : "text-gray-500 font-normal"
                              }`}
                            >
                              {situacao === "vencido"
                                ? "Vencido"
                                : situacao === "alerta"
                                ? `${diasParaVencimento(t.data_vencimento)} dia(s) — renovar/cancelar`
                                : // Mostra o que foi digitado no cadastro (ex.: 12 meses) — antes
                                // caía sempre no cálculo de "tempo restante a partir de hoje" (ver
                                // calcularPrazoRestante), que pra contrato ainda não iniciado dava
                                // um número diferente do prazo real do contrato. Só usa o cálculo
                                // como fallback pra contrato legado importado sem esse campo.
                                t.prazo_contrato_meses != null
                                ? formatarPrazoContrato(t.prazo_contrato_meses)
                                : calcularPrazoRestante(t.data_assinatura, t.prazo_contrato_meses, t.data_vencimento)}
                            </span>
                          )}
                          <span
                            className={`text-xs text-right whitespace-nowrap ${situacao === "vencido" ? "text-red-800 font-medium" : "text-gray-600"}`}
                          >
                            {formatMoeda(t.valor_transacao)}
                          </span>
                          <span>
                            <SeloHonorario resumo={resumoHonorarioPorTransacao.get(t.id)} />
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
