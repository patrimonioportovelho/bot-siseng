"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CamposCliente, type ListasCliente } from "@/components/cliente-campos";
import { cadastrarClientePortalAction } from "@/app/portal/clientes/actions";
import { clienteVazio } from "@/lib/financiamento/avaliacao-credito";

// "Cadastrar cliente" do corretor: o cadastro completo, mas só nome e telefone obrigatórios.
export function PortalNovoClienteForm({ listas }: { listas: ListasCliente }) {
  const router = useRouter();
  const [cliente, setCliente] = useState(clienteVazio);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<{ texto: string; clienteId?: string } | null>(null);

  const pronto = cliente.nome.trim().length > 0 && cliente.telefone.replace(/\D/g, "").length >= 10;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!pronto || salvando) return;
    setSalvando(true);
    setErro(null);
    const r = await cadastrarClientePortalAction(cliente).catch(() => ({ ok: false as const, erro: "Não foi possível cadastrar agora. Tente de novo.", clienteId: undefined }));
    // cadastrado: abre a etiqueta, já com o WhatsApp à mão (o botão segue travado até a troca de tela)
    if (r.ok) return router.push(`/portal/clientes/${r.id}`);
    setSalvando(false);
    setErro({ texto: r.erro, clienteId: r.clienteId });
  }

  return (
    <form onSubmit={enviar} noValidate className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col gap-5">
      <CamposCliente cliente={cliente} setCliente={setCliente} listas={listas} lead />

      <div className="sticky bottom-0 bg-white border-t border-gray-100 -mx-4 -mb-4 px-4 py-3 rounded-b-xl flex items-center gap-3 flex-wrap">
        <button type="submit" disabled={!pronto || salvando} className="bg-primary text-white rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-40 hover:opacity-90">
          {salvando ? "Cadastrando..." : "Cadastrar cliente"}
        </button>
        {!pronto && <span className="text-[11px] text-gray-400">Preencha o nome e o telefone com DDD.</span>}
        {erro && (
          <span className="text-xs text-red-600">
            {erro.texto}{" "}
            {erro.clienteId && (
              <Link href={`/portal/clientes/${erro.clienteId}`} className="underline font-semibold">
                Abrir etiqueta
              </Link>
            )}
          </span>
        )}
      </div>
    </form>
  );
}
