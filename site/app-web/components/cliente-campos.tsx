"use client";

import {
  ESTADOS_CIVIS,
  ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL,
  TIPOS_CONTA,
  TIPOS_PIX,
  TIPOS_CLIENTE,
  SEXO_OPCOES,
  CAT_PROFISSAO_OPCOES
} from "@/lib/clientes/opcoes";
import { buscarCep, UF_PARA_ESTADO } from "@/lib/enderecos";
import { formatCnpj, formatCpf, formatTelefone } from "@/lib/format";
import type { ClienteAvaliacao } from "@/lib/financiamento/avaliacao-credito";

export type ListasCliente = {
  bancos: { id: string; nome: string; codigo: string | null }[];
  estados: { id: string; nome: string }[];
  cidades: { id: string; nome: string; estado_id: string }[];
};

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const LABEL = "text-[11px] text-gray-600 block mb-0.5";
const GRADE = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-x-3 gap-y-2.5";

// Campos do cadastro completo do cliente no portal do corretor: usados no "Cadastrar cliente" (lead) e no
// "Complementar dados" da etiqueta. `lead` põe o telefone ao lado do nome e marca os dois obrigatórios.
export function CamposCliente({
  cliente,
  setCliente,
  listas,
  lead = false
}: {
  cliente: ClienteAvaliacao;
  setCliente: React.Dispatch<React.SetStateAction<ClienteAvaliacao>>;
  listas: ListasCliente;
  lead?: boolean;
}) {
  const mostrarCpf = cliente.tipoCliente !== "Pessoa Jurídica";
  const mostrarCnpj = cliente.tipoCliente !== "Pessoa Física";

  function atualizar<K extends keyof ClienteAvaliacao>(campo: K, valor: ClienteAvaliacao[K]) {
    setCliente((atual) => ({ ...atual, [campo]: valor }));
  }

  async function buscarEnderecoPorCep() {
    const encontrado = await buscarCep(cliente.cep);
    if (!encontrado) return;
    const nomeEstado = UF_PARA_ESTADO[encontrado.uf] ?? "";
    const estado = listas.estados.find((e) => e.nome.toLowerCase() === nomeEstado.toLowerCase());
    const cidade = estado ? listas.cidades.find((c) => c.estado_id === estado.id && c.nome.toLowerCase() === encontrado.localidade.toLowerCase()) : undefined;
    setCliente((atual) => ({
      ...atual,
      rua: encontrado.logradouro || atual.rua,
      bairro: encontrado.bairro || atual.bairro,
      estadoId: estado?.id ?? atual.estadoId,
      cidadeId: cidade?.id ?? ""
    }));
  }

  const campo = (id: keyof ClienteAvaliacao, rotulo: string, opcoes: { tipo?: string; modo?: "numeric" | "decimal"; placeholder?: string; aoSair?: (v: string) => void } = {}) => (
    <div>
      <label className={LABEL} htmlFor={`cp-${id}`}>
        {rotulo}
      </label>
      <input
        id={`cp-${id}`}
        type={opcoes.tipo ?? "text"}
        inputMode={opcoes.modo}
        placeholder={opcoes.placeholder}
        className={CAMPO}
        value={String(cliente[id] ?? "")}
        onChange={(e) => atualizar(id, e.target.value as never)}
        onBlur={(e) => opcoes.aoSair?.(e.target.value)}
      />
    </div>
  );
  const seletor = (id: keyof ClienteAvaliacao, rotulo: string, itens: { valor: string; texto: string }[], aoMudar?: (v: string) => void) => (
    <div>
      <label className={LABEL} htmlFor={`cp-${id}`}>
        {rotulo}
      </label>
      <select id={`cp-${id}`} className={CAMPO} value={String(cliente[id] ?? "")} onChange={(e) => (aoMudar ? aoMudar(e.target.value) : atualizar(id, e.target.value as never))}>
        <option value="">—</option>
        {itens.map((i) => (
          <option key={i.valor} value={i.valor}>
            {i.texto}
          </option>
        ))}
      </select>
    </div>
  );

  const campoTelefone = () =>
    campo("telefone", lead ? "Telefone (com DDD) *" : "Telefone", { tipo: "tel", placeholder: "(69) 99999-9999", aoSair: (v) => atualizar("telefone", formatTelefone(v)) });

  return (
    <>
      <section>
        <div className="text-[11px] font-semibold text-gray-500 mb-2">Identificação</div>
        <div className={GRADE}>
          {campo("nome", `${mostrarCpf ? "Nome completo" : "Razão social"}${lead ? " *" : ""}`)}
          {lead && campoTelefone()}
          {seletor("tipoCliente", "Tipo de cliente", TIPOS_CLIENTE.map((t) => ({ valor: t, texto: t })))}
          {mostrarCpf && campo("cpf", "CPF", { modo: "numeric", placeholder: "000.000.000-00", aoSair: (v) => atualizar("cpf", formatCpf(v)) })}
          {mostrarCnpj && campo("cnpj", "CNPJ", { modo: "numeric", placeholder: "00.000.000/0000-00", aoSair: (v) => atualizar("cnpj", formatCnpj(v)) })}
          {mostrarCpf && (
            <>
              {campo("rg", "RG")}
              {campo("expedicao", "Estado de expedição")}
              {seletor("sexo", "Sexo", SEXO_OPCOES.map((s) => ({ valor: s, texto: s })))}
              {campo("dataNascimento", "Data de nascimento", { tipo: "date" })}
              {campo("nomeMae", "Nome da mãe")}
              {campo("nomePai", "Nome do pai")}
              {seletor("estadoCivil", "Estado civil", ESTADOS_CIVIS.map((t) => ({ valor: t, texto: t })), (v) => {
                atualizar("estadoCivil", v);
                if (!ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(v)) atualizar("uniaoEstavel", "");
              })}
              {ESTADOS_CIVIS_PEDE_UNIAO_ESTAVEL.includes(cliente.estadoCivil) &&
                seletor("uniaoEstavel", "Convive em união estável?", [
                  { valor: "false", texto: "Não" },
                  { valor: "true", texto: "Sim" }
                ])}
            </>
          )}
        </div>
      </section>

      <section>
        <div className="text-[11px] font-semibold text-gray-500 mb-2">Contato e endereço</div>
        <div className={GRADE}>
          {!lead && campoTelefone()}
          {campo("email", "E-mail", { tipo: "email" })}
          {campo("cep", "CEP", { modo: "numeric", placeholder: "00000-000", aoSair: () => void buscarEnderecoPorCep() })}
          {campo("rua", "Logradouro")}
          {campo("nPredial", "Número predial")}
          {campo("complemento", "Complemento")}
          {campo("bairro", "Bairro")}
          {seletor("estadoId", "Estado", listas.estados.map((e) => ({ valor: e.id, texto: e.nome })), (v) => {
            atualizar("estadoId", v);
            atualizar("cidadeId", "");
          })}
          {seletor("cidadeId", "Cidade", listas.cidades.filter((c) => c.estado_id === cliente.estadoId).map((c) => ({ valor: c.id, texto: c.nome })))}
        </div>
      </section>

      <section>
        <div className="text-[11px] font-semibold text-gray-500 mb-2">Profissional e renda</div>
        <div className={GRADE}>
          {campo("profissao", "Profissão")}
          {seletor("catProfissao", "Categoria de profissão", CAT_PROFISSAO_OPCOES.map((t) => ({ valor: t, texto: t })))}
          {campo("tipoServidor", "Tipo de servidor")}
          {campo("rendaBruta", "Renda bruta (R$)", { modo: "decimal", placeholder: "2.500,00" })}
        </div>
      </section>

      <section>
        <div className="text-[11px] font-semibold text-gray-500 mb-2">Dados bancários</div>
        <div className={GRADE}>
          {seletor("bancoId", "Banco", listas.bancos.map((b) => ({ valor: b.id, texto: b.nome })), (v) => {
            const banco = listas.bancos.find((b) => b.id === v);
            setCliente((atual) => ({ ...atual, bancoId: v, codigoBanco: banco?.codigo ?? atual.codigoBanco }));
          })}
          {campo("codigoBanco", "Código do banco", { modo: "numeric" })}
          {campo("agencia", "Agência")}
          {campo("conta", "Conta")}
          {seletor("tipoConta", "Tipo de conta", TIPOS_CONTA.map((t) => ({ valor: t, texto: t })))}
          {seletor("tipoPix", "Tipo de PIX", TIPOS_PIX.map((t) => ({ valor: t, texto: t })))}
          {campo("pix", "Chave PIX")}
        </div>
      </section>

      <section>
        <label className={LABEL} htmlFor="cp-observacao">
          Observação
        </label>
        <textarea id="cp-observacao" className={`${CAMPO} min-h-16`} value={cliente.observacao} onChange={(e) => atualizar("observacao", e.target.value)} />
      </section>
    </>
  );
}
