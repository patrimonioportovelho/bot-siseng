"use client";

import { useEffect, useState } from "react";
import { administracaoDaLocacao } from "@/lib/contratos/modelos";
import Link from "next/link";
import { TransacaoForm, type ComissaoExtra } from "@/components/transacao-form";
import { PainelLateral } from "@/components/painel-lateral";
import { formatMoeda, formatPercentual, formatDataCalendario, formatValorEditavel, valorEditavelParaDecimal } from "@/lib/format";
import { ENCARGO_IPTU, ENCARGO_TRSD, ENCARGO_CONDOMINIO } from "@/lib/transacoes/opcoes";
import {
  calcularValorPacoteLocacao,
  calcularValorLocacaoSemEncargos,
  temAdicionalNoPacote,
  temCondominioEmbutido
} from "@/lib/transacoes/valores";

type ClienteOpcao = { id: string; nome: string; id_legado: string | null; parceiroId: string | null };
type LojaOpcao = { id: string; nome: string };
type ParceiroOpcao = {
  id: string;
  nome: string;
  funcao: string | null;
  porcProprietario: number | null;
  porcInteressado: number | null;
};
type ImovelOpcao = {
  id: string;
  id_legado: string | null;
  endereco: string | null;
  inscricao: string | null;
  parceiroId: string | null;
  proprietarios: { id: string; nome: string; parceiroId: string | null }[];
};
type AdministracaoOpcao = {
  id: string;
  id_legado: string | null;
  parceiroId: string | null;
  imovelId: string;
  imovelEndereco: string | null;
  imovelInscricao: string | null;
  clienteNome: string;
};
type CondicaoPagamento = {
  tipo: string;
  valor: string;
  forma_pagamento: string;
  parcelas: string;
  momento: string;
  data_pagamento: string;
  descricao: string;
  gera_comissao: boolean;
  porc_comissao: string;
  desconto_comissao: string;
};

type PessoaLink = { id: string; nome: string };

type TransacaoParaVisualizar = {
  id: string;
  id_legado: string | null;
  tipo: string;
  loja_id: string;
  imovel_id: string | null;
  adm_imovel_id: string | null;
  status: string | null;
  andamento: string | null;
  garantia: string | null;
  valor_caucao: unknown;
  pg_caucao: string | null;
  data_cadastro: Date;
  data_assinatura: Date | null;
  data_vencimento: Date | null;
  dia_vencimento: number | null;
  prazo_contrato_meses: number | null;
  tem_parceria: boolean;
  porc_parceria: unknown;
  parceiro_externo_id: string | null;
  corretor_proprietario_id: string | null;
  corretor_contraparte_id: string | null;
  status_honorario: string;
  valor_transacao: unknown;
  porc_honorario: unknown;
  porc_corretor_proprietario: unknown;
  porc_corretor_contraparte: unknown;
  porc_imobiliaria: unknown;
  encargos: string[];
  iptu: unknown;
  trsd: unknown;
  condominio: unknown;
  forma_pagamento: string | null;
  finalidade_locacao: string | null;
  chave: string | null;
  tem_vistoria: boolean | null;
  arquivo_vistoria_url: string | null;
  observacao: string | null;
  pasta_url: string | null;
  boleto_emitido: boolean;
  eh_administracao: boolean | null;
};

// Rótulo em cima (cinza claro), valor embaixo — mesmo padrão já usado no
// detalhe de Movimentação (app/financeiro/[id]/page.tsx) pra ficha de
// conferência somente-leitura.
function Campo({ label, valor }: { label: string; valor: React.ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2 min-w-0">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-xs text-gray-800 mt-0.5 font-medium break-words">{valor}</div>
    </div>
  );
}

function Secao({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: React.ReactNode }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="border-l-[3px] border-amber-400 pl-3 mb-4">
        <div className="text-sm font-bold text-primary">{titulo}</div>
        {subtitulo && <div className="text-xs text-gray-500">{subtitulo}</div>}
      </div>
      {children}
    </div>
  );
}

export type AbaTransacao = "informacoes" | "comissionamento" | "financeiro" | "contrato" | "historico";

function LinkNovaAba({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:underline">
      {children}
    </Link>
  );
}

