"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePortalSession } from "@/lib/portal-auth";
import { logAlteracaoPortal } from "@/lib/auth";
import { registrarEJogarErro } from "@/lib/erros";
import { buscarClienteDuplicado, buscarClientePorTelefone, chaveTelefone, mensagemClienteDuplicado } from "@/lib/clientes/duplicidade";
import { gerarProximoIdCliente } from "@/lib/clientes/id-legado";
import { validarCpfCnpj } from "@/lib/clientes/validacao";
import { dadosDoClienteFormulario } from "@/lib/clientes/dados-formulario";
import { camposFaltandoCredito, clienteVazio, type ClienteAvaliacao } from "@/lib/financiamento/avaliacao-credito";
import type { ContatoCliente } from "@/app/clientes/funil-actions";

// Ações do corretor nos clientes dele (portal): cadastrar um cliente novo e, na etiqueta, acompanhar
// (contatos, WhatsApp, notas) e complementar os dados. O corretor só mexe nos clientes que estão no nome
// dele; o primeiro contato ou complemento tira o cliente do estado "novo para você".

async function clienteDoCorretor(clienteId: string, parceiroId: string) {
  const c = await prisma.clientes.findUnique({ where: { id: clienteId }, select: { id: true, nome: true, parceiro_id: true, cpf: true, cnpj: true } });
  return c && c.parceiro_id === parceiroId ? c : null;
}

// O corretor fez o primeiro movimento: o cliente deixa de ser "novo para você" (some do sino).
async function limparRepasse(clienteId: string, parceiroId: string) {
  await prisma.clientes.updateMany({ where: { id: clienteId, parceiro_id: parceiroId, repasse_desde: { not: null } }, data: { repasse_desde: null, repasse_por: null } });
}

export async function registrarContatoPortalAction(
  clienteId: string,
  dados: { tipo: string; resultado: string | null; nota: string | null }
): Promise<{ ok: true; contato: ContatoCliente } | { ok: false; erro: string }> {
  const sessao = await requirePortalSession();
  const cliente = await clienteDoCorretor(clienteId, sessao.parceiroId);
  if (!cliente) return { ok: false, erro: "Cliente não encontrado." };
  const tipo = dados.tipo.trim();
  if (!tipo) return { ok: false, erro: "Informe o tipo do contato." };
  const nota = dados.nota?.trim().slice(0, 4000) || null;
  if (tipo === "Nota" && !nota) return { ok: false, erro: "Escreva a nota." };

  const c = await prisma.clientes_contatos.create({
    data: { cliente_id: clienteId, tipo, resultado: dados.resultado?.trim() || null, nota, por_parceiro_id: sessao.parceiroId }
  });
  await limparRepasse(clienteId, sessao.parceiroId);
  revalidatePath("/portal/clientes");
  return { ok: true, contato: { id: c.id, tipo: c.tipo, resultado: c.resultado, nota: c.nota, data: c.data.toISOString(), por: sessao.nome } };
}

// Listas do formulário (estados, cidades, bancos): carregadas só quando o corretor abre "Complementar dados".
export async function listasFormularioClienteAction(): Promise<{
  bancos: { id: string; nome: string; codigo: string | null }[];
  estados: { id: string; nome: string }[];
  cidades: { id: string; nome: string; estado_id: string }[];
}> {
  await requirePortalSession();
  const [bancos, estados, cidades] = await Promise.all([
    prisma.bancos.findMany({ orderBy: { nome: "asc" } }),
    prisma.estados.findMany({ orderBy: { nome: "asc" } }),
    prisma.cidades.findMany({ orderBy: { nome: "asc" } })
  ]);
  return {
    bancos: bancos.map((b) => ({ id: b.id, nome: b.nome, codigo: b.codigo })),
    estados: estados.map((e) => ({ id: e.id, nome: e.nome })),
    cidades: cidades.map((c) => ({ id: c.id, nome: c.nome, estado_id: c.estado_id }))
  };
}

