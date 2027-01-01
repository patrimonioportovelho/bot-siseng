import Link from "next/link";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { PortalNovoClienteForm } from "@/components/portal-novo-cliente-form";
import { listasFormularioClienteAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function PortalNovoClientePage() {
  const session = await requirePortalSession();
  const listas = await listasFormularioClienteAction();

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6">
        <Link href="/portal/clientes" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
          ← Voltar para meus clientes
        </Link>

        <div className="text-lg font-bold text-gray-900 mb-1">Cadastrar cliente</div>
        <p className="text-xs text-gray-500 mb-4">
          Só o nome e o telefone são obrigatórios. O restante pode ser preenchido agora ou depois, na etiqueta do cliente.
        </p>

        <PortalNovoClienteForm listas={listas} />
      </div>
    </div>
  );
}