// Imóvel/Administração/Cliente ficam num botão que abre o painel lateral
// (drawer) em vez de navegar pra outra aba — pedido do usuário: conferir e
// editar rápido sem sair do detalhe da transação.
function BotaoPainel({
  href,
  titulo,
  onAbrir,
  children
}: {
  href: string;
  titulo: string;
  onAbrir: (href: string, titulo: string) => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onAbrir(href, titulo)}
      className="text-primary font-semibold hover:underline text-left"
    >
      {children}
    </button>
  );
}

export function TransacaoDetalhe({
  transacao,
  lojaNome,
  endereco,
  imovelInfo,
  administracaoInfo,
  proprietarios,
  interessados,
  corretorProprietario,
  corretorContraparte,
  parceiroExterno,
  condicoesPagamento,
  comissaoExtra,
  lojas,
  clientes,
  imoveis,
  parceiros,
  administracoes,
  imoveisComAdmAtivaIds,
  interessadosIniciais,
  condicoesIniciais,
  extrasIniciais,
  dataDoContrato,
  action,
  alternarBoletoEmitidoAction,
  financeiro,
  contrato,
  contratoRotulo,
  historico,
  totalMovimentacoes,
  abaInicial
}: {
  transacao: TransacaoParaVisualizar;
  lojaNome: string;
  endereco: string;
  imovelInfo: { id: string; label: string } | null;
  administracaoInfo: { id: string; label: string } | null;
  proprietarios: PessoaLink[];
  interessados: PessoaLink[];
  corretorProprietario: string | null;
  corretorContraparte: string | null;
  parceiroExterno: string | null;
  condicoesPagamento: CondicaoPagamento[];
  comissaoExtra: { nome: string; papel: string | null; porcentagem: unknown }[];
  lojas: LojaOpcao[];
  clientes: ClienteOpcao[];
  imoveis: ImovelOpcao[];
  parceiros: ParceiroOpcao[];
  administracoes: AdministracaoOpcao[];
  imoveisComAdmAtivaIds: string[];
  interessadosIniciais: ClienteOpcao[];
  condicoesIniciais: CondicaoPagamento[];
  extrasIniciais: ComissaoExtra[];
  dataDoContrato?: boolean;
  action: (prevState: unknown, formData: FormData) => Promise<{ erro: string } | undefined | void>;
  alternarBoletoEmitidoAction: (formData: FormData) => void;
  // conteúdo das outras abas, montado na página (no servidor)
  financeiro: React.ReactNode;
  contrato: React.ReactNode;
  contratoRotulo: string;
  historico: React.ReactNode;
  totalMovimentacoes: number;
  // aba pedida pela URL (ex.: depois de gerar boletos)
  abaInicial: AbaTransacao | null;
}) {
  const [editando, setEditando] = useState(false);
  const [aba, setAba] = useState<AbaTransacao>(abaInicial ?? "informacoes");
  const [painel, setPainel] = useState<{ href: string; titulo: string } | null>(null);

  function abrirPainel(href: string, titulo: string) {
    setPainel({ href: `${href}${href.includes("?") ? "&" : "?"}embed=1`, titulo });
  }

  const t = transacao;
  const eLocacao = t.tipo === "Locação";

  // lembra a aba em que a pessoa estava nesta transação (só neste navegador)
  const chaveAba = `sis-aba-transacao-${t.id}`;
  useEffect(() => {
    if (abaInicial) {
      setAba(abaInicial);
      return;
    }
    try {
      const salva = window.sessionStorage.getItem(chaveAba) as AbaTransacao | null;
      if (salva) setAba(salva);
    } catch {
      // sem armazenamento: fica na primeira aba
    }
  }, [chaveAba, abaInicial]);
  function escolher(a: AbaTransacao) {
    setAba(a);
    try {
      window.sessionStorage.setItem(chaveAba, a);
    } catch {
      // ignora
    }
  }

  if (editando) {
    return (
      <div className="flex flex-col gap-3 mb-5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-bold text-gray-800">Editando transação</div>
          <button
            type="button"
            onClick={() => setEditando(false)}
            className="text-xs text-gray-500 hover:text-gray-800 underline"
          >
            Cancelar
          </button>
        </div>
        <TransacaoForm
          transacao={t}
          lojas={lojas}
          clientes={clientes}
          imoveis={imoveis}
          parceiros={parceiros}
          administracoes={administracoes}
          imoveisComAdmAtivaIds={imoveisComAdmAtivaIds}
          interessadosIniciais={interessadosIniciais}
          condicoesIniciais={condicoesIniciais}
          extrasIniciais={extrasIniciais}
          dataDoContrato={dataDoContrato}
          action={action}
        />
        <div className="hidden">
          {financeiro}
          {contrato}
        </div>
      </div>
    );
  }

  const honorarioTotalRS = Number(t.valor_transacao ?? 0) * (Number(t.porc_honorario ?? 0) || 0);
  const valorParceriaRS = t.tem_parceria ? honorarioTotalRS * (Number(t.porc_parceria ?? 0) || 0) : 0;
  const restanteRateioRS = honorarioTotalRS - valorParceriaRS;
  const valorCorretorProprietarioRS = restanteRateioRS * (Number(t.porc_corretor_proprietario ?? 0) || 0);
  const valorCorretorContraparteRS = restanteRateioRS * (Number(t.porc_corretor_contraparte ?? 0) || 0);
  const valorImobiliariaRS = restanteRateioRS * (Number(t.porc_imobiliaria ?? 0) || 0);

  const abas: { id: AbaTransacao; rotulo: string }[] = [
    { id: "informacoes", rotulo: "Informações" },
    { id: "comissionamento", rotulo: "Comissionamento" },
    { id: "financeiro", rotulo: totalMovimentacoes ? `Financeiro (${totalMovimentacoes})` : "Financeiro" },
    ...(contrato ? [{ id: "contrato" as const, rotulo: contratoRotulo }] : []),
    { id: "historico", rotulo: "Histórico" }
  ];
  const abaAtiva = abas.some((a) => a.id === aba) ? aba : "informacoes";
  const painelDaAba = (id: AbaTransacao) => (abaAtiva === id ? "flex flex-col gap-4" : "hidden");
  const administracao = administracaoDaLocacao({ status: t.status, eh_administracao: t.eh_administracao, adm_imovel_id: administracaoInfo?.id ?? null });
  const tipoLegivel = !eLocacao ? t.tipo : administracao === "sem" ? "Locação sem administração" : administracao === "com" ? "Locação com administração" : "Locação";

  return (
    <div className="flex flex-col gap-4">
      {/* Resumo sempre à vista + abas */}
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="p-5 pb-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-gray-900">{endereco || "Imóvel sem endereço"}</h2>
                <span className="text-[11px] font-semibold text-primary bg-primary/10 rounded-full px-2.5 py-0.5">{tipoLegivel}</span>
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                {proprietarios.length > 0 && (
                  <>
                    Proprietário{proprietarios.length > 1 ? "s" : ""}: {proprietarios.map((p) => p.nome).join(", ")}
                  </>
                )}
                {interessados.length > 0 && (
                  <>
                    {" "}
                    · Interessado{interessados.length > 1 ? "s" : ""}: {interessados.map((c) => c.nome).join(", ")}
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {eLocacao && t.forma_pagamento === "Boleto" && (
                <form action={alternarBoletoEmitidoAction}>
                  <input type="hidden" name="transacaoId" value={t.id} />
                  <button
                    type="submit"
                    className={`text-xs rounded-lg px-3 py-1.5 font-semibold border ${
                      t.boleto_emitido ? "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100" : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                    }`}
                    title="Marca se o boleto deste mês já foi gerado e enviado"
                  >
                    {t.boleto_emitido ? "● Boleto emitido" : "○ Marcar boleto emitido"}
                  </button>
                </form>
              )}
              <button type="button" onClick={() => setEditando(true)} className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold">
                Editar
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 mt-4">
            <Campo label="Id" valor={t.id_legado ?? t.id} />
            <Campo label="Status" valor={t.status || "—"} />
            <Campo label="Cadastro" valor={formatDataCalendario(t.data_cadastro)} />
            <Campo label="Assinatura" valor={t.data_assinatura ? formatDataCalendario(t.data_assinatura) : "Não informada"} />
            <Campo label={eLocacao ? "Aluguel" : "Valor da venda"} valor={formatMoeda(t.valor_transacao)} />
            <Campo label="Loja" valor={lojaNome || "—"} />
          </div>
        </div>
        <div role="tablist" className="flex gap-1 overflow-x-auto border-t border-gray-200 px-3">
          {abas.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={abaAtiva === a.id}
              onClick={() => escolher(a.id)}
              className={`text-xs whitespace-nowrap px-3 py-3 border-b-2 ${abaAtiva === a.id ? "border-primary text-primary font-semibold" : "border-transparent text-gray-500 hover:text-gray-800"}`}
            >
              {a.rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className={painelDaAba("informacoes")}>
      <Secao titulo="Identificação" subtitulo="Tipo, loja, situação e pasta">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
          <Campo label="Tipo de transação" valor={t.tipo} />
          <Campo label="Loja" valor={lojaNome || "—"} />
          <Campo label="Status" valor={t.status || "—"} />
          {!eLocacao && <Campo label="Andamento do contrato" valor={t.andamento || "—"} />}
          <Campo
            label="Pasta (link)"
            valor={t.pasta_url ? <LinkNovaAba href={t.pasta_url}>Abrir pasta →</LinkNovaAba> : "—"}
          />
        </div>
      </Secao>

      <Secao titulo="Vínculo" subtitulo="Imóvel e partes (clique para conferir sem sair da tela)">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4">
          <Campo
            label={administracaoInfo ? "Administração (status Ativo)" : "Imóvel"}
            valor={
              administracaoInfo ? (
                <BotaoPainel
                  href={`/administracoes/${administracaoInfo.id}`}
                  titulo={`Administração — ${administracaoInfo.label}`}
                  onAbrir={abrirPainel}
                >
                  {administracaoInfo.label}
                </BotaoPainel>
              ) : imovelInfo ? (
                <BotaoPainel href={`/imoveis/${imovelInfo.id}`} titulo={`Imóvel — ${imovelInfo.label}`} onAbrir={abrirPainel}>
                  {imovelInfo.label}
                </BotaoPainel>
              ) : (
                "—"
              )
            }
          />
          <Campo
            label={`Cliente Proprietário${proprietarios.length > 1 ? "s" : ""}`}
            valor={
              proprietarios.length > 0 ? (
                <span className="flex flex-wrap gap-x-1">
                  {proprietarios.map((p, i) => (
                    <span key={p.id}>
                      <BotaoPainel href={`/clientes/${p.id}`} titulo={`Cliente — ${p.nome}`} onAbrir={abrirPainel}>
                        {p.nome}
                      </BotaoPainel>
                      {i < proprietarios.length - 1 ? "," : ""}
                    </span>
                  ))}
                </span>
              ) : (
                "—"
              )
            }
          />
          <Campo
            label={`Cliente Interessado${interessados.length > 1 ? "s" : ""} (a outra parte)`}
            valor={
              interessados.length > 0 ? (
                <span className="flex flex-wrap gap-x-1">
                  {interessados.map((c, i) => (
                    <span key={c.id}>
                      <BotaoPainel href={`/clientes/${c.id}`} titulo={`Cliente — ${c.nome}`} onAbrir={abrirPainel}>
                        {c.nome}
                      </BotaoPainel>
                      {i < interessados.length - 1 ? "," : ""}
                    </span>
                  ))}
                </span>
              ) : (
                "—"
              )
            }
          />
        </div>
      </Secao>

      <Secao titulo="Datas e valor" subtitulo="Cadastro, assinatura, valor e prazos">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
          <Campo label="Data do cadastro" valor={formatDataCalendario(t.data_cadastro)} />
          <Campo
            label="Data de assinatura"
            valor={t.data_assinatura ? formatDataCalendario(t.data_assinatura) : "Ainda não informada"}
          />
          <Campo label="Valor da transação" valor={formatMoeda(t.valor_transacao)} />
          {eLocacao && <Campo label="Dia de vencimento (aluguel)" valor={t.dia_vencimento ?? "—"} />}
          {eLocacao && <Campo label="Tempo de contrato (meses)" valor={t.prazo_contrato_meses ?? "—"} />}
          {eLocacao && <Campo label="Data de vencimento (fim do contrato)" valor={formatDataCalendario(t.data_vencimento)} />}
        </div>
      </Secao>

      {eLocacao && (
        <Secao titulo="Locação" subtitulo="Finalidade, garantia, pagamento e encargos">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
            <Campo label="Finalidade da locação" valor={t.finalidade_locacao || "—"} />
            <Campo label="Garantia" valor={t.garantia || "—"} />
            <Campo label="Valor da caução" valor={t.valor_caucao != null ? formatMoeda(t.valor_caucao) : "—"} />
            <Campo label="Forma de pagamento da caução" valor={t.pg_caucao || "—"} />
            <Campo label="Forma de pagamento" valor={t.forma_pagamento || "—"} />
            <Campo
              label="Encargos"
              valor={
                t.encargos.length > 0 ? (
                  <ul className="flex flex-col gap-0.5">
                    {t.encargos.map((op) => (
                      <li key={op}>
                        {op}
                        {op === ENCARGO_IPTU && t.iptu != null && (
                          <span className="text-gray-500"> — {formatMoeda(t.iptu)}</span>
                        )}
                        {op === ENCARGO_TRSD && t.trsd != null && (
                          <span className="text-gray-500"> — {formatMoeda(t.trsd)}</span>
                        )}
                        {op === ENCARGO_CONDOMINIO && t.condominio != null && (
                          <span className="text-gray-500"> — {formatMoeda(t.condominio)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  "—"
                )
              }
            />
          </div>

          {/* Destrincha o que o "Valor da transação" realmente representa —
              pedido explícito do usuário: o aluguel puro (Valor da locação),
              já descontando o Condomínio quando ele vem embutido no valor
              digitado, e o total real que o inquilino paga todo mês através
              da imobiliária, já somando IPTU/TRSD quando cobrados junto
              (Valor de pacote) — pra quem está conferindo o cadastro não
              precisar somar/descontar isso de cabeça. Valor da transação em
              si nunca é alterado. */}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4 mt-3 pt-3 border-t border-gray-100">
            <Campo
              label="Valor da locação (aluguel)"
              valor={
                <>
                  {formatMoeda(
                    calcularValorLocacaoSemEncargos({
                      valorTransacao: t.valor_transacao,
                      iptu: t.iptu,
                      trsd: t.trsd,
                      condominio: t.condominio,
                      encargos: t.encargos
                    })
                  )}
                  {temCondominioEmbutido({ condominio: t.condominio, encargos: t.encargos }) && (
                    <span className="block text-xs text-gray-500 font-normal">já descontado o condomínio</span>
                  )}
                </>
              }
            />
            <Campo
              label="Valor de pacote (real, com IPTU/TRSD)"
              valor={
                <span className={temAdicionalNoPacote({ iptu: t.iptu, trsd: t.trsd, encargos: t.encargos }) ? "font-semibold text-gray-800" : undefined}>
                  {formatMoeda(
                    calcularValorPacoteLocacao({
                      valorTransacao: t.valor_transacao,
                      iptu: t.iptu,
                      trsd: t.trsd,
                      condominio: t.condominio,
                      encargos: t.encargos
                    })
                  )}
                </span>
              }
            />
          </div>
        </Secao>
      )}

      {!eLocacao && (
        <Secao titulo="Compra e venda" subtitulo="Entrega das chaves e condições de pagamento">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4 mb-3">
            <Campo label="Momento da entrega das chaves" valor={t.chave || "—"} />
          </div>
          {condicoesPagamento.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {condicoesPagamento.map((c, i) => (
                <div key={i} className="text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                  <span className="font-semibold text-gray-800">{c.tipo}</span> —{" "}
                  {formatValorEditavel(c.valor) || c.valor}
                  {c.forma_pagamento && <span className="text-gray-500"> · {c.forma_pagamento}</span>}
                  {c.parcelas && <span className="text-gray-500"> · {c.parcelas}x</span>}
                  {c.momento && <span className="text-gray-500"> · {c.momento}</span>}
                  {c.data_pagamento && <span className="text-gray-500"> · {c.data_pagamento}</span>}
                </div>
              ))}
            </div>
          )}
        </Secao>
      )}

      </div>

      <div className={painelDaAba("comissionamento")}>
      <Secao titulo="Comissionamento" subtitulo="Corretores, percentuais e previsão de pagamento">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
          <Campo label="Corretor do proprietário" valor={corretorProprietario || "—"} />
          <Campo label="Corretor da contraparte" valor={corretorContraparte || "—"} />
          <Campo label="Status do honorário" valor={t.status_honorario} />
          <Campo
            label="Honorário total"
            valor={`${formatPercentual(t.porc_honorario)}% — ${formatMoeda(honorarioTotalRS)}`}
          />
          {t.tem_parceria && (
            <Campo
              label="Parceria externa"
              valor={`${parceiroExterno || "—"} — ${formatPercentual(t.porc_parceria)}% — ${formatMoeda(valorParceriaRS)}`}
            />
          )}
          <Campo
            label="% corretor do proprietário"
            valor={`${formatPercentual(t.porc_corretor_proprietario)}% — ${formatMoeda(valorCorretorProprietarioRS)}`}
          />
          <Campo
            label="% corretor da contraparte"
            valor={`${formatPercentual(t.porc_corretor_contraparte)}% — ${formatMoeda(valorCorretorContraparteRS)}`}
          />
          <Campo
            label="% imobiliária"
            valor={`${formatPercentual(t.porc_imobiliaria)}% — ${formatMoeda(valorImobiliariaRS)}`}
          />
          {comissaoExtra.map((e, i) => (
            <Campo
              key={i}
              label={e.papel || "Participante extra"}
              valor={`${e.nome} — ${formatPercentual(e.porcentagem)}% — ${formatMoeda(restanteRateioRS * (Number(e.porcentagem ?? 0) || 0))}`}
            />
          ))}
        </div>

        {condicoesPagamento.some((c) => c.gera_comissao) && (
          <div className="mt-4 pt-3 border-t border-gray-100">
            <div className="text-xs font-semibold text-gray-700 mb-2">Previsão de pagamento dos honorários</div>
            <div className="flex flex-col gap-1.5">
              {condicoesPagamento
                .filter((c) => c.gera_comissao)
                .map((c, i) => {
                  const fracao = (Number(c.porc_comissao.replace(",", ".")) || 0) / 100;
                  const descontoRS = valorEditavelParaDecimal(c.desconto_comissao) ?? 0;
                  const valorFatiaRS = honorarioTotalRS * fracao - descontoRS;
                  return (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                      <span className="text-gray-700">
                        <span className="font-semibold text-gray-800">{c.tipo}</span> — {c.porc_comissao}% do honorário
                        {descontoRS > 0 && <span className="text-gray-500"> · desconto {formatMoeda(descontoRS)}</span>}
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-semibold text-gray-800">{formatMoeda(Math.max(0, valorFatiaRS))}</span>
                        {c.data_pagamento && <span className="text-gray-500">previsto {c.data_pagamento}</span>}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </Secao>

      </div>

      <div className={painelDaAba("informacoes")}>
      <Secao titulo="Vistoria" subtitulo="Se tem vistoria e o arquivo">
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4">
          <Campo label="Tem vistoria?" valor={t.tem_vistoria ? "Sim" : "Não"} />
          <Campo
            label="Arquivo da vistoria"
            valor={t.arquivo_vistoria_url ? <LinkNovaAba href={t.arquivo_vistoria_url}>Abrir arquivo →</LinkNovaAba> : "—"}
          />
        </div>
      </Secao>

      <Secao titulo="Observação" subtitulo="Anotações da transação">
        <p className="text-xs text-gray-800 whitespace-pre-wrap">{t.observacao || "—"}</p>
      </Secao>

      </div>

      <div className={painelDaAba("financeiro")}>{financeiro}</div>
      {contrato && <div className={painelDaAba("contrato")}>{contrato}</div>}
      <div className={painelDaAba("historico")}>{historico}</div>

      <PainelLateral
        aberto={painel !== null}
        href={painel?.href ?? null}
        titulo={painel?.titulo ?? ""}
        onFechar={() => setPainel(null)}
      />
    </div>
  );
}
