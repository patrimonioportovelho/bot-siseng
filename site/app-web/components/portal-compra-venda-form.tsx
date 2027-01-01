"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CHAVE_OPCOES,
  TIPO_CONDICAO_OPCOES,
  FORMA_PAGAMENTO_CONDICAO_OPCOES,
  MOMENTO_CONDICAO_OPCOES
} from "@/lib/transacoes/opcoes";
import { TIPOS_IMOVEL } from "@/lib/imoveis/opcoes";
import {
  ESTADOS_CIVIS,
  ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL,
  TIPOS_CONTA,
  TIPOS_PIX,
  TIPOS_CLIENTE,
  SEXO_OPCOES,
  CAT_PROFISSAO_OPCOES
} from "@/lib/clientes/opcoes";
import { validarCpfCnpj } from "@/lib/clientes/validacao";
import { hojeInputDate, percentualParaDecimal } from "@/lib/format";
import { buscarCep, UF_PARA_ESTADO } from "@/lib/enderecos";
import type { ImovelBuscaResultado, ClienteBuscaResultado } from "@/lib/transacoes/buscas";
import {
  gerarCompraVendaAction,
  registrarFalhaEnvioCompraVendaAction,
  prepararUploadDocumentoAction,
  buscarClientesDoCorretorAction
} from "@/app/portal/compra-venda/actions";
import { supabaseBrowser, BUCKET_DOCUMENTOS_PORTAL } from "@/lib/supabase-browser";
import { EnvioConcluido, EnvioNaoConcluido } from "@/components/portal-resultado-envio";

type CondicaoPagamento = {
  tipo: string;
  valor: string;
  forma_pagamento: string;
  parcelas: string;
  momento: string;
  data_pagamento: string;
  descricao: string;
  // Comissionamento vinculado a este pagamento — marca quando o honorário
  // (ou parte dele) é devido. porc_comissao é a fatia do honorário TOTAL
  // representada por esta condição (não do valor dela).
  gera_comissao: boolean;
  porc_comissao: string;
};

function condicaoVazia(): CondicaoPagamento {
  return {
    tipo: TIPO_CONDICAO_OPCOES[0],
    valor: "",
    forma_pagamento: "",
    parcelas: "",
    momento: "",
    data_pagamento: "",
    descricao: "",
    gera_comissao: false,
    porc_comissao: ""
  };
}

// Limite do lado do cliente pra não deixar o corretor anexar um total que
// nem cabe num email (o Gmail aceita até ~25MB por envio, já contando a
// codificação base64 dos anexos — que aumenta o tamanho em ~33% — e o corpo
// do email). 15MB de arquivo original fica com folga segura. Isso também
// precisa bater com o limite de corpo da Server Action (next.config.mjs
// experimental.serverActions.bodySizeLimit) — se um desses dois mudar, o
// outro precisa acompanhar.
const TAMANHO_MAXIMO_TOTAL = 15 * 1024 * 1024;
const TIPOS_ACEITOS = ["application/pdf", "image/"];

function tipoAceito(arquivo: File): boolean {
  return TIPOS_ACEITOS.some((t) => arquivo.type.startsWith(t));
}

