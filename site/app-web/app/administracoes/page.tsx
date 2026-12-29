import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { AdministracoesKanban } from "@/components/administracoes-kanban";
import { cardsDeAdministracao } from "@/lib/administracoes/cards";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { lojasSelecionadas, whereLojaFiltroObrigatorio } from "@/lib/lojas/filtro";
import { moverAdministracaoAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function AdministracoesPage({
  searchParams
}: {
  searchParams: Promise<{ q?: string; excluido?: string }>;
}) {
  const { q, excluido } = await searchParams;
  const session = await getAdminSession();
  // Filtro de Loja (seletor no Topbar): por isso o quadro não separa por cidade.
  const cards = await cardsDeAdministracao({ excluido: false, AND: [whereLojaFiltroObrigatorio(await lojasSelecionadas())] });
  const podeEditar = !!session && nivelEmModulos(acessosDaSessao(session), ["administracoes"]) === "editar";

  return (
    <div>
      <Topbar />

      {excluido === "1" && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-xs rounded-lg px-3 py-2 mb-4">
          Cadastro apagado com sucesso.
        </div>
      )}

      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <div className="text-sm font-bold text-gray-800">Administrações ({cards.length})</div>
        <Link href="/administracoes/novo" className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap">
          + Adicionar administração
        </Link>
      </div>

      <AdministracoesKanban cards={cards} hrefBase="/administracoes" moverColuna={podeEditar ? moverAdministracaoAction : undefined} buscaInicial={q ?? ""} />
    </div>
  );
}
