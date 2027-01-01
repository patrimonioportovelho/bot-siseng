"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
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
import { UF_PARA_ESTADO, type CepEncontrado } from "@/lib/enderecos";
import { CampoCep } from "@/components/campo-cep";
import { gerarContratoGestaoAction } from "@/app/portal/gestao/actions";
import { FichaCaptacaoCampos } from "@/components/ficha-captacao-campos";
import { fichaVazia, type FichaDados } from "@/lib/gestoes/ficha";

type Banco = { id: string; nome: string; codigo: string | null };
type BairroCadastrado = { cidade_id: string | null; bairro: string | null };

type ClienteLinha = {
  // Presente só quando o corretor escolheu um cliente já cadastrado (em vez
  // de digitar um novo) — nesse caso mostra só um resumo (nome — CPF/CNPJ),
  // pra não deixar editar um cadastro existente por aqui.
  clienteId?: string;
  // Sempre perguntado antes do resto (só quando é cliente novo) — Pessoa
  // Física ou Pessoa Jurídica (mesmo pente-fino da Central de Clientes, ver
  // components/cliente-form.tsx).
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

type ImovelDoCliente = {
  id: string;
  tipoImovel: string;
  cep: string;
  rua: string;
  nPredial: string;
  complemento: string;
  bairro: string;
  estadoId: string;
  cidadeId: string;
  valorVenda: string;
  matricula: string;
  inscricaoMunicipal: string;
  endereco: string;
};

type ClienteDoCorretor = {
  id: string;
  nome: string;
  rg: string;
  cpfCnpj: string;
  endereco: string;
  nacionalidade: string;
  estadoCivil: string;
  email: string;
  telefone: string;
  imoveis: ImovelDoCliente[];
};

function clienteVazio(): ClienteLinha {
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

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10);
}

// Rascunho salvo no navegador (localStorage) — mesmo padrão dos demais
// formulários do portal (Compra e Venda/Locação/Administração/Avaliação de
// CPF): só avisa que existe ao carregar, nunca aplica sozinho.
const RASCUNHO_KEY_GESTAO = "sis_rascunho_gestao";
const RASCUNHO_KEY_CAPTACAO = "sis_rascunho_captacao";

type RascunhoGestao = {
  salvoEm: number;
  clientes: ClienteLinha[];
  imovelId: string;
  tipoImovel: string;
  cep: string;
  rua: string;
  nPredial: string;
  complemento: string;
  bairro: string;
  estadoId: string;
  cidadeId: string;
  valorVenda: string;
  matricula: string;
  inscricaoMunicipal: string;
  prazoDias: string;
  porcHonorario: string;
  dataFechamento: string;
  ficha?: FichaDados;
};