// Cadastro pelo "Meus clientes": pode ser um lead frio, então só nome e telefone são obrigatórios; o
// resto se completa depois na etiqueta. Não repete quem já está na base (telefone, CPF/CNPJ ou nome
// com sobrenome; só o primeiro nome não basta para barrar).
export async function cadastrarClientePortalAction(
  dadosDigitados: ClienteAvaliacao
): Promise<{ ok: true; id: string } | { ok: false; erro: string; clienteId?: string }> {
  const sessao = await requirePortalSession();
  const c: ClienteAvaliacao = { ...clienteVazio(), ...dadosDigitados };
  const nome = c.nome.trim().replace(/\s+/g, " ");
  if (!nome) return { ok: false, erro: "Informe o nome do cliente." };
  if (!chaveTelefone(c.telefone)) return { ok: false, erro: "Informe o telefone com DDD." };

  const documento = (c.tipoCliente === "Pessoa Jurídica" ? c.cnpj : c.cpf).trim();
  if (documento) {
    const erroDocumento = validarCpfCnpj(documento);
    if (erroDocumento) return { ok: false, erro: erroDocumento };
  }

  try {
    const porNomeOuDocumento = await buscarClienteDuplicado({ nome: nome.includes(" ") ? nome : "", cpfCnpj: documento });
    const porTelefone = porNomeOuDocumento ? null : await buscarClientePorTelefone(c.telefone);
    const duplicado = porNomeOuDocumento ?? porTelefone;
    if (duplicado) {
      if (duplicado.parceiroId === sessao.parceiroId) {
        return { ok: false, erro: `Você já tem esse cliente cadastrado: "${duplicado.nome}".`, clienteId: duplicado.id };
      }
      if (porNomeOuDocumento) return { ok: false, erro: mensagemClienteDuplicado(duplicado) };
      const dono = duplicado.parceiroNome ? `no nome de ${duplicado.parceiroNome}` : "sem corretor";
      return { ok: false, erro: `Esse telefone já está em um cadastro da base (${dono}). Peça ao administrativo para transferir o cliente, se for o caso.` };
    }

    const dados = await dadosDoClienteFormulario({ ...c, nome });
    const criado = await prisma.clientes.create({
      data: {
        ...dados,
        id_legado: await gerarProximoIdCliente(),
        parceiro_id: sessao.parceiroId,
        status_cadastro: camposFaltandoCredito({ ...c, nome }).length === 0 ? "Completo" : "Rascunho"
      }
    });
    await logAlteracaoPortal({
      parceiroId: sessao.parceiroId,
      entidadeTipo: "clientes",
      entidadeId: criado.id,
      acao: "cadastrar_cliente_portal",
      dadosDepois: { cliente: criado.nome }
    }).catch(() => undefined);
    revalidatePath("/portal/clientes");
    revalidatePath("/clientes/funil");
    return { ok: true, id: criado.id };
  } catch (erro) {
    await registrarEJogarErro({ entidadeTipo: "clientes", acao: "cadastrar_via_portal", erro }).catch(() => undefined);
    return { ok: false, erro: "Não foi possível cadastrar agora. Tente de novo." };
  }
}

// Complementar os dados do cliente (o lead que vai virar contrato precisa do cadastro completo).
export async function complementarClienteAction(
  clienteId: string,
  c: ClienteAvaliacao
): Promise<{ ok: true; campos: string[] } | { ok: false; erro: string }> {
  const sessao = await requirePortalSession();
  const atual = await clienteDoCorretor(clienteId, sessao.parceiroId);
  if (!atual) return { ok: false, erro: "Cliente não encontrado." };
  if (!c.nome.trim()) return { ok: false, erro: "O nome do cliente não pode ficar vazio." };

  const ehCnpj = c.tipoCliente === "Pessoa Jurídica";
  const documento = ehCnpj ? c.cnpj : c.cpf;
  if (documento.trim()) {
    const erroDocumento = validarCpfCnpj(documento);
    if (erroDocumento) return { ok: false, erro: erroDocumento };
    const novoDigitos = documento.replace(/\D/g, "");
    if (novoDigitos !== ((ehCnpj ? atual.cnpj : atual.cpf) ?? "")) {
      const duplicado = await buscarClienteDuplicado({ nome: "", cpfCnpj: documento, ignorarIds: [clienteId] });
      if (duplicado) return { ok: false, erro: mensagemClienteDuplicado(duplicado, sessao.parceiroId) };
    }
  }

  try {
    const dados = await dadosDoClienteFormulario(c);
    await prisma.clientes.update({ where: { id: clienteId }, data: { ...dados, updated_at: new Date(), repasse_desde: null, repasse_por: null } });
  } catch (erro) {
    await registrarEJogarErro({ entidadeTipo: "clientes", entidadeId: clienteId, acao: "complementar_via_portal", erro }).catch(() => undefined);
    return { ok: false, erro: "Não foi possível salvar os dados agora. Tente de novo." };
  }

  // fica no histórico do cliente (o administrativo vê que o corretor mexeu)
  await prisma.clientes_contatos.create({
    data: { cliente_id: clienteId, tipo: "Dados", resultado: "Dados complementados pelo corretor", por_parceiro_id: sessao.parceiroId }
  });
  await logAlteracaoPortal({ parceiroId: sessao.parceiroId, entidadeTipo: "clientes", entidadeId: clienteId, acao: "complementar_cliente_portal" }).catch(() => undefined);
  revalidatePath("/portal/clientes");
  return { ok: true, campos: [] };
}
