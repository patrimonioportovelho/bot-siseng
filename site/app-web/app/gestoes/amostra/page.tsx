import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { CapturarAmostra } from "@/components/capturar-amostra";
import { requireEdicao } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Destino do botão do navegador arrastado no administrativo: conferir o anúncio e incluir num estudo de mercado.
export default async function GestoesAmostraPage() {
  await requireEdicao("atividades");
  const gestoes = await prisma.gestoes.findMany({
    where: { excluido: false },
    orderBy: { updated_at: "desc" },
    select: { id: true, clientes: { select: { nome: true } }, parceiros: { select: { nome: true } }, imoveis: { select: { endereco: true, id_legado: true } } }
  });
  return (
    <div>
      <Topbar />
      <div className="w-full max-w-3xl flex flex-col gap-3">
        <Link href="/gestoes" className="text-xs text-gray-500 hover:text-gray-800">
          ← Voltar para Gestões / Captações
        </Link>
        <div className="text-lg font-bold text-gray-900">Amostra para o estudo de mercado</div>
        <CapturarAmostra
          area="admin"
          etiquetas={gestoes.map((g) => ({ id: g.id, rotulo: [g.imoveis.endereco ?? g.imoveis.id_legado ?? "Imóvel", g.clientes.nome, g.parceiros?.nome].filter(Boolean).join(" — ") }))}
        />
      </div>
    </div>
  );
}
