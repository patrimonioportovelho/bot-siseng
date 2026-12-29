import Link from "next/link";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { PortalRascunhoAviso } from "@/components/portal-rascunho-aviso";
import { AdministracoesKanban } from "@/components/administracoes-kanban";
import { cardsDeAdministracao } from "@/lib/administracoes/cards";

export const dynamic = "force-dynamic";

// Administrações do corretor no mesmo quadro do administrativo. Quem move os cards é o administrativo; aqui só se
// acompanha e se abre a etiqueta.
export default async function PortalAdministracaoPage() {
  const session = await requirePortalSession();
  const cards = await cardsDeAdministracao({ parceiro_id: session.parceiroId, excluido: false });

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6">
        <Link href="/portal" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
          ← Voltar
        </Link>

        <div className="flex items-center justify-between gap-3 mb-1 flex-wrap">
          <div className="text-lg font-bold text-gray-900">Administração</div>
          <Link
            href="/portal/administracao/novo"
            className="text-xs bg-primary text-white rounded-lg px-4 py-2 font-semibold hover:opacity-90"
          >
            + Nova administração
          </Link>
        </div>
        <p className="text-xs text-gray-500 mb-4">
          Os cards mudam de coluna conforme o administrativo avança. Clique em um card para ver os detalhes; quem altera é o
          administrativo.
        </p>

        <div className="mb-4">
          <PortalRascunhoAviso chave="sis_rascunho_administracao" href="/portal/administracao/novo" label="administração" />
        </div>

        <AdministracoesKanban cards={cards} hrefBase="/portal/administracao" />
      </div>
    </div>
  );
}