function formatarTamanho(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function labelImovel(i: ImovelBuscaResultado): string {
  const idExibicao = i.id_legado ?? i.id;
  const nomesProprietarios = i.proprietarios.map((p) => p.nome).join(", ") || "sem proprietário";
  const partes = [`${idExibicao} - ${nomesProprietarios}`, i.endereco ?? null].filter(Boolean);
  return partes.join(" — ");
}

function labelCliente(c: ClienteBuscaResultado): string {
  return c.cpfCnpj ? `${c.nome} — ${c.cpfCnpj}` : c.nome;
}

// Quantos resultados mostrar no dropdown de busca quando o corretor ainda
// não digitou nada — antes ficava em 30 e, como a lista já vem ordenada
// alfabeticamente do servidor, na prática só dava pra ver clientes/imóveis
// com nome começando por A/B. 200 cobre o cadastro inteiro da imobiliária
// na grande maioria dos casos; digitando algo o filtro já reduz sozinho.
const RESULTADOS_MAXIMO = 200;

type Banco = { id: string; nome: string; codigo: string | null };
type BairroCadastrado = { cidade_id: string | null; bairro: string | null };

// Um comprador ou vendedor do formulário — ou já cadastrado (clienteId
// presente, escolhido via busca, campos travados) ou novo (digitado na
// hora, com checagem de duplicidade no servidor). Mesmo padrão do
// formulário de Administração (components/portal-administracao-form.tsx).
type PessoaLinha = {
  clienteId?: string;
  // Sempre perguntado antes do resto — Pessoa Física ou Pessoa Jurídica
  // (mesmo pente-fino da Central de Clientes, ver components/cliente-form.tsx).
  tipoCliente: string;
  nome: string;
  rg: string;
  // Preenchida junto com RG — mesmo campo do cadastro completo de PF do
  // admin (19/08/2026, padronização Gold Standard).
  expedicao: string;
  cpfCnpj: string;
  // Só perguntado quando Pessoa Física — pedido do usuário (09/08/2026,
  // "alinhamento do cadastro de cliente"): Sexo obrigatório em todo
  // formulário, não só no cadastro administrativo.
  sexo: string;
  dataNascimento: string;
  // Endereço estruturado (CEP/logradouro/número/complemento/bairro/cidade/
  // estado) vale pros dois tipos agora — PF ("Endereço") e PJ ("Sede"),
  // mesmo padrão do cadastro de Clientes do admin (19/08/2026, antes PJ
  // usava só texto livre solto em `endereco`).
  endereco: string;
  cep: string;
  rua: string;
  nPredial: string;
  complemento: string;
  bairro: string;
  estadoId: string;
  cidadeId: string;
  nomeMae: string;
  nomePai: string;
  nacionalidade: string;
  estadoCivil: string;
  // "" (não perguntado), "true" ou "false" — só perguntado/mostrado quando
  // estadoCivil é um dos que pedem (ver ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL).
  uniaoEstavel: string;
  profissao: string;
  catProfissao: string;
  tipoServidor: string;
  rendaBruta: string;
  email: string;
  telefone: string;
  // Dados bancários — mesmo cadastro completo do administrativo (ver
  // components/cliente-form.tsx), liberado aqui pro corretor já deixar o
  // cliente novo com a conta certinha desde o cadastro.
  bancoId: string;
  codigoBanco: string;
  agencia: string;
  conta: string;
  tipoConta: string;
  tipoPix: string;
  pix: string;
};

function pessoaVazia(): PessoaLinha {
  return {
    tipoCliente: "",
    nome: "",
    rg: "",
    expedicao: "",
    cpfCnpj: "",
    sexo: "",
    dataNascimento: "",
    endereco: "",
    cep: "",
    rua: "",
    nPredial: "",
    complemento: "",
    bairro: "",
    estadoId: "",
    cidadeId: "",
    nomeMae: "",
    nomePai: "",
    nacionalidade: "Brasileira",
    estadoCivil: "",
    uniaoEstavel: "",
    profissao: "",
    catProfissao: "",
    tipoServidor: "",
    rendaBruta: "",
    email: "",
    telefone: "",
    bancoId: "",
    codigoBanco: "",
    agencia: "",
    conta: "",
    tipoConta: "",
    tipoPix: "",
    pix: ""
  };
}

function pessoaDeClienteExistente(c: ClienteBuscaResultado): PessoaLinha {
  return {
    clienteId: c.id,
    tipoCliente: "",
    nome: c.nome,
    rg: "",
    expedicao: "",
    cpfCnpj: c.cpfCnpj ?? "",
    sexo: "",
    dataNascimento: "",
    endereco: "",
    cep: "",
    rua: "",
    nPredial: "",
    complemento: "",
    bairro: "",
    estadoId: "",
    cidadeId: "",
    nomeMae: "",
    nomePai: "",
    nacionalidade: "",
    estadoCivil: "",
    uniaoEstavel: "",
    profissao: "",
    catProfissao: "",
    tipoServidor: "",
    rendaBruta: "",
    email: c.email ?? "",
    telefone: c.telefone ?? "",
    bancoId: "",
    codigoBanco: "",
    agencia: "",
    conta: "",
    tipoConta: "",
    tipoPix: "",
    pix: ""
  };
}

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const LABEL = "text-xs text-gray-600 block mb-1";

// Rascunho salvo no navegador (localStorage) — pedido do corretor depois de
// perder um cadastro inteiro "do zero" (cliente+vendedor+imóvel novos) por
// causa de um erro no envio. Fica só no aparelho dele, nada sobe pro
// servidor. Documentos anexados (File) NÃO entram no rascunho — não dá pra
// serializar isso pro localStorage (e o espaço por origem é pequeno demais
// pra PDF/foto); o corretor precisa re-anexar antes de cadastrar de novo.
const RASCUNHO_KEY = "sis_rascunho_compra_venda";

type RascunhoCompraVenda = {
  salvoEm: number;
  lojaId: string;
  imovelId: string;
  buscaImovel: string;
  imovelNovo: boolean;
  tipoImovelNovo: string;
  cepNovo: string;
  ruaNovo: string;
  nPredialNovo: string;
  complementoNovo: string;
  bairroNovo: string;
  estadoIdNovo: string;
  cidadeIdNovo: string;
  matriculaNovo: string;
  inscricaoNovo: string;
  vendedores: PessoaLinha[];
  compradores: PessoaLinha[];
  compraSemGestao: boolean;
  valorTransacaoTexto: string;
  chave: string;
  condicoes: CondicaoPagamento[];
  porcHonorarioTexto: string;
  temParceria: boolean;
  parceiroExternoId: string;
  porcParceriaTexto: string;
  corretorProprietarioId: string;
  corretorContraparteId: string;
  historicoData: string;
  historicoPrazoMeses: string;
  historicoValor: string;
};

function formatarDataHoraRascunho(ms: number): string {
  return new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// Bloco reutilizado pra comprador(es) e vendedor(es) — busca+escolhe cliente
// já cadastrado (de qualquer corretor) ou cadastra um novo na hora, com os
// mesmos campos usados no cadastro de Clientes.
function BlocoPessoas({
  titulo,
  ajuda,
  pessoas,
  setPessoas,
  clientesDisponiveis,
  busca,
  setBusca,
  listaAberta,
  setListaAberta,
  bancos,
  estados,
  cidades
}: {
  titulo: string;
  ajuda: string;
  pessoas: PessoaLinha[];
  setPessoas: (fn: (atual: PessoaLinha[]) => PessoaLinha[]) => void;
  clientesDisponiveis: ClienteBuscaResultado[];
  busca: string;
  setBusca: (v: string) => void;
  listaAberta: boolean;
  setListaAberta: (v: boolean) => void;
  bancos: Banco[];
  estados: { id: string; nome: string }[];
  cidades: { id: string; nome: string; estado_id: string }[];
}) {
  const idsJaAdicionados = new Set(pessoas.map((p) => p.clienteId).filter(Boolean));

  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    const disponiveis = clientesDisponiveis.filter((c) => !idsJaAdicionados.has(c.id));
    if (!b) return disponiveis.slice(0, RESULTADOS_MAXIMO);
    return disponiveis.filter((c) => c.nome.toLowerCase().includes(b)).slice(0, RESULTADOS_MAXIMO);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca, clientesDisponiveis, pessoas]);

  function adicionarExistente(c: ClienteBuscaResultado) {
    setPessoas((atual) => [...atual, pessoaDeClienteExistente(c)]);
    setBusca("");
    setListaAberta(false);
  }

  function adicionarNovo() {
    setPessoas((atual) => [...atual, pessoaVazia()]);
  }

  function remover(index: number) {
    setPessoas((atual) => atual.filter((_, i) => i !== index));
  }

  function atualizar(index: number, campo: keyof PessoaLinha, valor: string) {
    setPessoas((atual) => atual.map((p, i) => (i === index ? { ...p, [campo]: valor } : p)));
  }

  // Código do banco vem automaticamente ao escolher o Banco — mesmo
  // comportamento do cadastro administrativo (ver components/cliente-form.tsx).
  function selecionarBanco(index: number, bancoId: string) {
    const banco = bancos.find((b) => b.id === bancoId);
    setPessoas((atual) =>
      atual.map((p, i) => (i === index ? { ...p, bancoId, codigoBanco: banco?.codigo ?? p.codigoBanco } : p))
    );
  }

  // Busca automática de CEP (ViaCEP) — mesmo comportamento do cadastro
  // administrativo (ver components/cliente-form.tsx), aplicado por linha.
  async function buscarEnderecoPorCep(index: number) {
    const cepDigitado = pessoas[index]?.cep ?? "";
    const encontrado = await buscarCep(cepDigitado);
    if (!encontrado) return;

    const nomeEstado = UF_PARA_ESTADO[encontrado.uf] ?? "";
    const estadoEncontrado = estados.find((e) => e.nome.toLowerCase() === nomeEstado.toLowerCase());
    const cidadeEncontrada = estadoEncontrado
      ? cidades.find(
          (cid) => cid.estado_id === estadoEncontrado.id && cid.nome.toLowerCase() === encontrado.localidade.toLowerCase()
        )
      : undefined;

    setPessoas((atual) =>
      atual.map((p, i) =>
        i === index
          ? {
              ...p,
              rua: encontrado.logradouro || p.rua,
              bairro: encontrado.bairro || p.bairro,
              estadoId: estadoEncontrado?.id ?? p.estadoId,
              cidadeId: cidadeEncontrada?.id ?? ""
            }
          : p
      )
    );
  }

  return (
    <div>
      {titulo && <div className="text-sm font-bold text-gray-800 mb-1">{titulo}</div>}
      {ajuda && <p className="text-[11px] text-gray-400 mb-3">{ajuda}</p>}

      {pessoas.length > 0 && (
        <div className="flex flex-col gap-3 mb-3">
          {pessoas.map((p, index) => (
            <div key={index} className="border border-gray-100 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-gray-700">
                  {p.clienteId ? "Cliente já cadastrado" : "Cliente novo"}
                </span>
                <button type="button" onClick={() => remover(index)} className="text-[11px] text-gray-400 hover:text-red-600">
                  remover
                </button>
              </div>

              {p.clienteId ? (
                <div className="text-xs text-gray-700 font-medium">
                  {p.nome}
                  {p.cpfCnpj && <span className="text-gray-400 font-normal"> — {p.cpfCnpj}</span>}
                </div>
              ) : (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  <div>
                    <label className={LABEL}>Tipo de cliente *</label>
                    <select
                      className={CAMPO}
                      value={p.tipoCliente}
                      onChange={(e) => atualizar(index, "tipoCliente", e.target.value)}
                    >
                      <option value="" disabled>
                        Selecione...
                      </option>
                      {TIPOS_CLIENTE.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL}>{p.tipoCliente === "Pessoa Jurídica" ? "Razão social *" : "Nome completo *"}</label>
                    <input className={CAMPO} value={p.nome} onChange={(e) => atualizar(index, "nome", e.target.value)} />
                  </div>
                  {p.tipoCliente !== "Pessoa Jurídica" && (
                    <>
                      <div>
                        <label className={LABEL}>RG</label>
                        <input className={CAMPO} value={p.rg} onChange={(e) => atualizar(index, "rg", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Expedição</label>
                        <input
                          className={CAMPO}
                          value={p.expedicao}
                          onChange={(e) => atualizar(index, "expedicao", e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className={LABEL}>{p.tipoCliente === "Pessoa Jurídica" ? "CNPJ *" : "CPF *"}</label>
                    <input
                      className={CAMPO}
                      inputMode="numeric" value={p.cpfCnpj}
                      onChange={(e) => atualizar(index, "cpfCnpj", e.target.value)}
                      onBlur={(e) => {
                        const erro = e.target.value ? validarCpfCnpj(e.target.value) : null;
                        if (erro) alert(erro);
                      }}
                    />
                  </div>
                  {/* Endereço estruturado (CEP/rua/número/complemento/bairro/estado/
                      cidade) vale pros dois tipos — PF ("Endereço") e PJ ("Sede"),
                      mesmo padrão do cadastro de Clientes do admin (19/08/2026). */}
                  <div>
                    <label className={LABEL}>CEP</label>
                    <input
                      className={CAMPO}
                      inputMode="numeric" value={p.cep}
                      onChange={(e) => atualizar(index, "cep", e.target.value)}
                      onBlur={() => buscarEnderecoPorCep(index)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Logradouro</label>
                    <input className={CAMPO} value={p.rua} onChange={(e) => atualizar(index, "rua", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL}>Número predial</label>
                    <input
                      className={CAMPO}
                      value={p.nPredial}
                      onChange={(e) => atualizar(index, "nPredial", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Complemento</label>
                    <input
                      className={CAMPO}
                      value={p.complemento}
                      onChange={(e) => atualizar(index, "complemento", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Bairro</label>
                    <input className={CAMPO} value={p.bairro} onChange={(e) => atualizar(index, "bairro", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL}>Estado</label>
                    <select
                      className={CAMPO}
                      value={p.estadoId}
                      onChange={(e) => {
                        atualizar(index, "estadoId", e.target.value);
                        atualizar(index, "cidadeId", "");
                      }}
                    >
                      <option value="">—</option>
                      {estados.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={LABEL}>Cidade</label>
                    <select className={CAMPO} value={p.cidadeId} onChange={(e) => atualizar(index, "cidadeId", e.target.value)}>
                      <option value="">—</option>
                      {cidades
                        .filter((c) => c.estado_id === p.estadoId)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                    </select>
                  </div>
                  {p.tipoCliente !== "Pessoa Jurídica" && (
                    <>
                      <div>
                        <label className={LABEL}>Sexo *</label>
                        <select className={CAMPO} value={p.sexo} onChange={(e) => atualizar(index, "sexo", e.target.value)}>
                          <option value="">Selecione...</option>
                          {SEXO_OPCOES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL}>Data de nascimento</label>
                        <input
                          type="date"
                          className={CAMPO}
                          value={p.dataNascimento}
                          onChange={(e) => atualizar(index, "dataNascimento", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Nome da mãe</label>
                        <input className={CAMPO} value={p.nomeMae} onChange={(e) => atualizar(index, "nomeMae", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Nome do pai</label>
                        <input className={CAMPO} value={p.nomePai} onChange={(e) => atualizar(index, "nomePai", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Nacionalidade</label>
                        <input
                          className={CAMPO}
                          value={p.nacionalidade}
                          onChange={(e) => atualizar(index, "nacionalidade", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Estado civil</label>
                        <select
                          className={CAMPO}
                          value={p.estadoCivil}
                          onChange={(e) => {
                            atualizar(index, "estadoCivil", e.target.value);
                            if (!ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(e.target.value)) atualizar(index, "uniaoEstavel", "");
                          }}
                        >
                          <option value="">—</option>
                          {ESTADOS_CIVIS.map((op) => (
                            <option key={op} value={op}>
                              {op}
                            </option>
                          ))}
                        </select>
                      </div>
                      {ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(p.estadoCivil) && (
                        <div>
                          <label className={LABEL}>Convive em união estável?</label>
                          <select
                            className={CAMPO}
                            value={p.uniaoEstavel}
                            onChange={(e) => atualizar(index, "uniaoEstavel", e.target.value)}
                          >
                            <option value="">Não perguntado ainda</option>
                            <option value="false">Não</option>
                            <option value="true">Sim</option>
                          </select>
                        </div>
                      )}
                      <div>
                        <label className={LABEL}>Profissão</label>
                        <input
                          className={CAMPO}
                          value={p.profissao}
                          onChange={(e) => atualizar(index, "profissao", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Categoria de profissão</label>
                        <select
                          className={CAMPO}
                          value={p.catProfissao}
                          onChange={(e) => atualizar(index, "catProfissao", e.target.value)}
                        >
                          <option value="">—</option>
                          {CAT_PROFISSAO_OPCOES.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={LABEL}>Tipo de servidor</label>
                        <input
                          className={CAMPO}
                          value={p.tipoServidor}
                          onChange={(e) => atualizar(index, "tipoServidor", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Renda bruta (R$)</label>
                        <input
                          className={CAMPO}
                          placeholder="2.500,00"
                          inputMode="decimal" value={p.rendaBruta}
                          onChange={(e) => atualizar(index, "rendaBruta", e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className={LABEL}>Email</label>
                    <input className={CAMPO} value={p.email} onChange={(e) => atualizar(index, "email", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL}>Telefone *</label>
                    <input className={CAMPO} inputMode="tel" value={p.telefone} onChange={(e) => atualizar(index, "telefone", e.target.value)} />
                  </div>
                </div>
              )}

              {!p.clienteId && (
                <div className="mt-3 pt-3 border-t border-gray-100">
                  <div className="text-[11px] font-semibold text-gray-500 mb-2">Dados bancários</div>
                  <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                    <div>
                      <label className={LABEL}>Banco</label>
                      <select className={CAMPO} value={p.bancoId} onChange={(e) => selecionarBanco(index, e.target.value)}>
                        <option value="">—</option>
                        {bancos.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.nome}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>Código do banco</label>
                      <input
                        className={CAMPO}
                        value={p.codigoBanco}
                        onChange={(e) => atualizar(index, "codigoBanco", e.target.value)}
                        placeholder="Preenchido ao escolher o banco"
                      />
                    </div>
                    <div>
                      <label className={LABEL}>Agência</label>
                      <input className={CAMPO} value={p.agencia} onChange={(e) => atualizar(index, "agencia", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL}>Conta</label>
                      <input className={CAMPO} value={p.conta} onChange={(e) => atualizar(index, "conta", e.target.value)} />
                    </div>
                    <div>
                      <label className={LABEL}>Tipo de conta</label>
                      <select className={CAMPO} value={p.tipoConta} onChange={(e) => atualizar(index, "tipoConta", e.target.value)}>
                        <option value="">—</option>
                        {TIPOS_CONTA.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL}>Tipo de PIX</label>
                      <select className={CAMPO} value={p.tipoPix} onChange={(e) => atualizar(index, "tipoPix", e.target.value)}>
                        <option value="">—</option>
                        {TIPOS_PIX.map((op) => (
                          <option key={op} value={op}>
                            {op}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-2">
                      <label className={LABEL}>Chave PIX</label>
                      <input className={CAMPO} value={p.pix} onChange={(e) => atualizar(index, "pix", e.target.value)} />
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="relative">
        <label className={LABEL}>+ Adicionar cliente já cadastrado — digite para buscar...</label>
        <input
          className={CAMPO}
          placeholder="Nome do cliente..."
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setListaAberta(true);
          }}
          onFocus={() => setListaAberta(true)}
          onBlur={() => setTimeout(() => setListaAberta(false), 150)}
        />
        {listaAberta && (
          <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg max-h-48 overflow-auto shadow-lg">
            {filtrados.length === 0 && <p className="text-xs text-gray-400 p-3">Nenhum cliente encontrado.</p>}
            {filtrados.map((c) => (
              <button
                key={c.id}
                type="button"
                onMouseDown={() => adicionarExistente(c)}
                className="block w-full text-left text-xs px-3 py-2 border-b border-gray-50 last:border-0 hover:bg-gray-50 text-gray-700"
              >
                {labelCliente(c)}
              </button>
            ))}
          </div>
        )}
      </div>

      <button type="button" onClick={adicionarNovo} className="text-xs text-primary font-semibold mt-3 hover:opacity-80">
        + Cadastrar cliente novo
      </button>
    </div>
  );
}

export function PortalCompraVendaForm({
  corretorLogadoId,
  lojas,
  corretores,
  parceirosTodos,
  imoveis,
  clientes,
  estados,
  cidades,
  bancos,
  bairrosCadastrados
}: {
  corretorLogadoId: string;
  lojas: { id: string; nome: string }[];
  corretores: { id: string; nome: string }[];
  parceirosTodos: { id: string; nome: string }[];
  imoveis: ImovelBuscaResultado[];
  clientes: ClienteBuscaResultado[];
  estados: { id: string; nome: string }[];
  cidades: { id: string; nome: string; estado_id: string }[];
  bancos: Banco[];
  bairrosCadastrados: BairroCadastrado[];
}) {
  const [lojaId, setLojaId] = useState("");

  const [imovelId, setImovelId] = useState("");
  const [buscaImovel, setBuscaImovel] = useState("");
  const [listaImovelAberta, setListaImovelAberta] = useState(false);

  // Imóvel novo — usado quando o imóvel ainda não existe no sistema (venda
  // direta captada e vendida na mesma hora, sem passar por Gestão antes).
  const [imovelNovo, setImovelNovo] = useState(false);
  const [tipoImovelNovo, setTipoImovelNovo] = useState("");
  const [cepNovo, setCepNovo] = useState("");
  const [ruaNovo, setRuaNovo] = useState("");
  const [nPredialNovo, setNPredialNovo] = useState("");
  const [complementoNovo, setComplementoNovo] = useState("");
  const [bairroNovo, setBairroNovo] = useState("");
  const [estadoIdNovo, setEstadoIdNovo] = useState("");
  const [cidadeIdNovo, setCidadeIdNovo] = useState("");
  const [matriculaNovo, setMatriculaNovo] = useState("");
  const [inscricaoNovo, setInscricaoNovo] = useState("");
  const [vendedores, setVendedores] = useState<PessoaLinha[]>([]);
  const [buscaVendedor, setBuscaVendedor] = useState("");
  const [listaVendedorAberta, setListaVendedorAberta] = useState(false);

  const [compradores, setCompradores] = useState<PessoaLinha[]>([]);
  const [buscaComprador, setBuscaComprador] = useState("");
  const [listaCompradorAberta, setListaCompradorAberta] = useState(false);

  const [compraSemGestao, setCompraSemGestao] = useState(false);
  // Data do cadastro: só exibida (o servidor grava o dia de verdade). A data de
  // assinatura não existe aqui: só o administrativo informa, depois da assinatura.
  const dataCadastroTexto = hojeInputDate().split("-").reverse().join("/");

  const [valorTransacaoTexto, setValorTransacaoTexto] = useState("");
  const [chave, setChave] = useState("");

  const [condicoes, setCondicoes] = useState<CondicaoPagamento[]>([]);
  const [novaCondicao, setNovaCondicao] = useState<CondicaoPagamento>(condicaoVazia());

  const [porcHonorarioTexto, setPorcHonorarioTexto] = useState("");
  const [temParceria, setTemParceria] = useState(false);
  const [parceiroExternoId, setParceiroExternoId] = useState("");
  const [porcParceriaTexto, setPorcParceriaTexto] = useState("");

  const [corretorProprietarioId, setCorretorProprietarioId] = useState(corretorLogadoId);
  // Corretor do comprador — pedido do usuário em 06/08/2026: quem cadastra
  // é sempre o corretor do vendedor, mas o comprador pode ser cliente de OUTRO
  // corretor da equipe. Começa no próprio corretor logado (caso mais comum,
  // "sou eu dos dois lados") já com a lista dele disponível sem precisar de
  // busca extra no servidor; ao trocar pra outro corretor, busca só os
  // clientes DELE (ver useEffect abaixo). O mesmo estado alimenta o campo
  // "Corretor do comprador" da seção de Comissionamento — não tem duplicidade.
  const [corretorContraparteId, setCorretorContraparteId] = useState(corretorLogadoId);
  const [clientesDoCorretorComprador, setClientesDoCorretorComprador] = useState<ClienteBuscaResultado[] | null>(null);
  const [carregandoClientesComprador, setCarregandoClientesComprador] = useState(false);

  const [historicoData, setHistoricoData] = useState("");
  const [historicoPrazoMeses, setHistoricoPrazoMeses] = useState("");
  const [historicoValor, setHistoricoValor] = useState("");

  const [documentos, setDocumentos] = useState<File[]>([]);
  const [erroAnexo, setErroAnexo] = useState("");

  const [enviando, setEnviando] = useState(false);
  const [etapaEnvio, setEtapaEnvio] = useState("");
  const [resultado, setResultado] = useState<
    { ok: true; idLegado: string | null; incompleto?: boolean } | { ok: false; erro: string; incerto?: boolean } | null
  >(null);

  const [rascunhoEncontrado, setRascunhoEncontrado] = useState<RascunhoCompraVenda | null>(null);
  const [rascunhoSalvoAgora, setRascunhoSalvoAgora] = useState(false);

  const imovelSelecionado = useMemo(() => imoveis.find((i) => i.id === imovelId) ?? null, [imoveis, imovelId]);
  const gestaoEncontrada = imovelSelecionado?.gestaoId ?? null;
  // Imóvel novo nunca tem Gestão cadastrada ainda (é a primeira vez que
  // entra no sistema) — segue a mesma régua de "nenhuma gestão encontrada".
  const mostrarHistoricoGestao = (Boolean(imovelSelecionado) || imovelNovo) && !gestaoEncontrada && !compraSemGestao;

  const cidadesDoEstadoNovo = useMemo(() => cidades.filter((c) => c.estado_id === estadoIdNovo), [cidades, estadoIdNovo]);

  // Sugestão de bairro por cidade (estilo EnumList do AppSheet) — a mesma
  // lista sincronizada usada em todos os cadastros de imóvel do sistema (ver
  // components/imovel-form.tsx), pra manter o nome do bairro consistente
  // entre o admin e o portal do corretor.
  const bairrosDaCidadeNovo = useMemo(() => {
    const set = new Set(
      bairrosCadastrados
        .filter((b) => b.cidade_id === cidadeIdNovo && b.bairro && b.bairro.trim())
        .map((b) => b.bairro!.trim())
    );
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [bairrosCadastrados, cidadeIdNovo]);

  // Busca automática de CEP (ViaCEP) pro imóvel novo — mesmo comportamento
  // já usado nas linhas de vendedor/comprador (BlocoPessoas acima).
  async function buscarEnderecoImovelNovoPorCep() {
    const encontrado = await buscarCep(cepNovo);
    if (!encontrado) return;

    const nomeEstado = UF_PARA_ESTADO[encontrado.uf] ?? "";
    const estadoEncontrado = estados.find((e) => e.nome.toLowerCase() === nomeEstado.toLowerCase());
    const cidadeEncontrada = estadoEncontrado
      ? cidades.find(
          (cid) => cid.estado_id === estadoEncontrado.id && cid.nome.toLowerCase() === encontrado.localidade.toLowerCase()
        )
      : undefined;

    setRuaNovo(encontrado.logradouro || ruaNovo);
    setBairroNovo(encontrado.bairro || bairroNovo);
    setEstadoIdNovo(estadoEncontrado?.id ?? estadoIdNovo);
    setCidadeIdNovo(cidadeEncontrada?.id ?? "");
  }

  const imoveisFiltrados = useMemo(() => {
    const b = buscaImovel.trim().toLowerCase();
    if (!b) return imoveis.slice(0, RESULTADOS_MAXIMO);
    return imoveis
      .filter(
        (i) =>
          (i.id_legado ?? "").toLowerCase().includes(b) ||
          i.proprietarios.some((p) => p.nome.toLowerCase().includes(b)) ||
          (i.endereco ?? "").toLowerCase().includes(b) ||
          (i.inscricao ?? "").toLowerCase().includes(b)
      )
      .slice(0, RESULTADOS_MAXIMO);
  }, [buscaImovel, imoveis]);

  // Busca os clientes do corretor do comprador escolhido — só precisa ir ao
  // servidor quando NÃO é o próprio corretor logado (esse já vem completo no
  // prop `clientes` desde o carregamento da página, filtrado localmente
  // abaixo). Troca de corretor cancela a busca anterior se ainda estiver em
  // andamento, pra não sobrescrever com uma resposta desatualizada.
  useEffect(() => {
    if (!corretorContraparteId || corretorContraparteId === corretorLogadoId) {
      setClientesDoCorretorComprador(null);
      return;
    }
    let cancelado = false;
    setCarregandoClientesComprador(true);
    buscarClientesDoCorretorAction(corretorContraparteId)
      .then((lista) => {
        if (!cancelado) setClientesDoCorretorComprador(lista);
      })
      .finally(() => {
        if (!cancelado) setCarregandoClientesComprador(false);
      });
    return () => {
      cancelado = true;
    };
  }, [corretorContraparteId, corretorLogadoId]);

  const clientesParaComprador = useMemo(() => {
    if (clientesDoCorretorComprador) return clientesDoCorretorComprador;
    return clientes.filter((c) => c.parceiroId === corretorContraparteId);
  }, [clientes, clientesDoCorretorComprador, corretorContraparteId]);

  // Ao montar, só AVISA que existe um rascunho salvo — não aplica sozinho
  // (evita sobrescrever o que o corretor já tiver preenchido nesta mesma
  // visita, e evita descompasso de hidratação do Next, já que localStorage
  // só existe no navegador).
  useEffect(() => {
    try {
      const bruto = window.localStorage.getItem(RASCUNHO_KEY);
      if (bruto) setRascunhoEncontrado(JSON.parse(bruto));
    } catch {
      // rascunho corrompido ou localStorage indisponível — ignora
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function montarRascunho(): RascunhoCompraVenda {
    return {
      salvoEm: Date.now(),
      lojaId,
      imovelId,
      buscaImovel,
      imovelNovo,
      tipoImovelNovo,
      cepNovo,
      ruaNovo,
      nPredialNovo,
      complementoNovo,
      bairroNovo,
      estadoIdNovo,
      cidadeIdNovo,
      matriculaNovo,
      inscricaoNovo,
      vendedores,
      compradores,
      compraSemGestao,
      valorTransacaoTexto,
      chave,
      condicoes,
      porcHonorarioTexto,
      temParceria,
      parceiroExternoId,
      porcParceriaTexto,
      corretorProprietarioId,
      corretorContraparteId,
      historicoData,
      historicoPrazoMeses,
      historicoValor
    };
  }

  // Salva sozinho a cada mudança relevante — o botão "Salvar rascunho"
  // abaixo só dá a confirmação visual pro corretor, o auto-save já cobre o
  // esquecimento de clicar nele.
  useEffect(() => {
    if (resultado?.ok) return;
    const temAlgumDado =
      lojaId.length > 0 ||
      imovelId.length > 0 ||
      imovelNovo ||
      compradores.length > 0 ||
      vendedores.length > 0 ||
      valorTransacaoTexto.length > 0;
    if (!temAlgumDado) return;
    try {
      window.localStorage.setItem(RASCUNHO_KEY, JSON.stringify(montarRascunho()));
    } catch {
      // localStorage cheio ou indisponível — não trava o formulário por isso
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    lojaId,
    imovelId,
    buscaImovel,
    imovelNovo,
    tipoImovelNovo,
    cepNovo,
    ruaNovo,
    nPredialNovo,
    complementoNovo,
    bairroNovo,
    estadoIdNovo,
    cidadeIdNovo,
    matriculaNovo,
    inscricaoNovo,
    vendedores,
    compradores,
    compraSemGestao,
    valorTransacaoTexto,
    chave,
    condicoes,
    porcHonorarioTexto,
    temParceria,
    parceiroExternoId,
    porcParceriaTexto,
    corretorProprietarioId,
    corretorContraparteId,
    historicoData,
    historicoPrazoMeses,
    historicoValor
  ]);

  useEffect(() => {
    if (resultado?.ok) window.scrollTo({ top: 0, behavior: "smooth" });
  }, [resultado]);

  function restaurarRascunho() {
    const r = rascunhoEncontrado;
    if (!r) return;
    setLojaId(r.lojaId);
    setImovelId(r.imovelId);
    setBuscaImovel(r.buscaImovel);
    setImovelNovo(r.imovelNovo);
    setTipoImovelNovo(r.tipoImovelNovo);
    setCepNovo(r.cepNovo ?? "");
    setRuaNovo(r.ruaNovo);
    setNPredialNovo(r.nPredialNovo);
    setComplementoNovo(r.complementoNovo);
    setBairroNovo(r.bairroNovo);
    setEstadoIdNovo(r.estadoIdNovo);
    setCidadeIdNovo(r.cidadeIdNovo);
    setMatriculaNovo(r.matriculaNovo);
    setInscricaoNovo(r.inscricaoNovo);
    setVendedores(r.vendedores);
    setCompradores(r.compradores);
    setCompraSemGestao(r.compraSemGestao);
    setValorTransacaoTexto(r.valorTransacaoTexto);
    setChave(r.chave);
    setCondicoes(r.condicoes);
    setPorcHonorarioTexto(r.porcHonorarioTexto);
    setTemParceria(r.temParceria);
    setParceiroExternoId(r.parceiroExternoId);
    setPorcParceriaTexto(r.porcParceriaTexto);
    setCorretorProprietarioId(r.corretorProprietarioId);
    setCorretorContraparteId(r.corretorContraparteId);
    setHistoricoData(r.historicoData);
    setHistoricoPrazoMeses(r.historicoPrazoMeses);
    setHistoricoValor(r.historicoValor);
    setRascunhoEncontrado(null);
  }

  function descartarRascunho() {
    try {
      window.localStorage.removeItem(RASCUNHO_KEY);
    } catch {
      // ignora
    }
    setRascunhoEncontrado(null);
  }

  function salvarRascunhoManual() {
    try {
      window.localStorage.setItem(RASCUNHO_KEY, JSON.stringify(montarRascunho()));
      setRascunhoSalvoAgora(true);
      setTimeout(() => setRascunhoSalvoAgora(false), 2500);
    } catch {
      // ignora
    }
  }

  // Ao escolher um imóvel já cadastrado, o(s) vendedor(es) vem pré-preenchido
  // com o(s) proprietário(s) já vinculado(s) a ele (imoveis_proprietarios) —
  // o corretor pode editar essa lista (remover, adicionar cônjuge, ou
  // completar quando o imóvel não tinha proprietário nenhum cadastrado ainda).
  // Antes disso o cadastro travava com "imóvel sem proprietário" sem dar
  // nenhum jeito de corrigir ali mesmo.
  function selecionarImovel(i: ImovelBuscaResultado) {
    setImovelId(i.id);
    setBuscaImovel(labelImovel(i));
    setListaImovelAberta(false);
    if (i.parceiroId) setCorretorProprietarioId(i.parceiroId);
    setVendedores(i.proprietarios.map((p) => ({ ...pessoaVazia(), clienteId: p.id, nome: p.nome })));
  }

  function ativarImovelNovo() {
    setImovelId("");
    setBuscaImovel("");
    setImovelNovo(true);
  }

  function cancelarImovelNovo() {
    setImovelNovo(false);
    setTipoImovelNovo("");
    setRuaNovo("");
    setNPredialNovo("");
    setComplementoNovo("");
    setBairroNovo("");
    setEstadoIdNovo("");
    setCidadeIdNovo("");
    setMatriculaNovo("");
    setInscricaoNovo("");
  }

  function adicionarCondicao() {
    if (!novaCondicao.valor.trim()) return;
    setCondicoes((atual) => [...atual, novaCondicao]);
    setNovaCondicao(condicaoVazia());
  }

  function removerCondicao(indice: number) {
    setCondicoes((atual) => atual.filter((_, i) => i !== indice));
  }

  // Marca/desmarca uma condição já lançada como "honorário pago aqui" — ao
  // marcar, sugere um % igual entre as condições já marcadas (editável
  // depois); ao desmarcar, some 1) marcada e some com nada.
  function alternarComissaoCondicao(indice: number) {
    setCondicoes((atual) => {
      const marcadasAntes = atual.filter((c) => c.gera_comissao).length;
      const vaiMarcar = !atual[indice].gera_comissao;
      const marcadasDepois = vaiMarcar ? marcadasAntes + 1 : Math.max(0, marcadasAntes - 1);
      const sugestao = marcadasDepois > 0 ? (100 / marcadasDepois).toFixed(2) : "";
      return atual.map((c, i) => {
        if (i === indice) return { ...c, gera_comissao: vaiMarcar, porc_comissao: vaiMarcar ? sugestao : "" };
        if (c.gera_comissao && vaiMarcar) return { ...c, porc_comissao: sugestao };
        return c;
      });
    });
  }

  function definirPorcComissaoCondicao(indice: number, valor: string) {
    setCondicoes((atual) => atual.map((c, i) => (i === indice ? { ...c, porc_comissao: valor } : c)));
  }

  const somaPorcComissaoCondicoes = useMemo(
    () => condicoes.reduce((acc, c) => acc + (c.gera_comissao ? Number(c.porc_comissao.replace(",", ".")) || 0 : 0), 0),
    [condicoes]
  );

  function adicionarDocumentos(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    setErroAnexo("");

    const novos = Array.from(lista);
    const invalido = novos.find((f) => !tipoAceito(f));
    if (invalido) {
      setErroAnexo(`"${invalido.name}" não é PDF nem imagem — só esses dois tipos são aceitos.`);
      return;
    }

    const totalAtual = documentos.reduce((acc, f) => acc + f.size, 0);
    const totalNovo = novos.reduce((acc, f) => acc + f.size, 0);
    if (totalAtual + totalNovo > TAMANHO_MAXIMO_TOTAL) {
      setErroAnexo(`O total dos anexos passaria de ${formatarTamanho(TAMANHO_MAXIMO_TOTAL)} — junte menos arquivos de uma vez ou reduza o tamanho.`);
      return;
    }

    setDocumentos((atual) => [...atual, ...novos]);
  }

  function removerDocumento(indice: number) {
    setDocumentos((atual) => atual.filter((_, i) => i !== indice));
  }

  const tamanhoTotalDocumentos = documentos.reduce((acc, f) => acc + f.size, 0);

  async function handleGerar() {
    setEnviando(true);
    setEtapaEnvio("");
    setResultado(null);
    // a partir daqui o pedido de cadastro já saiu: se a conexão cair, pode ter cadastrado
    let pediuCadastro = false;
    try {
      // Documentos sobem direto pro Supabase Storage ANTES de qualquer
      // coisa — nunca passam pela Server Action de cadastro. A Vercel tem
      // um limite FIXO de 4,5MB por requisição de função (não dá pra
      // configurar, é da plataforma), e um PDF escaneado ou foto de
      // celular estoura isso fácil. Foi exatamente isso que causava "An
      // unexpected response was received from the server." sem mais
      // explicação nenhuma.
      const documentosEnviados: { caminho: string; nomeOriginal: string }[] = [];
      for (let i = 0; i < documentos.length; i++) {
        const arquivo = documentos[i];
        setEtapaEnvio(`Enviando documento ${i + 1} de ${documentos.length}...`);
        const preparo = await prepararUploadDocumentoAction(arquivo.name);
        if (!preparo.ok) {
          throw new Error(`Falha ao preparar envio de "${arquivo.name}": ${preparo.erro}`);
        }
        const { error: erroUpload } = await supabaseBrowser()
          .storage.from(BUCKET_DOCUMENTOS_PORTAL)
          .uploadToSignedUrl(preparo.caminho, preparo.token, arquivo, { contentType: arquivo.type });
        if (erroUpload) {
          throw new Error(`Falha ao enviar "${arquivo.name}": ${erroUpload.message}`);
        }
        documentosEnviados.push({ caminho: preparo.caminho, nomeOriginal: arquivo.name });
      }
      setEtapaEnvio("Cadastrando...");

      const formData = new FormData();
      formData.set("loja_id", lojaId);
      formData.set("imovel_id", imovelNovo ? "" : imovelId);
      formData.set("compra_sem_gestao", compraSemGestao ? "on" : "");
      formData.set("compradoresJson", JSON.stringify(compradores));
      formData.set("vendedoresJson", JSON.stringify(vendedores));
      if (imovelNovo) {
        formData.set("tipo_imovel", tipoImovelNovo);
        formData.set("cep", cepNovo);
        formData.set("rua", ruaNovo);
        formData.set("n_predial", nPredialNovo);
        formData.set("complemento", complementoNovo);
        formData.set("bairro", bairroNovo);
        formData.set("estado_id", estadoIdNovo);
        formData.set("cidade_id", cidadeIdNovo);
        formData.set("matricula", matriculaNovo);
        formData.set("inscricao", inscricaoNovo);
      }
      formData.set("valor_transacao", valorTransacaoTexto);
      formData.set("chave", chave);
      formData.set("condicoes_pagamento_json", JSON.stringify(condicoes));
      formData.set("porc_honorario", porcHonorarioTexto);
      formData.set("tem_parceria", temParceria ? "on" : "");
      formData.set("parceiro_externo_id", parceiroExternoId);
      formData.set("porc_parceria", porcParceriaTexto);
      formData.set("corretor_proprietario_id", corretorProprietarioId);
      formData.set("corretor_contraparte_id", corretorContraparteId);
      if (mostrarHistoricoGestao) {
        formData.set("historico_gestao_data_assinatura", historicoData);
        formData.set("historico_gestao_prazo_meses", historicoPrazoMeses);
        formData.set("historico_gestao_valor", historicoValor);
      }
      formData.set("documentosJson", JSON.stringify(documentosEnviados));

      pediuCadastro = true;
      const r = await gerarCompraVendaAction(formData);
      setResultado(r);
      if (r.ok) {
        // Cadastrou com sucesso — o rascunho não serve mais pra nada,
        // limpa pra não confundir numa visita futura.
        try {
          window.localStorage.removeItem(RASCUNHO_KEY);
        } catch {
          // ignora
        }
      }
    } catch (erro) {
      // Sem isso, qualquer erro que escape do try acima (ex.: a função no
      // servidor cair por timeout, erro de rede, ou qualquer exceção que
      // não vire um retorno { ok: false }) simplesmente desaparecia — a
      // tela ficava parada sem avisar nada. Isso é o que estava acontecendo
      // no cadastro "tudo do zero" (cliente + vendedor + imóvel novos).
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      setResultado({ ok: false, erro: mensagem, incerto: pediuCadastro });
      void registrarFalhaEnvioCompraVendaAction(`${pediuCadastro ? "Depois de pedir o cadastro" : "Antes do cadastro"}: ${mensagem}`).catch(() => undefined);
    } finally {
      setEnviando(false);
      setEtapaEnvio("");
    }
  }

  // Tipo de cliente, Nome, CPF/CNPJ, Sexo (PF) e Telefone obrigatórios em
  // todo cliente novo digitado aqui (comprador ou vendedor) — pedido do
  // usuário (09/08/2026, "alinhamento do cadastro de cliente"). Ver mesmo
  // comentário em components/portal-gestao-form.tsx.
  function erroPessoaObrigatoria(pessoas: PessoaLinha[]): string | null {
    for (const p of pessoas) {
      if (p.clienteId) continue;
      if (!p.nome.trim()) continue;
      if (!p.tipoCliente) return "Selecione o tipo de cliente (Pessoa Física/Jurídica) de todos os clientes.";
      if (!p.cpfCnpj.trim()) return `Informe o ${p.tipoCliente === "Pessoa Jurídica" ? "CNPJ" : "CPF"} de ${p.nome}.`;
      if (p.tipoCliente !== "Pessoa Jurídica" && !p.sexo) return `Informe o sexo de ${p.nome}.`;
      if (!p.telefone.trim()) return `Informe o telefone de ${p.nome}.`;
    }
    return null;
  }
  const erroCadastroCliente = useMemo(
    () => erroPessoaObrigatoria(vendedores) ?? erroPessoaObrigatoria(compradores),
    [vendedores, compradores]
  );

  const podeGerar =
    lojaId.length > 0 &&
    (imovelNovo ? tipoImovelNovo.length > 0 && ruaNovo.trim().length > 0 : imovelId.length > 0) &&
    vendedores.length > 0 &&
    compradores.length > 0 &&
    !erroCadastroCliente &&
    valorTransacaoTexto.trim().length > 0 &&
    (percentualParaDecimal(porcHonorarioTexto) ?? 0) > 0 &&
    (percentualParaDecimal(porcHonorarioTexto) ?? 0) <= 1;

  // enviado: o formulário sai da tela, para ninguém enviar a mesma venda duas vezes
  if (resultado?.ok) {
    return (
      <EnvioConcluido
        titulo={`Venda cadastrada${resultado.idLegado ? ` — ${resultado.idLegado}` : ""}`}
        incompleto={resultado.incompleto}
        voltarHref="/portal/compra-venda"
        voltarRotulo="Voltar para Compra e Venda"
        novoRotulo="Cadastrar outra venda"
      />
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {rascunhoEncontrado && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="text-xs text-amber-800">
            Encontramos um rascunho salvo neste navegador em{" "}
            <strong>{formatarDataHoraRascunho(rascunhoEncontrado.salvoEm)}</strong>. Quer continuar de onde parou?
            {" "}(anexos de documento não ficam salvos — se tinha algum, precisa adicionar de novo).
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={restaurarRascunho}
              className="text-xs bg-amber-600 text-white rounded-lg px-3 py-1.5 font-semibold hover:opacity-90"
            >
              Restaurar rascunho
            </button>
            <button type="button" onClick={descartarRascunho} className="text-xs text-amber-700 hover:text-amber-900">
              descartar
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">1. Identificação</div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          <div>
            <label className={LABEL}>Loja</label>
            <select className={CAMPO} value={lojaId} onChange={(e) => setLojaId(e.target.value)}>
              <option value="" disabled>
                Selecione...
              </option>
              {lojas.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Status</label>
            <input className={CAMPO + " bg-gray-50 text-gray-500"} readOnly value="Elaboração do Contrato de Compra e Venda" />
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">2. Imóvel</div>
        <p className="text-[11px] text-gray-400 mb-3">
          O imóvel pode ser de qualquer captação da imobiliária, não só a sua. Se ainda não existe no sistema,
          cadastre na hora junto com o(s) vendedor(es).
        </p>

        {!imovelNovo ? (
          <>
            <div className="relative">
              <label className={LABEL}>Imóvel</label>
              <input
                className={CAMPO}
                placeholder="Digite endereço, inscrição ou nome do proprietário..."
                value={buscaImovel}
                onChange={(e) => {
                  setBuscaImovel(e.target.value);
                  setImovelId("");
                  setListaImovelAberta(true);
                }}
                onFocus={() => setListaImovelAberta(true)}
                onBlur={() => setTimeout(() => setListaImovelAberta(false), 150)}
              />
              {listaImovelAberta && (
                <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg max-h-48 overflow-auto shadow-lg">
                  {imoveisFiltrados.length === 0 && <p className="text-xs text-gray-400 p-3">Nenhum imóvel encontrado.</p>}
                  {imoveisFiltrados.map((i) => (
                    <button
                      key={i.id}
                      type="button"
                      onMouseDown={() => selecionarImovel(i)}
                      className="block w-full text-left text-xs px-3 py-2 border-b border-gray-50 last:border-0 hover:bg-gray-50 text-gray-700"
                    >
                      {labelImovel(i)}
                    </button>
                  ))}
                </div>
              )}

              {imovelSelecionado && (
                <div className="mt-2 bg-blue-50 border border-blue-100 rounded-lg px-3 py-2">
                  {gestaoEncontrada ? (
                    <div className="text-xs text-blue-700">
                      Gestão já cadastrada pra esse imóvel — vai ser vinculada automático (entra uma atividade no
                      quadro dela; a coluna do quadro não muda sozinha).
                    </div>
                  ) : (
                    <div className="text-xs text-gray-600">Nenhuma Gestão cadastrada pra esse imóvel.</div>
                  )}
                </div>
              )}
            </div>

            <button type="button" onClick={ativarImovelNovo} className="text-xs text-primary font-semibold mt-3 hover:opacity-80">
              + Cadastrar imóvel novo (não existe no sistema ainda)
            </button>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-gray-700">Imóvel novo</span>
              <button type="button" onClick={cancelarImovelNovo} className="text-[11px] text-gray-400 hover:text-red-600">
                cancelar e buscar imóvel existente
              </button>
            </div>

            <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 mb-4">
              <div>
                <label className={LABEL}>Tipo de imóvel</label>
                <select className={CAMPO} value={tipoImovelNovo} onChange={(e) => setTipoImovelNovo(e.target.value)}>
                  <option value="">—</option>
                  {TIPOS_IMOVEL.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>CEP</label>
                <input
                  className={CAMPO}
                  inputMode="numeric" value={cepNovo}
                  onChange={(e) => setCepNovo(e.target.value)}
                  onBlur={buscarEnderecoImovelNovoPorCep}
                  placeholder="00000-000"
                />
              </div>
              <div>
                <label className={LABEL}>Rua</label>
                <input className={CAMPO} value={ruaNovo} onChange={(e) => setRuaNovo(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Número</label>
                <input className={CAMPO} value={nPredialNovo} onChange={(e) => setNPredialNovo(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Complemento</label>
                <input className={CAMPO} value={complementoNovo} onChange={(e) => setComplementoNovo(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Bairro</label>
                <input
                  className={CAMPO}
                  value={bairroNovo}
                  onChange={(e) => setBairroNovo(e.target.value)}
                  list="lista-bairros-compra-venda"
                />
                <datalist id="lista-bairros-compra-venda">
                  {bairrosDaCidadeNovo.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className={LABEL}>Estado</label>
                <select
                  className={CAMPO}
                  value={estadoIdNovo}
                  onChange={(e) => {
                    setEstadoIdNovo(e.target.value);
                    setCidadeIdNovo("");
                  }}
                >
                  <option value="">—</option>
                  {estados.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>Cidade</label>
                <select className={CAMPO} value={cidadeIdNovo} onChange={(e) => setCidadeIdNovo(e.target.value)}>
                  <option value="">—</option>
                  {cidadesDoEstadoNovo.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL}>Matrícula</label>
                <input className={CAMPO} value={matriculaNovo} onChange={(e) => setMatriculaNovo(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Inscrição</label>
                <input className={CAMPO} value={inscricaoNovo} onChange={(e) => setInscricaoNovo(e.target.value)} />
              </div>
            </div>
          </>
        )}

        <div className="mt-4 pt-4 border-t border-gray-100">
          <BlocoPessoas
            titulo="Vendedor(es) — proprietário(s) do imóvel"
            ajuda={
              imovelNovo
                ? "Pode ter mais de um (ex.: casal, herdeiros). Se já tem cadastro, busque em vez de digitar de novo."
                : "Vem preenchido com o(s) proprietário(s) já cadastrado(s) nesse imóvel. Se estiver errado, faltando alguém (ex.: cônjuge) ou o imóvel não tiver nenhum proprietário ainda, edite aqui — busque um cliente já cadastrado ou cadastre um novo."
            }
            pessoas={vendedores}
            setPessoas={setVendedores}
            clientesDisponiveis={clientes}
            busca={buscaVendedor}
            setBusca={setBuscaVendedor}
            listaAberta={listaVendedorAberta}
            setListaAberta={setListaVendedorAberta}
            bancos={bancos}
            estados={estados}
            cidades={cidades}
          />
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">3. Cliente(s) comprador(es)</div>
        <p className="text-[11px] text-gray-400 mb-3">
          Quem cadastra a transação é sempre o corretor do vendedor — mas o comprador pode ser cliente de outro
          corretor da equipe. Escolha de quem é o comprador abaixo pra puxar a lista de clientes certa.
        </p>
        <div className="mb-3">
          <label className={LABEL}>Corretor do comprador</label>
          <select
            className={CAMPO}
            value={corretorContraparteId}
            onChange={(e) => setCorretorContraparteId(e.target.value)}
          >
            {corretores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
                {p.id === corretorLogadoId ? " (você)" : ""}
              </option>
            ))}
          </select>
          {carregandoClientesComprador && <p className="text-[11px] text-gray-400 mt-1">Buscando clientes desse corretor...</p>}
        </div>
        <BlocoPessoas
          titulo=""
          ajuda=""
          pessoas={compradores}
          setPessoas={setCompradores}
          clientesDisponiveis={clientesParaComprador}
          busca={buscaComprador}
          setBusca={setBuscaComprador}
          listaAberta={listaCompradorAberta}
          setListaAberta={setListaCompradorAberta}
          bancos={bancos}
          estados={estados}
          cidades={cidades}
        />

        <div className="mt-4 flex items-center gap-2">
          <input
            type="checkbox"
            id="compra_sem_gestao"
            checked={compraSemGestao}
            onChange={(e) => setCompraSemGestao(e.target.checked)}
          />
          <label htmlFor="compra_sem_gestao" className="text-xs text-gray-600">
            Compra sem gestão (venda direta, não vem de uma captação nossa — não entra no quadro de gestão)
          </label>
        </div>

        {mostrarHistoricoGestao && (
          <div className="mt-3 bg-amber-50 border border-amber-100 rounded-lg p-3">
            <p className="text-[11px] text-amber-700 mb-2">
              Se essa gestão já existia mas nunca foi cadastrada no sistema (contrato antigo), preencha o que
              souber abaixo — só pra comparar com o valor e o prazo fechados agora. Isso não cria uma Gestão de
              verdade.
            </p>
            <div className="grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              <div>
                <label className={LABEL}>Data de assinatura (gestão antiga)</label>
                <input type="date" className={CAMPO} value={historicoData} onChange={(e) => setHistoricoData(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Tempo de gestão (meses)</label>
                <input
                  className={CAMPO}
                  placeholder="6"
                  inputMode="numeric" value={historicoPrazoMeses}
                  onChange={(e) => setHistoricoPrazoMeses(e.target.value)}
                />
              </div>
              <div>
                <label className={LABEL}>Valor da época (R$)</label>
                <input
                  className={CAMPO}
                  placeholder="300.000,00"
                  inputMode="decimal" value={historicoValor}
                  onChange={(e) => setHistoricoValor(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">4. Datas e valor</div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          <div>
            <label className={LABEL}>Data do cadastro</label>
            <input className={CAMPO + " bg-gray-100 text-gray-500"} value={dataCadastroTexto} readOnly />
            <p className="text-[11px] text-gray-400 mt-1">
              Preenchida sozinha pelo sistema. A data de assinatura do contrato é informada pelo administrativo depois que for assinado.
            </p>
          </div>
          <div>
            <label className={LABEL}>Valor da transação (R$)</label>
            <input
              className={CAMPO}
              placeholder="350.000,00"
              inputMode="decimal" value={valorTransacaoTexto}
              onChange={(e) => setValorTransacaoTexto(e.target.value)}
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">5. Momento de entrega das chaves</div>
        <select className={CAMPO} value={chave} onChange={(e) => setChave(e.target.value)}>
          <option value="">—</option>
          {CHAVE_OPCOES.map((op) => (
            <option key={op} value={op}>
              {op}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">6. Negócio — condições de pagamento</div>
        <p className="text-xs text-gray-400 mb-3">
          Entrada, saldo financiado, parcelado direto, permuta etc. Pode ter mais de uma etapa.
        </p>

        {condicoes.length > 0 && (
          <div className="flex flex-col gap-1.5 mb-3">
            {condicoes.map((c, i) => (
              <div key={i} className="flex items-center justify-between text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                <span className="text-gray-700">
                  <span className="font-semibold text-gray-800">{c.tipo}</span> — R$ {c.valor}
                  {c.forma_pagamento && <span className="text-gray-500"> · {c.forma_pagamento}</span>}
                  {c.parcelas && <span className="text-gray-500"> · {c.parcelas}x</span>}
                  {c.momento && <span className="text-gray-500"> · {c.momento}</span>}
                </span>
                <button type="button" onClick={() => removerCondicao(i)} className="text-gray-400 hover:text-red-600 ml-2 shrink-0">
                  remover
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 items-end bg-gray-50/50 border border-dashed border-gray-200 rounded-lg p-3">
          <div>
            <label className={LABEL}>Tipo</label>
            <select className={CAMPO} value={novaCondicao.tipo} onChange={(e) => setNovaCondicao((a) => ({ ...a, tipo: e.target.value }))}>
              {TIPO_CONDICAO_OPCOES.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Valor (R$)</label>
            <input
              className={CAMPO}
              placeholder="35.000,00"
              inputMode="decimal" value={novaCondicao.valor}
              onChange={(e) => setNovaCondicao((a) => ({ ...a, valor: e.target.value }))}
            />
          </div>
          <div>
            <label className={LABEL}>Forma de pagamento</label>
            <select
              className={CAMPO}
              value={novaCondicao.forma_pagamento}
              onChange={(e) => setNovaCondicao((a) => ({ ...a, forma_pagamento: e.target.value }))}
            >
              <option value="">—</option>
              {FORMA_PAGAMENTO_CONDICAO_OPCOES.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Parcelas</label>
            <input
              className={CAMPO}
              placeholder="6"
              inputMode="numeric" value={novaCondicao.parcelas}
              onChange={(e) => setNovaCondicao((a) => ({ ...a, parcelas: e.target.value }))}
            />
          </div>
          <div>
            <label className={LABEL}>Momento</label>
            <select
              className={CAMPO}
              value={novaCondicao.momento}
              onChange={(e) => setNovaCondicao((a) => ({ ...a, momento: e.target.value }))}
            >
              <option value="">—</option>
              {MOMENTO_CONDICAO_OPCOES.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Data de pagamento</label>
            <input
              type="date"
              className={CAMPO}
              value={novaCondicao.data_pagamento}
              onChange={(e) => setNovaCondicao((a) => ({ ...a, data_pagamento: e.target.value }))}
            />
          </div>
          <div className="md:col-span-3">
            <button type="button" onClick={adicionarCondicao} className="text-xs bg-white border border-gray-300 text-gray-700 rounded-lg px-3 py-1.5 font-semibold">
              + Adicionar condição
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">7. Comissionamento</div>
        <p className="text-[11px] text-gray-400 mb-3">
          A divisão entre os corretores (% de cada um e da imobiliária) fica com o administrativo — aqui só o
          honorário total e a parceria, se tiver.
        </p>
        <div className="grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
          <div>
            <label className={LABEL}>Corretor do proprietário (vendedor)</label>
            <select className={CAMPO} value={corretorProprietarioId} onChange={(e) => setCorretorProprietarioId(e.target.value)}>
              <option value="">—</option>
              {corretores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Corretor do comprador</label>
            <select className={CAMPO} value={corretorContraparteId} onChange={(e) => setCorretorContraparteId(e.target.value)}>
              {corretores.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-gray-400 mt-1">Mesma escolha da seção 3 — mudar aqui também muda lá.</p>
          </div>
          <div>
            <label className={LABEL}>Honorário total (%) *</label>
            <input className={CAMPO} placeholder="6" inputMode="decimal" value={porcHonorarioTexto} onChange={(e) => setPorcHonorarioTexto(e.target.value)} />
            {(percentualParaDecimal(porcHonorarioTexto) ?? 0) > 1 && (
              <p className="text-[11px] text-red-600 mt-1">
                Passa de 100% — esse campo é em porcentagem, não em reais (ex.: 83,77).
              </p>
            )}
            {(percentualParaDecimal(porcHonorarioTexto) ?? 0) <= 0 && (
              <p className="text-[11px] text-red-600 mt-1">Obrigatório — sem ele o sistema não calcula os honorários.</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input type="checkbox" id="tem_parceria" checked={temParceria} onChange={(e) => setTemParceria(e.target.checked)} />
            <label htmlFor="tem_parceria" className="text-xs text-gray-600">
              Tem parceria externa
            </label>
          </div>
          {temParceria && (
            <div>
              <label className={LABEL}>Parceiro externo</label>
              <select className={CAMPO} value={parceiroExternoId} onChange={(e) => setParceiroExternoId(e.target.value)}>
                <option value="">—</option>
                {parceirosTodos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </div>
          )}
          {temParceria && (
            <div>
              <label className={LABEL}>% da parceria (sobre o honorário total)</label>
              <input className={CAMPO} placeholder="20" inputMode="decimal" value={porcParceriaTexto} onChange={(e) => setPorcParceriaTexto(e.target.value)} />
            </div>
          )}
        </div>

        {condicoes.length > 0 && (
          <div className="mt-4 pt-3 border-t border-gray-100">
            <div className="text-xs font-semibold text-gray-700 mb-1">Quando o honorário é pago</div>
            <p className="text-[11px] text-gray-400 mb-2">
              Marca em qual(is) condição(ões) de pagamento lançada(s) acima o honorário é devido, e qual % do
              honorário total corresponde a cada uma (pode ser em mais de uma, ex.: parte na entrada e parte depois).
            </p>
            <div className="flex flex-col gap-1.5">
              {condicoes.map((c, i) => (
                <div
                  key={i}
                  className={`flex items-center gap-2 text-xs border rounded-lg px-3 py-2 ${
                    c.gera_comissao ? "border-primary/40 bg-primary/5" : "border-gray-200 bg-gray-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={c.gera_comissao}
                    onChange={() => alternarComissaoCondicao(i)}
                    className="shrink-0"
                  />
                  <span className="text-gray-700 flex-1 truncate">
                    <span className="font-semibold text-gray-800">{c.tipo}</span> — R$ {c.valor}
                    {c.momento && <span className="text-gray-500"> · {c.momento}</span>}
                  </span>
                  {c.gera_comissao && (
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        className="text-xs border border-gray-300 rounded-lg px-2 py-1 w-16 text-right"
                        inputMode="decimal" value={c.porc_comissao}
                        onChange={(e) => definirPorcComissaoCondicao(i, e.target.value)}
                      />
                      <span className="text-gray-500">%</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {condicoes.some((c) => c.gera_comissao) && (
              <p
                className={`text-[11px] mt-2 rounded-lg px-2 py-1.5 border ${
                  Math.abs(somaPorcComissaoCondicoes - 100) < 0.01
                    ? "bg-green-50 border-green-200 text-green-700"
                    : "bg-amber-50 border-amber-200 text-amber-700"
                }`}
              >
                Soma marcada: {somaPorcComissaoCondicoes.toFixed(2)}% do honorário
                {Math.abs(somaPorcComissaoCondicoes - 100) >= 0.01 && " — confira, o ideal é fechar 100%."}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">8. Documentação</div>
        <p className="text-[11px] text-gray-400 mb-3">
          PDF ou imagem (RG, comprovante, contrato assinado etc.). Vai direto por email pro administrativo
          junto com o resumo da transação — não fica guardado no sistema. Total até {formatarTamanho(TAMANHO_MAXIMO_TOTAL)}.
          Anexos não entram no rascunho salvo — se recarregar a página, precisa adicionar de novo.
        </p>

        {documentos.length > 0 && (
          <div className="flex flex-col gap-1.5 mb-3">
            {documentos.map((f, i) => (
              <div key={`${f.name}-${i}`} className="flex items-center justify-between text-xs bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                <span className="text-gray-700 truncate">
                  {f.name} <span className="text-gray-400">— {formatarTamanho(f.size)}</span>
                </span>
                <button type="button" onClick={() => removerDocumento(i)} className="text-gray-400 hover:text-red-600 ml-2 shrink-0">
                  remover
                </button>
              </div>
            ))}
            <div className="text-[11px] text-gray-400">Total: {formatarTamanho(tamanhoTotalDocumentos)}</div>
          </div>
        )}

        <label className="inline-block text-xs bg-white border border-gray-300 text-gray-700 rounded-lg px-3 py-1.5 font-semibold cursor-pointer hover:bg-gray-50">
          + Adicionar documento
          <input
            type="file"
            accept="application/pdf,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              adicionarDocumentos(e.target.files);
              e.target.value = "";
            }}
          />
        </label>

        {erroAnexo && <p className="text-xs text-red-600 mt-2">{erroAnexo}</p>}
      </div>

      {resultado && !resultado.ok && <EnvioNaoConcluido erro={resultado.erro} incerto={resultado.incerto} />}

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          disabled={!podeGerar || enviando}
          onClick={handleGerar}
          className="bg-primary text-white rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-40 hover:opacity-90 disabled:cursor-wait inline-flex items-center justify-center gap-1.5"
        >
          {enviando && <span className="w-3 h-3 border-2 rounded-full animate-spin border-white/40 border-t-white shrink-0" />}
          {enviando ? etapaEnvio || "Cadastrando..." : "Cadastrar transação"}
        </button>
        <button
          type="button"
          onClick={salvarRascunhoManual}
          className="bg-white border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm font-semibold hover:bg-gray-50"
        >
          Salvar rascunho
        </button>
        {rascunhoSalvoAgora && <span className="text-xs text-green-700 font-semibold">Rascunho salvo neste navegador.</span>}
        {erroCadastroCliente && <span className="text-xs text-red-600">{erroCadastroCliente}</span>}
      </div>
    </div>
  );
}
