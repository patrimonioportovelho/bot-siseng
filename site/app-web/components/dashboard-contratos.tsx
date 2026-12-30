import { prisma } from "@/lib/prisma";
import { whereLojaFiltroObrigatorio } from "@/lib/lojas/filtro";
import { calcularIndicadores, calcularPerfil, type SignatarioDado } from "@/lib/contratos/indicadores";
import { QuadroContratos } from "@/components/quadro-contratos";

// Bloco "Contratos de Compra e Venda" do Dashboard: busca no banco; as contas ficam em lib/contratos/indicadores.ts
// e o desenho em components/quadro-contratos.tsx. Vale o histórico todo (não segue o período do topo).
async function carregar(lojasFiltro: string[]) {
  const parte = { select: { id: true, nome: true, cpf: true, sexo: true, estado_civil: true, data_nascimento: true, tipo_cliente: true } } as const;
  const vendas = await prisma.transacoes.findMany({
    where: { tipo: "Compra e Venda", excluido: false, ...whereLojaFiltroObrigatorio(lojasFiltro) },
    select: {
      id: true,
      id_legado: true,
      data_cadastro: true,
      data_assinatura: true,
      clientes_transacoes_cliente_idToclientes: parte,
      clientes_transacoes_cliente_contraparte_idToclientes: parte,
      transacoes_contrapartes: { orderBy: { ordem: "asc" }, select: { clientes: parte } },
      condicoes_pagamento: { select: { tipo: true, forma_pagamento: true } }
    }
  });
  const compradoresDe = (t: (typeof vendas)[number]) =>
    t.transacoes_contrapartes.length ? t.transacoes_contrapartes.map((x) => x.clientes) : [t.clientes_transacoes_cliente_contraparte_idToclientes].filter((x) => x !== null);
  const vendaPorId = new Map(vendas.map((t) => [t.id, t]));

  const contratos = await prisma.contratos_cv.findMany({ where: { modelo: "compra_venda", transacao_id: { in: [...vendaPorId.keys()] } } });
  const ids = contratos.map((c) => c.id);
  const [eventos, envios, externas] = await Promise.all([
    prisma.contratos_cv_eventos.findMany({ where: { contrato_id: { in: ids } }, select: { contrato_id: true, tipo: true, ts: true, detalhe: true } }),
    prisma.contratos_cv_assinaturas.findMany({ where: { contrato_id: { in: ids } }, select: { contrato_id: true, status: true, criado_em: true, finalizado_em: true, signatarios: true } }),
    // só o contrato em si: preliminar, aditivo e distrato ficam no histórico da venda
    prisma.contratos_assinaturas_externas.findMany({ where: { tipo: "contrato", transacao_id: { in: [...vendaPorId.keys()] } }, select: { transacao_id: true, criado_em: true, finalizado_em: true, signatarios: true } })
  ]);

  const indicadores = calcularIndicadores(
    contratos.map((c) => {
      const t = vendaPorId.get(c.transacao_id!)!;
      return {
        id: c.id,
        codigo: t.id_legado ?? "sem número",
        transacaoId: t.id,
        status: c.status,
        versaoAtual: c.versao_atual,
        abertoEm: c.aberto_em,
        assinadoEm: c.assinado_em,
        eventos: eventos.filter((e) => e.contrato_id === c.id),
        envios: envios
          .filter((e) => e.contrato_id === c.id)
          .map((e) => ({ status: e.status, criadoEm: e.criado_em, finalizadoEm: e.finalizado_em, signatarios: (e.signatarios ?? []) as SignatarioDado[] })),
        pessoas: [t.clientes_transacoes_cliente_idToclientes, ...compradoresDe(t)].filter((x) => x !== null)
      };
    }),
    externas.map((e) => {
      const t = vendaPorId.get(e.transacao_id)!;
      const signatarios = (e.signatarios ?? []) as SignatarioDado[];
      // finalizado faltando alguém não conta no tempo "até a última assinatura"
      const status = signatarios.every((s) => s.assinado_em) ? "assinado" : "incompleto";
      return {
        codigo: t.id_legado ?? "sem número",
        transacaoId: t.id,
        envio: { status, criadoEm: e.criado_em, finalizadoEm: e.finalizado_em, signatarios },
        pessoas: [t.clientes_transacoes_cliente_idToclientes, ...compradoresDe(t)].filter((x) => x !== null)
      };
    })
  );

  const perfil = calcularPerfil(
    vendas.map((t) => ({
      data: t.data_assinatura ?? t.data_cadastro,
      vendedor: t.clientes_transacoes_cliente_idToclientes,
      compradores: compradoresDe(t),
      condicoes: t.condicoes_pagamento
    }))
  );
  return { indicadores, perfil };
}

export async function DashboardContratos({ lojasFiltro }: { lojasFiltro: string[] }) {
  // uma falha aqui não pode derrubar o resto do Dashboard
  const dados = await carregar(lojasFiltro).catch((e) => {
    console.error("dashboard contratos:", e instanceof Error ? e.message : e);
    return null;
  });
  if (!dados) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5 text-xs text-gray-500">
        Contratos de Compra e Venda: não consegui calcular agora. Atualize a página em alguns minutos.
      </div>
    );
  }
  return <QuadroContratos {...dados} />;
}