function formatarDataHoraRascunho(ms: number): string {
  return new Date(ms).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const CAMPO_TRAVADO = "text-xs border border-gray-200 rounded-lg px-3 py-1.5 w-full bg-gray-100 text-gray-500";
const LABEL = "text-xs text-gray-600 block mb-1";

export function PortalGestaoForm({
  corretor,
  estados,
  cidades,
  clientesDoCorretor,
  bancos,
  bairrosCadastrados,
  modo = "gestao"
}: {
  // "captacao" = Ficha de Captação (imóvel sem gestão/exclusividade): mesmo formulário, com as características
  // do imóvel no lugar das cláusulas de exclusividade e a autorização de comercialização com os honorários.
  modo?: "gestao" | "captacao";
  corretor: { id: string; nome: string; creci: string | null; cpf: string | null };
  estados: { id: string; nome: string }[];
  cidades: { id: string; nome: string; estado_id: string }[];
  clientesDoCorretor: ClienteDoCorretor[];
  bancos: Banco[];
  bairrosCadastrados: BairroCadastrado[];
}) {
  const captacao = modo === "captacao";
  const RASCUNHO_KEY = captacao ? RASCUNHO_KEY_CAPTACAO : RASCUNHO_KEY_GESTAO;
  const [ficha, setFicha] = useState<FichaDados>(fichaVazia());
  const [clientes, setClientes] = useState<ClienteLinha[]>([clienteVazio()]);

  const [imovelId, setImovelId] = useState("");
  const [tipoImovel, setTipoImovel] = useState("");
  const [cep, setCep] = useState("");
  const [rua, setRua] = useState("");
  const [nPredial, setNPredial] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairro, setBairro] = useState("");
  const [estadoId, setEstadoId] = useState("");
  const [cidadeId, setCidadeId] = useState("");
  const [valorVenda, setValorVenda] = useState("");
  const [matricula, setMatricula] = useState("");
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState("");

  const [prazoDias, setPrazoDias] = useState("");
  const [porcHonorario, setPorcHonorario] = useState("");
  const [dataFechamento, setDataFechamento] = useState(hojeISO());

  const [enviando, setEnviando] = useState(false);
  const router = useRouter();
  const [resultado, setResultado] = useState<{ ok: true; gestaoId: string } | { ok: false; erro: string } | null>(null);

  const [rascunhoEncontrado, setRascunhoEncontrado] = useState<RascunhoGestao | null>(null);
  const [rascunhoSalvoAgora, setRascunhoSalvoAgora] = useState(false);

  useEffect(() => {
    try {
      const bruto = window.localStorage.getItem(RASCUNHO_KEY);
      if (bruto) setRascunhoEncontrado(JSON.parse(bruto));
    } catch {
      // rascunho corrompido — ignora
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function montarRascunho(): RascunhoGestao {
    return {
      salvoEm: Date.now(),
      clientes,
      imovelId,
      tipoImovel,
      cep,
      rua,
      nPredial,
      complemento,
      bairro,
      estadoId,
      cidadeId,
      valorVenda,
      matricula,
      inscricaoMunicipal,
      prazoDias,
      porcHonorario,
      dataFechamento,
      ficha
    };
  }

  useEffect(() => {
    const temAlgumDado = clientes.some((c) => c.nome.trim().length > 0) || rua.trim().length > 0;
    if (!temAlgumDado) return;
    try {
      window.localStorage.setItem(RASCUNHO_KEY, JSON.stringify(montarRascunho()));
    } catch {
      // localStorage indisponível — segue sem rascunho
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    clientes,
    imovelId,
    tipoImovel,
    cep,
    rua,
    nPredial,
    complemento,
    bairro,
    estadoId,
    cidadeId,
    valorVenda,
    matricula,
    inscricaoMunicipal,
    prazoDias,
    porcHonorario,
    dataFechamento,
    ficha
  ]);

  function restaurarRascunho() {
    if (!rascunhoEncontrado) return;
    const r = rascunhoEncontrado;
    setClientes(r.clientes.length > 0 ? r.clientes : [clienteVazio()]);
    setImovelId(r.imovelId);
    setTipoImovel(r.tipoImovel);
    setCep(r.cep ?? "");
    setRua(r.rua);
    setNPredial(r.nPredial);
    setComplemento(r.complemento);
    setBairro(r.bairro);
    setEstadoId(r.estadoId);
    setCidadeId(r.cidadeId);
    setValorVenda(r.valorVenda);
    setMatricula(r.matricula);
    setInscricaoMunicipal(r.inscricaoMunicipal);
    setPrazoDias(r.prazoDias);
    setPorcHonorario(r.porcHonorario);
    setDataFechamento(r.dataFechamento);
    if (r.ficha) setFicha(r.ficha);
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

  const cidadesDoEstado = useMemo(() => cidades.filter((c) => c.estado_id === estadoId), [cidades, estadoId]);

  // Sugestão de bairro por cidade (estilo EnumList do AppSheet) — a mesma
  // lista sincronizada usada em todos os cadastros de imóvel do sistema (ver
  // components/imovel-form.tsx), pra manter o nome do bairro consistente
  // entre o admin e o portal do corretor.
  const bairrosDaCidade = useMemo(() => {
    const set = new Set(
      bairrosCadastrados
        .filter((b) => b.cidade_id === cidadeId && b.bairro && b.bairro.trim())
        .map((b) => b.bairro!.trim())
    );
    return [...set].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [bairrosCadastrados, cidadeId]);

  // Imóveis oferecidos pra reaproveitar vêm sempre do cliente PRINCIPAL (o
  // primeiro da lista, o que aparece no corpo do contrato) — é o dono
  // natural do imóvel objeto da gestão.
  const clientePrincipal = clientes[0];
  const clienteExistentePrincipal = clientePrincipal?.clienteId
    ? clientesDoCorretor.find((c) => c.id === clientePrincipal.clienteId)
    : undefined;
  const imoveisDoClientePrincipal = clienteExistentePrincipal?.imoveis ?? [];

  // Busca automática de CEP (ViaCEP) pro imóvel — mesmo comportamento já
  // usado em components/portal-compra-venda-form.tsx,
  // components/portal-locacao-form.tsx e components/portal-administracao-form.tsx.
  function preencherEnderecoImovel(encontrado: CepEncontrado) {
    const nomeEstado = UF_PARA_ESTADO[encontrado.uf] ?? "";
    const estadoEncontrado = estados.find((e) => e.nome.toLowerCase() === nomeEstado.toLowerCase());
    const cidadeEncontrada = estadoEncontrado
      ? cidades.find(
          (cid) => cid.estado_id === estadoEncontrado.id && cid.nome.toLowerCase() === encontrado.localidade.toLowerCase()
        )
      : undefined;

    setRua((atual) => encontrado.logradouro || atual);
    setBairro((atual) => encontrado.bairro || atual);
    setEstadoId((atual) => estadoEncontrado?.id ?? atual);
    setCidadeId(cidadeEncontrada?.id ?? "");
  }

  function atualizarCliente(index: number, campo: keyof ClienteLinha, valor: string) {
    setClientes((atual) => atual.map((c, i) => (i === index ? { ...c, [campo]: valor } : c)));
  }

  // Código do banco vem automaticamente ao escolher o Banco — mesmo
  // comportamento do cadastro administrativo (ver components/cliente-form.tsx).
  function selecionarBanco(index: number, bancoId: string) {
    const banco = bancos.find((b) => b.id === bancoId);
    setClientes((atual) =>
      atual.map((c, i) => (i === index ? { ...c, bancoId, codigoBanco: banco?.codigo ?? c.codigoBanco } : c))
    );
  }

  // Busca automática de CEP (ViaCEP) — mesmo comportamento do cadastro
  // administrativo (ver components/cliente-form.tsx), aplicado por linha.
  function preencherEnderecoCliente(index: number, encontrado: CepEncontrado) {
    const nomeEstado = UF_PARA_ESTADO[encontrado.uf] ?? "";
    const estadoEncontrado = estados.find((e) => e.nome.toLowerCase() === nomeEstado.toLowerCase());
    const cidadeEncontrada = estadoEncontrado
      ? cidades.find(
          (cid) => cid.estado_id === estadoEncontrado.id && cid.nome.toLowerCase() === encontrado.localidade.toLowerCase()
        )
      : undefined;

    setClientes((atual) =>
      atual.map((c, i) =>
        i === index
          ? {
              ...c,
              rua: encontrado.logradouro || c.rua,
              bairro: encontrado.bairro || c.bairro,
              estadoId: estadoEncontrado?.id ?? c.estadoId,
              cidadeId: cidadeEncontrada?.id ?? ""
            }
          : c
      )
    );
  }

  // Ao escolher um cliente já cadastrado, preenche tudo com o que já está no
  // banco e trava os campos — o corretor não edita cadastro existente por
  // aqui, só usa. Escolhendo "+ Novo cliente" de volta, limpa a linha.
  function selecionarClienteExistente(index: number, clienteId: string) {
    if (!clienteId) {
      setClientes((atual) => atual.map((c, i) => (i === index ? clienteVazio() : c)));
      return;
    }
    const encontrado = clientesDoCorretor.find((c) => c.id === clienteId);
    if (!encontrado) return;
    setClientes((atual) =>
      atual.map((c, i) =>
        i === index
          ? {
              clienteId: encontrado.id,
              tipoCliente: "",
              nome: encontrado.nome,
              rg: encontrado.rg,
              expedicao: "",
              cpfCnpj: encontrado.cpfCnpj,
              sexo: "",
              dataNascimento: "",
              endereco: encontrado.endereco,
              cep: "",
              rua: "",
              nPredial: "",
              complemento: "",
              bairro: "",
              estadoId: "",
              cidadeId: "",
              nomeMae: "",
              nomePai: "",
              nacionalidade: encontrado.nacionalidade,
              estadoCivil: encontrado.estadoCivil,
              uniaoEstavel: "",
              profissao: "",
              catProfissao: "",
              tipoServidor: "",
              rendaBruta: "",
              email: encontrado.email,
              telefone: encontrado.telefone,
              bancoId: "",
              codigoBanco: "",
              agencia: "",
              conta: "",
              tipoConta: "",
              tipoPix: "",
              pix: ""
            }
          : c
      )
    );
    // Trocar o cliente principal invalida o imóvel que tinha sido
    // selecionado antes (era de outro cliente).
    if (index === 0 && imovelId) {
      limparImovel();
    }
  }

  function adicionarCliente() {
    setClientes((atual) => [...atual, clienteVazio()]);
  }

  function removerCliente(index: number) {
    setClientes((atual) => atual.filter((_, i) => i !== index));
    if (index === 0 && imovelId) {
      limparImovel();
    }
  }

  function limparImovel() {
    setImovelId("");
    setTipoImovel("");
    setCep("");
    setRua("");
    setNPredial("");
    setComplemento("");
    setBairro("");
    setEstadoId("");
    setCidadeId("");
    setValorVenda("");
    setMatricula("");
    setInscricaoMunicipal("");
  }

  // Ao escolher um imóvel já cadastrado (do cliente principal), preenche e
  // trava os campos do imóvel — mesma lógica do cliente: só reaproveita, não
  // edita o cadastro existente.
  function selecionarImovelExistente(id: string) {
    if (!id) {
      limparImovel();
      return;
    }
    const im = imoveisDoClientePrincipal.find((i) => i.id === id);
    if (!im) return;
    setImovelId(im.id);
    setTipoImovel(im.tipoImovel);
    setCep(im.cep);
    setRua(im.rua);
    setNPredial(im.nPredial);
    setComplemento(im.complemento);
    setBairro(im.bairro);
    setEstadoId(im.estadoId);
    setCidadeId(im.cidadeId);
    setValorVenda(im.valorVenda);
    setMatricula(im.matricula);
    setInscricaoMunicipal(im.inscricaoMunicipal);
  }

  async function handleGerar() {
    setEnviando(true);
    setResultado(null);
    try {
      const formData = new FormData();
      formData.set("clientesJson", JSON.stringify(clientes));
      formData.set("imovel_id", imovelId);
      formData.set("tipo_imovel", tipoImovel);
      formData.set("cep", cep);
      formData.set("rua", rua);
      formData.set("n_predial", nPredial);
      formData.set("complemento", complemento);
      formData.set("bairro", bairro);
      formData.set("estado_id", estadoId);
      formData.set("cidade_id", cidadeId);
      formData.set("valor_venda", valorVenda);
      formData.set("matricula", matricula);
      formData.set("inscricao_municipal", inscricaoMunicipal);
      formData.set("prazo_gestao_dias", prazoDias);
      formData.set("porc_honorario", porcHonorario);
      formData.set("data_fechamento", dataFechamento);
      formData.set("modo", modo);
      if (captacao) formData.set("fichaJson", JSON.stringify(ficha));

      const r = await gerarContratoGestaoAction(formData);
      setResultado(r);
      if (r.ok) {
        try {
          window.localStorage.removeItem(RASCUNHO_KEY);
        } catch {
          // ignora
        }
        // vai para a tela do imóvel com o texto aberto para revisão
        router.push(`/portal/gestao/${r.gestaoId}?editar=1`);
      }
    } catch (erro) {
      // Sem isso, qualquer erro que escape do try acima desaparecia sem
      // avisar nada na tela.
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      setResultado({
        ok: false,
        erro: `Não foi possível concluir o cadastro (${mensagem}). Tente de novo — se continuar acontecendo, avise o administrativo com essa mensagem.`
      });
    } finally {
      setEnviando(false);
    }
  }

  // Tipo de cliente, Nome, CPF/CNPJ, Sexo (PF) e Telefone obrigatórios em
  // todo cliente novo digitado aqui — pedido do usuário (09/08/2026,
  // "alinhamento do cadastro de cliente"). Cliente já cadastrado
  // (c.clienteId) não é validado de novo aqui, só reaproveitado. Como não é
  // um <form> nativo (handleGerar monta o FormData na mão), o `required` dos
  // campos não bloqueia sozinho — esta checagem é quem efetivamente impede o
  // envio.
  const erroCadastroCliente = useMemo(() => {
    for (const c of clientes) {
      if (c.clienteId) continue;
      if (!c.nome.trim()) continue;
      if (!c.tipoCliente) return "Selecione o tipo de cliente (Pessoa Física/Jurídica) de todos os clientes.";
      if (!c.cpfCnpj.trim()) return `Informe o ${c.tipoCliente === "Pessoa Jurídica" ? "CNPJ" : "CPF"} de ${c.nome}.`;
      if (c.tipoCliente !== "Pessoa Jurídica" && !c.sexo) return `Informe o sexo de ${c.nome}.`;
      if (!c.telefone.trim()) return `Informe o telefone de ${c.nome}.`;
    }
    return null;
  }, [clientes]);

  const podeGerar =
    clientes.some((c) => c.nome.trim().length > 0) &&
    !erroCadastroCliente &&
    tipoImovel &&
    rua.trim().length > 0 &&
    (captacao ? porcHonorario.trim().length > 0 && Number(ficha.campos.validadeDias) > 0 : prazoDias.trim().length > 0);

  return (
    <div className="flex flex-col gap-5">
      {rascunhoEncontrado && (
        <div className="flex items-center justify-between gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex-wrap">
          <span className="text-xs text-amber-800">
            Você tem um rascunho salvo neste navegador em{" "}
            <strong>{formatarDataHoraRascunho(rascunhoEncontrado.salvoEm)}</strong>.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={restaurarRascunho}
              className="text-xs font-semibold text-amber-700 hover:opacity-80"
            >
              Continuar rascunho
            </button>
            <button type="button" onClick={descartarRascunho} className="text-xs text-gray-400 hover:text-red-600">
              descartar
            </button>
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-1">1. Cliente(s)</div>
        <p className="text-[11px] text-gray-400 mb-3">
          {captacao ? "Só o primeiro cliente (proprietário principal) aparece na ficha — os demais (se houver) só assinam." : "Só o primeiro cliente aparece no corpo do contrato — os demais (se houver) só assinam."} Se o
          cliente já tem cadastro, escolha ele na lista em vez de digitar de novo (evita duplicar).
        </p>

        <div className="flex flex-col gap-4">
          {clientes.map((c, index) => (
            <div key={index} className="border border-gray-100 rounded-lg p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-gray-700">
                  {index === 0 ? "Cliente principal" : `Cliente adicional ${index + 1}`}
                </span>
                {clientes.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removerCliente(index)}
                    className="text-[11px] text-gray-400 hover:text-red-600"
                  >
                    remover
                  </button>
                )}
              </div>

              {clientesDoCorretor.length > 0 && (
                <div className="mb-3">
                  <label className={LABEL}>Cliente já cadastrado (opcional)</label>
                  <select
                    className={CAMPO}
                    value={c.clienteId ?? ""}
                    onChange={(e) => selecionarClienteExistente(index, e.target.value)}
                  >
                    <option value="">+ Novo cliente</option>
                    {clientesDoCorretor.map((cc) => (
                      <option key={cc.id} value={cc.id}>
                        {cc.nome}
                        {cc.cpfCnpj ? ` — ${cc.cpfCnpj}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {c.clienteId ? (
                <div className="text-xs text-gray-700 font-medium">
                  {c.nome}
                  {c.cpfCnpj && <span className="text-gray-400 font-normal"> — {c.cpfCnpj}</span>}
                </div>
              ) : (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  <div>
                    <label className={LABEL}>Tipo de cliente *</label>
                    <select
                      className={CAMPO}
                      value={c.tipoCliente}
                      onChange={(e) => atualizarCliente(index, "tipoCliente", e.target.value)}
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
                    <label className={LABEL}>{c.tipoCliente === "Pessoa Jurídica" ? "Razão social *" : "Nome completo *"}</label>
                    <input className={CAMPO} value={c.nome} onChange={(e) => atualizarCliente(index, "nome", e.target.value)} />
                  </div>
                  {c.tipoCliente !== "Pessoa Jurídica" && (
                    <>
                      <div>
                        <label className={LABEL}>RG</label>
                        <input className={CAMPO} value={c.rg} onChange={(e) => atualizarCliente(index, "rg", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Expedição</label>
                        <input
                          className={CAMPO}
                          value={c.expedicao}
                          onChange={(e) => atualizarCliente(index, "expedicao", e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className={LABEL}>{c.tipoCliente === "Pessoa Jurídica" ? "CNPJ *" : "CPF *"}</label>
                    <input
                      className={CAMPO}
                      inputMode="numeric" value={c.cpfCnpj}
                      onChange={(e) => atualizarCliente(index, "cpfCnpj", e.target.value)}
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
                    <CampoCep className={CAMPO} valor={c.cep} aoMudar={(v) => atualizarCliente(index, "cep", v)} aoEncontrar={(e) => preencherEnderecoCliente(index, e)} />
                  </div>
                  <div>
                    <label className={LABEL}>Logradouro</label>
                    <input className={CAMPO} value={c.rua} onChange={(e) => atualizarCliente(index, "rua", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL}>Número predial</label>
                    <input
                      className={CAMPO}
                      value={c.nPredial}
                      onChange={(e) => atualizarCliente(index, "nPredial", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Complemento</label>
                    <input
                      className={CAMPO}
                      value={c.complemento}
                      onChange={(e) => atualizarCliente(index, "complemento", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Bairro</label>
                    <input className={CAMPO} value={c.bairro} onChange={(e) => atualizarCliente(index, "bairro", e.target.value)} />
                  </div>
                  <div>
                    <label className={LABEL}>Estado</label>
                    <select
                      className={CAMPO}
                      value={c.estadoId}
                      onChange={(e) => {
                        atualizarCliente(index, "estadoId", e.target.value);
                        atualizarCliente(index, "cidadeId", "");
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
                    <select
                      className={CAMPO}
                      value={c.cidadeId}
                      onChange={(e) => atualizarCliente(index, "cidadeId", e.target.value)}
                    >
                      <option value="">—</option>
                      {cidades
                        .filter((cid) => cid.estado_id === c.estadoId)
                        .map((cid) => (
                          <option key={cid.id} value={cid.id}>
                            {cid.nome}
                          </option>
                        ))}
                    </select>
                  </div>
                  {c.tipoCliente !== "Pessoa Jurídica" && (
                    <>
                      <div>
                        <label className={LABEL}>Sexo *</label>
                        <select
                          className={CAMPO}
                          value={c.sexo}
                          onChange={(e) => atualizarCliente(index, "sexo", e.target.value)}
                        >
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
                          value={c.dataNascimento}
                          onChange={(e) => atualizarCliente(index, "dataNascimento", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Nome da mãe</label>
                        <input className={CAMPO} value={c.nomeMae} onChange={(e) => atualizarCliente(index, "nomeMae", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Nome do pai</label>
                        <input className={CAMPO} value={c.nomePai} onChange={(e) => atualizarCliente(index, "nomePai", e.target.value)} />
                      </div>
                      <div>
                        <label className={LABEL}>Nacionalidade</label>
                        <input
                          className={CAMPO}
                          value={c.nacionalidade}
                          onChange={(e) => atualizarCliente(index, "nacionalidade", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Estado civil</label>
                        <select
                          className={CAMPO}
                          value={c.estadoCivil}
                          onChange={(e) => {
                            atualizarCliente(index, "estadoCivil", e.target.value);
                            if (!ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(e.target.value)) atualizarCliente(index, "uniaoEstavel", "");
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
                      {ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(c.estadoCivil) && (
                        <div>
                          <label className={LABEL}>Convive em união estável?</label>
                          <select
                            className={CAMPO}
                            value={c.uniaoEstavel}
                            onChange={(e) => atualizarCliente(index, "uniaoEstavel", e.target.value)}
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
                          value={c.profissao}
                          onChange={(e) => atualizarCliente(index, "profissao", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Categoria de profissão</label>
                        <select
                          className={CAMPO}
                          value={c.catProfissao}
                          onChange={(e) => atualizarCliente(index, "catProfissao", e.target.value)}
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
                          value={c.tipoServidor}
                          onChange={(e) => atualizarCliente(index, "tipoServidor", e.target.value)}
                        />
                      </div>
                      <div>
                        <label className={LABEL}>Renda bruta (R$)</label>
                        <input
                          className={CAMPO}
                          placeholder="2.500,00"
                          inputMode="decimal" value={c.rendaBruta}
                          onChange={(e) => atualizarCliente(index, "rendaBruta", e.target.value)}
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className={LABEL}>Email</label>
                    <input
                      className={CAMPO}
                      value={c.email}
                      onChange={(e) => atualizarCliente(index, "email", e.target.value)}
                  />
                </div>
                  <div>
                    <label className={LABEL}>Telefone *</label>
                    <input className={CAMPO} inputMode="tel" value={c.telefone} onChange={(e) => atualizarCliente(index, "telefone", e.target.value)} />
                  </div>
                </div>
              )}

              {!c.clienteId && (
              <div className="mt-3 pt-3 border-t border-gray-100">
                <div className="text-[11px] font-semibold text-gray-500 mb-2">Dados bancários</div>
                <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
                  <div>
                    <label className={LABEL}>Banco</label>
                    <select
                      className={CAMPO}
                      value={c.bancoId}
                      onChange={(e) => selecionarBanco(index, e.target.value)}
                    >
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
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      readOnly={Boolean(c.clienteId)}
                      value={c.codigoBanco}
                      onChange={(e) => atualizarCliente(index, "codigoBanco", e.target.value)}
                      placeholder="Preenchido ao escolher o banco"
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Agência</label>
                    <input
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      readOnly={Boolean(c.clienteId)}
                      value={c.agencia}
                      onChange={(e) => atualizarCliente(index, "agencia", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Conta</label>
                    <input
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      readOnly={Boolean(c.clienteId)}
                      value={c.conta}
                      onChange={(e) => atualizarCliente(index, "conta", e.target.value)}
                    />
                  </div>
                  <div>
                    <label className={LABEL}>Tipo de conta</label>
                    <select
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      disabled={Boolean(c.clienteId)}
                      value={c.tipoConta}
                      onChange={(e) => atualizarCliente(index, "tipoConta", e.target.value)}
                    >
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
                    <select
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      disabled={Boolean(c.clienteId)}
                      value={c.tipoPix}
                      onChange={(e) => atualizarCliente(index, "tipoPix", e.target.value)}
                    >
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
                    <input
                      className={c.clienteId ? CAMPO_TRAVADO : CAMPO}
                      readOnly={Boolean(c.clienteId)}
                      value={c.pix}
                      onChange={(e) => atualizarCliente(index, "pix", e.target.value)}
                    />
                  </div>
                </div>
              </div>
              )}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={adicionarCliente}
          className="text-xs text-primary font-semibold mt-3 hover:opacity-80"
        >
          + Adicionar outro cliente
        </button>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">2. Imóvel</div>

        {imoveisDoClientePrincipal.length > 0 && (
          <div className="mb-3">
            <label className={LABEL}>Imóvel já cadastrado deste cliente (opcional)</label>
            <select
              className={CAMPO}
              value={imovelId}
              onChange={(e) => selecionarImovelExistente(e.target.value)}
            >
              <option value="">+ Novo imóvel</option>
              {imoveisDoClientePrincipal.map((im) => (
                <option key={im.id} value={im.id}>
                  {im.endereco || `${im.rua}, ${im.nPredial}`}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          <div>
            <label className={LABEL}>Tipo de imóvel</label>
            <select
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              disabled={Boolean(imovelId)}
              value={tipoImovel}
              onChange={(e) => setTipoImovel(e.target.value)}
            >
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
            <CampoCep className={imovelId ? CAMPO_TRAVADO : CAMPO} travado={Boolean(imovelId)} valor={cep} aoMudar={setCep} aoEncontrar={preencherEnderecoImovel} />
          </div>
          <div>
            <label className={LABEL}>Rua</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={rua}
              onChange={(e) => setRua(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Número</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={nPredial}
              onChange={(e) => setNPredial(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Complemento</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={complemento}
              onChange={(e) => setComplemento(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Bairro</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={bairro}
              onChange={(e) => setBairro(e.target.value)}
              list="lista-bairros-gestao"
            />
            <datalist id="lista-bairros-gestao">
              {bairrosDaCidade.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={LABEL}>Estado</label>
            <select
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              disabled={Boolean(imovelId)}
              value={estadoId}
              onChange={(e) => {
                setEstadoId(e.target.value);
                setCidadeId("");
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
            <select
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              disabled={Boolean(imovelId)}
              value={cidadeId}
              onChange={(e) => setCidadeId(e.target.value)}
            >
              <option value="">—</option>
              {cidadesDoEstado.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={LABEL}>Valor de venda (R$)</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              placeholder="350.000,00"
              inputMode="decimal" value={valorVenda}
              onChange={(e) => setValorVenda(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Matrícula</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={matricula}
              onChange={(e) => setMatricula(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Inscrição municipal</label>
            <input
              className={imovelId ? CAMPO_TRAVADO : CAMPO}
              readOnly={Boolean(imovelId)}
              value={inscricaoMunicipal}
              onChange={(e) => setInscricaoMunicipal(e.target.value)}
            />
          </div>
        </div>
      </div>

      {captacao ? (
        <>
          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-sm font-bold text-gray-800 mb-1">3. Características do imóvel</div>
            <p className="text-[11px] text-gray-400 mb-3">
              Marque o que o imóvel tem: tudo que você marcar sai na ficha de captação, do mesmo jeito que na ficha impressa.
            </p>
            <FichaCaptacaoCampos ficha={ficha} aoMudar={setFicha} />
          </div>

          <div className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-sm font-bold text-gray-800 mb-1">4. Autorização de comercialização</div>
            <p className="text-xs text-gray-600 leading-relaxed mb-3">
              Fica a RE/MAX ENGIMOB autorizada a colocação de placas, anunciar, promover e intermediar a venda e/ou locação do imóvel acima descrito,
              reservando-nos o direito de intermediação em caso de venda, comissão de <strong>{porcHonorario.trim() || "___"}%</strong> sobre o valor das
              transações, ou comissão igual ao valor de 1 (um) aluguel no caso de locação a qual será paga no ato da assinatura do contrato. Os
              proprietários reservam o direito de promover, também, a venda do imóvel sem que haja obrigação em pagar a RE/MAX ENGIMOB comissões, desde que o
              cliente não tenha sido por ela apresentado.
            </p>
            <div className="grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              <div>
                <label className={LABEL}>Comissão / honorários (%) *</label>
                <input className={CAMPO} placeholder="6" inputMode="decimal" value={porcHonorario} onChange={(e) => setPorcHonorario(e.target.value)} />
              </div>
              <div>
                <label className={LABEL}>Data da ficha</label>
                <input type="date" className={CAMPO} value={dataFechamento} onChange={(e) => setDataFechamento(e.target.value)} />
              </div>
            </div>
          </div>
        </>
      ) : (
      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">3. Cláusulas</div>
        <div className="grid md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
          <div>
            <label className={LABEL}>Prazo da gestão (dias)</label>
            <input
              className={CAMPO}
              placeholder="90"
              inputMode="numeric" value={prazoDias}
              onChange={(e) => setPrazoDias(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Porcentagem honorários (%)</label>
            <input
              className={CAMPO}
              placeholder="6"
              inputMode="decimal" value={porcHonorario}
              onChange={(e) => setPorcHonorario(e.target.value)}
            />
          </div>
          <div>
            <label className={LABEL}>Data do fechamento</label>
            <input
              type="date"
              className={CAMPO}
              value={dataFechamento}
              onChange={(e) => setDataFechamento(e.target.value)}
            />
          </div>
        </div>
      </div>
      )}

      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="text-sm font-bold text-gray-800 mb-3">{captacao ? "5." : "4."} Corretor responsável</div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3 text-xs text-gray-700">
          <div>
            <span className="text-gray-400">Corretor: </span>
            {corretor.nome}
          </div>
          <div>
            <span className="text-gray-400">CRECI: </span>
            {corretor.creci ?? "não cadastrado"}
          </div>
        </div>
        <p className="text-[11px] text-gray-400 mt-2">
          Só corretores podem assinar este contrato — preenchido automaticamente com o seu cadastro.
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          disabled={!podeGerar || enviando || Boolean(resultado?.ok)}
          onClick={handleGerar}
          className="bg-primary text-white rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-40 hover:opacity-90 disabled:cursor-wait inline-flex items-center justify-center gap-1.5"
        >
          {enviando && <span className="w-3 h-3 border-2 rounded-full animate-spin border-white/40 border-t-white shrink-0" />}
          {enviando ? "Preparando..." : captacao ? "Continuar: revisar a ficha" : "Continuar: revisar o contrato"}
        </button>
        <button
          type="button"
          onClick={salvarRascunhoManual}
          className="text-xs text-gray-500 border border-gray-300 rounded-lg px-3 py-2 hover:bg-gray-50"
        >
          Salvar rascunho
        </button>
        {captacao && !(Number(ficha.campos.validadeDias) > 0) && <span className="text-xs text-amber-700">Preencha a Validade (dias): ela define o vencimento na agenda.</span>}
        {rascunhoSalvoAgora && <span className="text-xs text-green-700">Rascunho salvo.</span>}
        {erroCadastroCliente && <span className="text-xs text-red-600">{erroCadastroCliente}</span>}
        {resultado?.ok && <span className="text-xs text-green-700 font-semibold">Cadastrado. Abrindo o texto para revisão...</span>}
        {resultado && !resultado.ok && <span className="text-xs text-red-600">{resultado.erro}</span>}
      </div>
    </div>
  );
}
