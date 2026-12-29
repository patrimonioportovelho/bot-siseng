import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { AdministracaoEtiqueta } from "@/components/administracao-etiqueta";
import { Secao } from "@/components/etiqueta-campos";
import { prisma } from "@/lib/prisma";
import { situacaoDoContrato } from "@/lib/administracoes/contrato";
import { formatMoeda, formatDataCalendario } from "@/lib/format";

export const dynamic = "force-dynamic";

const SITUACAO: Record<string, string> = {
  sem_documento: "Ainda não preparado",
  em_edicao: "Em preparação pelo administrativo",
  definitivo: "Pronto para assinatura",
  em_assinatura: "Aguardando assinaturas",
  assinado: "Assinado"
};

// Etiqueta da administração no portal: a mesma do administrativo, só para leitura. Só abre o que é do corretor.
export default async function PortalAdministracaoEtiquetaPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePortalSession();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const a = await prisma.adm_imoveis.findFirst({
    where: { id, parceiro_id: session.parceiroId, excluido: false },
    include: {
      lojas: { select: { nome: true } },
      parceiros: { select: { nome: true } },
      imoveis: {
        select: {
          endereco: true,
          inscricao: true,
          imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true } } } }
        }
      }
    }
  });
  if (!a) notFound();

  const transacoes = await prisma.transacoes.findMany({
    where: { adm_imovel_id: id, excluido: false },
    orderBy: { created_at: "desc" },
    select: {
      id: true,
      status: true,
      data_assinatura: true,
      valor_transacao: true,
      clientes_transacoes_cliente_contraparte_idToclientes: { select: { nome: true } }
    }
  });

  const contrato = await situacaoDoContrato(id);
  const nomes = (a.imoveis?.imoveis_proprietarios ?? []).map((p) => p.clientes.nome).join(", ");
  const endereco = a.imoveis?.endereco ?? "Imóvel sem endereço";

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6 flex flex-col gap-3">
        <Link href="/portal/administracao" className="text-xs text-gray-500 hover:text-gray-800 self-start">
          ← Voltar para Administração
        </Link>

        <AdministracaoEtiqueta
          administracao={a}
          lojaNome={a.lojas?.nome ?? ""}
          endereco={endereco}
          inscricao={a.imoveis?.inscricao ?? null}
          imovel={endereco}
          proprietarios={nomes}
          proprietariosNomes={nomes}
          corretor={a.parceiros?.nome ?? null}
          contrato={
            <Secao titulo="Contrato de administração" subtitulo="Situação da assinatura">
              <p className="text-xs text-gray-800">
                <strong>{SITUACAO[contrato.status] ?? contrato.status}</strong>
                {contrato.assinadoEm ? ` em ${formatDataCalendario(new Date(`${contrato.assinadoEm}T00:00:00Z`))}` : ""}
              </p>
              <div className="flex flex-col gap-1.5">
                {contrato.signatarios.map((s, i) => (
                  <div key={i} className="bg-gray-50 rounded-lg px-3 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                    <span className="text-gray-800">
                      {s.nome} <span className="text-gray-500">· {s.papel}</span>
                    </span>
                    <span className={s.assinadoEm ? "text-green-700" : s.recusou ? "text-red-700" : "text-gray-500"}>{s.assinadoEm ? "✓ assinou" : s.recusou ? "recusou" : "aguardando"}</span>
                  </div>
                ))}
              </div>
            </Secao>
          }
          totalLocacoes={transacoes.length}
          locacoes={
            <Secao titulo="Transações de locação" subtitulo="Locatários deste imóvel">
              {transacoes.length === 0 && <p className="text-xs text-gray-400">Nenhuma transação vinculada a esta administração ainda.</p>}
              <div className="flex flex-col gap-1.5">
                {transacoes.map((t) => (
                  <div key={t.id} className="bg-gray-50 rounded-lg px-3 py-2 flex items-center justify-between gap-3 flex-wrap text-xs">
                    <span className="font-medium text-gray-800">{t.clientes_transacoes_cliente_contraparte_idToclientes?.nome ?? "—"}</span>
                    <span className="text-gray-500">{t.data_assinatura ? `assinada em ${formatDataCalendario(t.data_assinatura)}` : "sem assinatura"}</span>
                    <span className="text-gray-600">{formatMoeda(t.valor_transacao)}</span>
                    <span className="text-gray-600">{t.status}</span>
                  </div>
                ))}
              </div>
            </Secao>
          }
        />
      </div>
    </div>
  );
}
