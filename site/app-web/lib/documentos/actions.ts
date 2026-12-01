"use server";

import { prisma } from "@/lib/prisma";
import { requireAdminSession, logAlteracao } from "@/lib/auth";
import { gerarDocumento, ENTIDADE_POR_DOCUMENTO } from "./gerar";
import type { TipoDocumento } from "./campos";
import { formatInscricao, formatDataCalendario } from "@/lib/format";

export type OpcaoRegistro = { id: string; label: string };

// Busca os registros disponíveis para o tipo de documento escolhido, para a
// tela de geração em Configurações — a "chave" que o usuário digita é a
// chave da transação, o endereço do imóvel ou o nome do parceiro, dependendo
// do modelo (ver ENTIDADE_POR_DOCUMENTO).
export async function buscarRegistrosAction(
  tipoDocumento: TipoDocumento,
  termoBruto: string
): Promise<OpcaoRegistro[]> {
  await requireAdminSession();
  const termo = termoBruto.trim();
  const entidadeTipo = ENTIDADE_POR_DOCUMENTO[tipoDocumento];

  switch (entidadeTipo) {
    case "transacao": {
      // Contrato de locação/compra e venda só faz sentido pra transação que
      // ainda está em elaboração — depois de "Transação Finalizada" o
      // contrato já foi gerado, não tem por que aparecer de novo aqui.
      // "sem administração": locação em que a JV só intermedia — nasce (pelo
      // portal do corretor ou direto no admin) com status "Imóvel em locação
      // sem administração", que o contrato_locacao normal NÃO lista.
      const filtroStatus =
        tipoDocumento === "contrato_compra_venda"
          ? { status: "Elaboração do Contrato de Compra e Venda" }
          : tipoDocumento === "contrato_locacao"
          ? { status: "Elaboração de Contrato de Locação" }
          : tipoDocumento === "contrato_locacao_sem_administracao"
          ? { tipo: "Locação", status: "Imóvel em locação sem administração" }
          : {};
      const rows = await prisma.transacoes.findMany({
        where: {
          excluido: false,
          ...filtroStatus,
          ...(termo
            ? {
                OR: [
                  { id_legado: { contains: termo, mode: "insensitive" } },
                  { imoveis: { endereco: { contains: termo, mode: "insensitive" } } },
                  { clientes_transacoes_cliente_idToclientes: { nome: { contains: termo, mode: "insensitive" } } },
                  {
                    clientes_transacoes_cliente_contraparte_idToclientes: {
                      nome: { contains: termo, mode: "insensitive" }
                    }
                  }
                ]
              }
            : {})
        },
        include: {
          imoveis: true,
          clientes_transacoes_cliente_idToclientes: true,
          clientes_transacoes_cliente_contraparte_idToclientes: true
        },
        orderBy: { created_at: "desc" },
        take: 20
      });
      // Label: Id — Cliente Proprietário x Cliente Interessado (só o
      // principal, primeiro da lista — mesma convenção usada no resto do
      // sistema) — muito mais fácil de reconhecer do que o antigo campo
      // "chave" (que na verdade guarda o momento de entrega das chaves).
      return rows.map((t) => ({
        id: t.id,
        label: `${t.id_legado ?? t.id} — ${t.clientes_transacoes_cliente_idToclientes.nome} x ${
          t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? "sem interessado"
        } · cadastro ${formatDataCalendario(t.data_cadastro)}`
      }));
    }
    case "gestao": {
      const rows = await prisma.gestoes.findMany({
        where: {
          excluido: false,
          // a ficha de captação só lista captações; contrato de gestão e carta, as gestões com exclusividade
          ...(tipoDocumento === "ficha_captacao" ? { tipo: "captacao" } : tipoDocumento === "contrato_gestao" ? { tipo: "gestao" } : {}),
          ...(termo
            ? {
                OR: [
                  { imoveis: { endereco: { contains: termo, mode: "insensitive" as const } } },
                  { clientes: { nome: { contains: termo, mode: "insensitive" as const } } }
                ]
              }
            : {})
        },
        include: { imoveis: true, clientes: true },
        orderBy: { created_at: "desc" },
        take: 20
      });
      return rows.map((g) => ({ id: g.id, label: `${g.imoveis.endereco ?? "—"} · ${g.clientes.nome}` }));
    }
    case "adm_imovel": {
      // Só entra aqui quem está em Captação: gerar o contrato de
      // administração é justamente o passo que "ativa" a administração (ver
      // gerarDocumento, que faz a transição automática para Ativo).
      const rows = await prisma.adm_imoveis.findMany({
        where: {
          status: "Captação",
          excluido: false,
          ...(termo
            ? {
                OR: [
                  { id_legado: { contains: termo, mode: "insensitive" as const } },
                  { imoveis: { endereco: { contains: termo, mode: "insensitive" as const } } },
                  { imoveis: { inscricao: { contains: termo, mode: "insensitive" as const } } },
                  { clientes: { nome: { contains: termo, mode: "insensitive" as const } } }
                ]
              }
            : {})
        },
        include: { imoveis: true, clientes: true },
        orderBy: { created_at: "desc" },
        take: 20
      });
      // Id é a chave (usada para localizar a administração certa), mas o
      // label sempre mostra a inscrição do imóvel ao lado, pra dar pra
      // reconhecer de qual imóvel se trata.
      return rows.map((a) => ({
        id: a.id,
        label: `${a.id_legado ?? a.id} — ${formatInscricao(a.imoveis.inscricao) || "sem inscrição"} — ${a.clientes.nome}`
      }));
    }
    case "cont_corretor": {
      // Busca direto em parceiros (não em contratos_corretor): o contrato de
      // associação do corretor usa os dados de comissionamento já
      // cadastrados na própria ficha do parceiro (fee/%compra/%venda/dia do
      // fee), então qualquer parceiro com função Corretor aparece aqui,
      // tenha ou não um contrato antigo registrado em contratos_corretor.
      const rows = await prisma.parceiros.findMany({
        where: {
          funcao: "Corretor",
          ...(termo ? { nome: { contains: termo, mode: "insensitive" as const } } : {})
        },
        orderBy: { nome: "asc" },
        take: 20
      });
      return rows.map((p) => ({ id: p.id, label: p.nome }));
    }
    case "cont_corretor_estagiario": {
      // Mesma lógica do caso acima, mas só para função Corretor Estagiário —
      // modelo de contrato separado (contrato_associacao_corretor_estagiario.docx).
      const rows = await prisma.parceiros.findMany({
        where: {
          funcao: "Corretor Estagiário",
          ...(termo ? { nome: { contains: termo, mode: "insensitive" as const } } : {})
        },
        orderBy: { nome: "asc" },
        take: 20
      });
      return rows.map((p) => ({ id: p.id, label: p.nome }));
    }
    case "chaves": {
      // Termo de Entrega de Chaves — pedido do usuário 18/08/2026: "quero
      // que a busca seja liberada, independente de status, todos os
      // imóveis em locação podem aparecer... se eu jogar um id, nome,
      // endereço de algum imóvel que já foi locado, distrato, não importa
      // qual, precisa aparecer e gerar". Antes buscava só na tabela
      // `chaves` (nunca escrita pelo app-web — vem de fora, tipo bot/
      // automação legada), então a maioria das locações nem aparecia.
      // Agora busca direto em `transacoes` tipo Locação, sem filtro de
      // status nenhum (locado, distrato, finalizado, tanto faz).
      const rows = await prisma.transacoes.findMany({
        where: {
          excluido: false,
          tipo: "Locação",
          ...(termo
            ? {
                OR: [
                  { id_legado: { contains: termo, mode: "insensitive" } },
                  { imoveis: { endereco: { contains: termo, mode: "insensitive" } } },
                  { imoveis: { id_legado: { contains: termo, mode: "insensitive" } } },
                  { clientes_transacoes_cliente_idToclientes: { nome: { contains: termo, mode: "insensitive" } } },
                  {
                    clientes_transacoes_cliente_contraparte_idToclientes: {
                      nome: { contains: termo, mode: "insensitive" }
                    }
                  }
                ]
              }
            : {})
        },
        include: {
          imoveis: true,
          clientes_transacoes_cliente_contraparte_idToclientes: true
        },
        orderBy: { created_at: "desc" },
        take: 20
      });
      return rows.map((t) => ({
        id: t.id,
        label: `${t.id_legado ?? t.id} — ${t.imoveis?.endereco ?? "sem endereço"} · ${
          t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? "sem locatário"
        }${t.status ? ` (${t.status})` : ""}`
      }));
    }
    case "movimentacao": {
      const rows = await prisma.movimentacoes.findMany({
        where: termo
          ? {
              OR: [
                { contraparte_nome: { contains: termo, mode: "insensitive" } },
                { parceiros: { nome: { contains: termo, mode: "insensitive" } } },
                { transacoes: { chave: { contains: termo, mode: "insensitive" } } }
              ]
            }
          : undefined,
        include: { parceiros: true, transacoes: true },
        orderBy: { created_at: "desc" },
        take: 20
      });
      return rows.map((m) => ({
        id: m.id,
        label: `${m.tipo} · R$ ${Number(m.valor).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ${
          m.parceiros?.nome ?? m.contraparte_nome ?? "—"
        }${m.transacoes?.chave ? " · " + m.transacoes.chave : ""}`
      }));
    }
    case "parceiro": {
      const rows = await prisma.parceiros.findMany({
        where: {
          funcao: { not: "Recrutados" },
          ...(termo ? { nome: { contains: termo, mode: "insensitive" as const } } : {})
        },
        orderBy: { nome: "asc" },
        take: 20
      });
      return rows.map((p) => ({ id: p.id, label: p.nome }));
    }
    case "proposta": {
      // Proposta de Compra e Venda nasce sempre do portal do corretor (o
      // imóvel nem é cadastrado de verdade) — isso aqui só existe pra dar pra
      // baixar de novo uma proposta já gerada, caso precise, buscando pelo
      // nome do cliente ou pela rua digitada na hora.
      const rows = await prisma.propostas.findMany({
        where: termo
          ? {
              OR: [
                { clientes: { nome: { contains: termo, mode: "insensitive" } } },
                { rua: { contains: termo, mode: "insensitive" } }
              ]
            }
          : undefined,
        include: { clientes: true },
        orderBy: { created_at: "desc" },
        take: 20
      });
      return rows.map((p: { id: string; rua: string | null; clientes: { nome: string } }) => ({
        id: p.id,
        label: `${p.clientes.nome} — ${p.rua ?? "sem endereço"}`
      }));
    }
  }
}

export async function gerarDocumentoAction(
  tipoDocumento: TipoDocumento,
  entidadeId: string
): Promise<{ ok: true; url: string } | { ok: false; erro: string }> {
  await requireAdminSession();
  const entidadeTipo = ENTIDADE_POR_DOCUMENTO[tipoDocumento];

  // O contrato de compra e venda agora tem fluxo próprio (PIN, versões, histórico de quem editou).
  if (tipoDocumento === "contrato_compra_venda") {
    return { ok: false, erro: "O contrato de compra e venda agora é gerado na própria transação (bloco “Contrato”), com PIN e histórico de quem editou." };
  }

  try {
    const url = await gerarDocumento({ tipoDocumento, entidadeTipo, entidadeId });
    await logAlteracao({
      entidadeTipo: "documentos_gerados",
      entidadeId,
      acao: `gerar_${tipoDocumento}`,
      dadosDepois: { url }
    });
    return { ok: true, url };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    return { ok: false, erro: mensagem };
  }
}
