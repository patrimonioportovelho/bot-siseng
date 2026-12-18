"use client";

// Abertura do parceiro (Administrativo, Corretor e Corretor Estagiário) no mesmo formato da compra e venda: resumo no
// topo, abas e seções em caixas. "Editar" abre o formulário completo.
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { ParceiroForm, type ParceiroExistente } from "@/components/parceiro-form";
import { ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL } from "@/lib/parceiros/opcoes";
import { formatCpf, formatTelefone, formatPercentual, formatMoeda, formatDataCalendario } from "@/lib/format";
import type { ItemHistorico } from "@/lib/transacoes/historico";

export type AbaParceiro = "informacoes" | "comissionamento" | "atividade" | "contrato" | "historico";
export type LinhaLista = { id: string; titulo: string; detalhe: string };

const FUNCOES_COM_COMISSIONAMENTO = ["Corretor", "Corretor Estagiário"];
const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

function Campo({ label, valor }: { label: string; valor: ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2 min-w-0">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-xs text-gray-800 mt-0.5 font-medium break-words">{valor === null || valor === undefined || valor === "" ? "—" : valor}</div>
    </div>
  );
}

function Secao({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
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

function Lista({ titulo, itens, vazio }: { titulo: string; itens: LinhaLista[]; vazio: string }) {
  return (
    <Secao titulo={titulo}>
      {itens.length === 0 && <p className="text-xs text-gray-400">{vazio}</p>}
      <div className="flex flex-col gap-1.5 max-h-72 overflow-auto">
        {itens.map((i) => (
          <div key={i.id} className="text-xs text-gray-600 border-b border-gray-50 pb-1.5">
            <span className="font-medium text-gray-800">{i.titulo}</span> <span className="text-gray-400">· {i.detalhe}</span>
          </div>
        ))}
      </div>
    </Secao>
  );
}

type PropsForm = Omit<ComponentProps<typeof ParceiroForm>, "parceiro" | "comecarEditando" | "aoCancelar">;

export function ParceiroDetalhe({
  parceiro: p,
  lojaNome,
  desde,
  formProps,
  imoveis,
  clientes,
  avaliacoes,
  pagamentos,
  totalHonorarios,
  contrato,
  contratoRotulo,
  documentos,
  historico,
  abaInicial
}: {
  parceiro: ParceiroExistente;
  lojaNome: string;
  desde: string | null;
  formProps: PropsForm;
  imoveis: LinhaLista[];
  clientes: LinhaLista[];
  avaliacoes: LinhaLista[];
  pagamentos: LinhaLista[];
  totalHonorarios: number;
  // o painel do contrato de associação e os documentos gerados (renderizados no servidor)
  contrato: ReactNode;
  contratoRotulo: string;
  // documentos gerados avulsos (Documentos), mostrados na aba Atividade
  documentos: ReactNode;
  historico: ItemHistorico[];
  abaInicial: AbaParceiro | null;
}) {
  const [editando, setEditando] = useState(false);
  const [aba, setAba] = useState<AbaParceiro>(abaInicial ?? "informacoes");
  const comissionamento = FUNCOES_COM_COMISSIONAMENTO.includes(p.funcao);

  // lembra a aba em que a pessoa estava neste parceiro (só neste navegador)
  const chaveAba = `sis-aba-parceiro-${p.id}`;
  useEffect(() => {
    if (abaInicial) return;
    try {
      const salva = window.sessionStorage.getItem(chaveAba) as AbaParceiro | null;
      if (salva) setAba(salva);
    } catch {
      // sem armazenamento: fica na primeira aba
    }
  }, [chaveAba, abaInicial]);
  function escolher(a: AbaParceiro) {
    setAba(a);
    try {
      window.sessionStorage.setItem(chaveAba, a);
    } catch {
      // ignora
    }
  }

  if (editando) {
    return (
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => setEditando(false)} className="self-start text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para a visualização
        </button>
        <ParceiroForm {...formProps} parceiro={p} comecarEditando aoCancelar={() => setEditando(false)} />
      </div>
    );
  }

  const abas: { id: AbaParceiro; rotulo: string }[] = [
    { id: "informacoes", rotulo: "Informações" },
    ...(comissionamento ? [{ id: "comissionamento" as const, rotulo: "Comissionamento" }] : []),
    { id: "atividade", rotulo: "Atividade" },
    ...(comissionamento ? [{ id: "contrato" as const, rotulo: contratoRotulo }] : []),
    { id: "historico", rotulo: "Histórico" }
  ];
  const abaAtiva = abas.some((a) => a.id === aba) ? aba : "informacoes";
  const painel = (id: AbaParceiro) => (abaAtiva === id ? "flex flex-col gap-4" : "hidden");
  const pedeUniaoEstavel = p.estado_civil ? ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(p.estado_civil) : false;

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="p-5 pb-4">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-12 aspect-[4/5] rounded-lg overflow-hidden bg-gray-100 border border-gray-200 shrink-0">
                {p.foto_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.foto_url} alt={`Foto de ${p.nome}`} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <svg viewBox="0 0 24 24" fill="none" className="w-6 h-6 text-gray-300">
                      <circle cx="12" cy="8" r="3.5" stroke="currentColor" strokeWidth="1.6" />
                      <path d="M4.5 19.5c1.2-3.4 4.2-5 7.5-5s6.3 1.6 7.5 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-gray-900">{p.nome}</h2>
                  <span className="text-[11px] font-semibold text-primary bg-primary/10 rounded-full px-2.5 py-0.5">{p.funcao}</span>
                </div>
                <div className="text-xs text-gray-500 mt-0.5">{desde ? `Parceiro desde ${desde}` : "Sem data de entrada"}</div>
              </div>
            </div>
            <button type="button" onClick={() => setEditando(true)} className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold">
              Editar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 mt-4">
            <Campo label="Função" valor={p.funcao} />
            <Campo label="Status" valor={p.status_funcao} />
            <Campo label="Loja" valor={lojaNome} />
            <Campo label="Entrada" valor={p.data_entrada ? formatDataCalendario(p.data_entrada) : null} />
            <Campo label="Telefone" valor={p.telefone ? formatTelefone(p.telefone) : null} />
            <Campo label="E-mail" valor={p.email} />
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

      <div className={painel("informacoes")}>
        <Secao titulo="Identificação" subtitulo="Documentos e situação do cadastro">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
            <Campo label="Nome completo" valor={p.nome} />
            <Campo label="CPF" valor={p.cpf ? formatCpf(p.cpf) : null} />
            <Campo label="CRECI" valor={p.creci} />
            <Campo label="Identidade (RG)" valor={p.identidade} />
            <Campo label="Estado de expedição" valor={p.expedicao_estado} />
            <Campo label="Data de nascimento" valor={p.data_nascimento ? formatDataCalendario(p.data_nascimento) : null} />
            <Campo label="Estado civil" valor={p.estado_civil} />
            {pedeUniaoEstavel && <Campo label="União estável" valor={p.uniao_estavel === true ? "Sim" : p.uniao_estavel === false ? "Não" : "Não perguntado ainda"} />}
            <Campo label="Data de entrada" valor={p.data_entrada ? formatDataCalendario(p.data_entrada) : null} />
            {p.status_funcao === "Inativo" && p.data_saida && <Campo label="Data de saída" valor={formatDataCalendario(p.data_saida)} />}
          </div>
        </Secao>
        <Secao titulo="Contato" subtitulo="Telefone, e-mail e endereço">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
            <Campo label="Telefone" valor={p.telefone ? formatTelefone(p.telefone) : null} />
            <Campo label="E-mail" valor={p.email} />
            <Campo label="Empresa" valor={p.empresa} />
            <div className="md:col-span-2">
              <Campo label="Endereço" valor={p.endereco} />
            </div>
            <Campo
              label="Pasta do Drive"
              valor={
                p.link_drive ? (
                  <a href={p.link_drive} target="_blank" rel="noopener noreferrer" className="text-primary font-semibold hover:underline">
                    Abrir pasta →
                  </a>
                ) : null
              }
            />
          </div>
        </Secao>
        <Secao titulo="Dados bancários" subtitulo="Onde o parceiro recebe">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
            <Campo label="Código do banco" valor={p.codigo_banco} />
            <Campo label="Agência" valor={p.agencia} />
            <Campo label="Conta" valor={p.conta} />
            <Campo label="Tipo de conta" valor={p.tipo_conta} />
            <Campo label="Tipo de PIX" valor={p.tipo_pix} />
            <Campo label="Chave PIX" valor={p.pix} />
          </div>
        </Secao>
        <Secao titulo="Observações">
          <p className="text-xs text-gray-700 whitespace-pre-wrap">{p.obs_funcao || "—"}</p>
        </Secao>
      </div>

      {comissionamento && (
        <div className={painel("comissionamento")}>
          <Secao titulo="Comissionamento" subtitulo="Valores usados como padrão quando este parceiro entra numa transação">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-4">
              <Campo label="Fee (R$)" valor={formatMoeda(p.fee)} />
              <Campo label="% Proprietário" valor={p.porc_proprietario != null ? formatPercentual(p.porc_proprietario) : null} />
              <Campo label="% Interessado" valor={p.porc_interessado != null ? formatPercentual(p.porc_interessado) : null} />
              <Campo label="Dia do fee" valor={p.dia_fee} />
            </div>
          </Secao>
          <Lista titulo={`Honorários recebidos (${formatMoeda(totalHonorarios)})`} itens={pagamentos} vazio="Nenhum pagamento registrado." />
        </div>
      )}

      <div className={painel("atividade")}>
        <div className="grid lg:grid-cols-2 gap-4">
          <Lista titulo={`Imóveis vinculados (${imoveis.length})`} itens={imoveis} vazio="Nenhum imóvel vinculado." />
          <Lista titulo={`Clientes cadastrados (${clientes.length})`} itens={clientes} vazio="Nenhum cliente cadastrado." />
          <Lista titulo={`Aprovações de financiamento (${avaliacoes.length})`} itens={avaliacoes} vazio="Nenhuma avaliação registrada." />
          {documentos}
        </div>
      </div>

      {comissionamento && <div className={painel("contrato")}>{contrato}</div>}

      <div className={painel("historico")}>
        <Secao titulo="Histórico" subtitulo="Quem alterou o quê neste cadastro">
          {historico.length === 0 ? (
            <p className="text-xs text-gray-400">Nenhum registro ainda.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {historico.map((i) => (
                <li key={i.id} className="bg-gray-50 rounded-lg px-3 py-2">
                  <div className="flex flex-wrap justify-between gap-x-3 text-xs">
                    <span className="text-gray-800">
                      <strong>{i.quem ?? "Sistema"}</strong> · {i.acao}
                    </span>
                    <span className="text-gray-400">{quando(i.quando)}</span>
                  </div>
                  {i.detalhes.map((d) => (
                    <div key={d} className="text-[11px] text-gray-600 mt-0.5">
                      {d}
                    </div>
                  ))}
                </li>
              ))}
            </ol>
          )}
        </Secao>
      </div>
    </div>
  );
}
