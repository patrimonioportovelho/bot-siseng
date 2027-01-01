"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CamposCliente, type ListasCliente } from "@/components/cliente-campos";
import { camposFaltandoCredito, type ClienteAvaliacao } from "@/lib/financiamento/avaliacao-credito";

// "Complementar dados" na etiqueta do corretor: a única coisa que ele edita no cliente. O lead que vai
// virar contrato precisa do cadastro completo; o quadro de pendências mostra o que ainda falta.
export function ClienteComplementoForm({
  clienteInicial,
  carregarListas,
  salvar
}: {
  clienteInicial: ClienteAvaliacao;
  carregarListas: () => Promise<ListasCliente>;
  salvar: (clienteId: string, c: ClienteAvaliacao) => Promise<{ ok: true } | { ok: false; erro: string }>;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [cliente, setCliente] = useState(clienteInicial);
  const [listas, setListas] = useState<ListasCliente | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);

  const faltando = camposFaltandoCredito(cliente);

  async function abrir() {
    setAberto(true);
    if (!listas) setListas(await carregarListas());
  }

  async function enviar() {
    setSalvando(true);
    setAviso(null);
    const r = await salvar(clienteInicial.clienteId as string, cliente).catch(() => ({ ok: false as const, erro: "Não foi possível salvar agora." }));
    setSalvando(false);
    if (r.ok) {
      setAviso({ tipo: "ok", texto: "Dados salvos. O administrativo vê o que você complementou." });
      startTransition(() => router.refresh());
    } else setAviso({ tipo: "erro", texto: r.erro });
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <div className="text-sm font-bold text-gray-800">Complementar dados do cliente</div>
          <div className={`text-[11px] mt-0.5 ${faltando.length === 0 ? "text-green-700" : "text-amber-700"}`}>
            {faltando.length === 0 ? "Cadastro completo para contrato." : `Para virar contrato faltam ${faltando.length} dado${faltando.length === 1 ? "" : "s"}: ${faltando.join(", ")}.`}
          </div>
        </div>
        {!aberto && (
          <button type="button" onClick={() => void abrir()} className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold hover:opacity-90">
            {faltando.length === 0 ? "Ver e editar dados" : "Completar agora"}
          </button>
        )}
      </div>

      {aberto && !listas && <div className="text-xs text-gray-400 mt-3">Carregando...</div>}
      {aberto && listas && (
        <div className="mt-4 flex flex-col gap-5">
          <CamposCliente cliente={cliente} setCliente={setCliente} listas={listas} />

          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={salvando}
              className="bg-primary text-white rounded-lg px-5 py-2 text-sm font-semibold disabled:opacity-60 hover:opacity-90"
            >
              {salvando ? "Salvando..." : "Salvar dados"}
            </button>
            <button type="button" onClick={() => setAberto(false)} className="text-xs text-gray-500 hover:text-gray-800">
              Fechar
            </button>
            {aviso && <span className={`text-xs ${aviso.tipo === "ok" ? "text-green-700" : "text-red-600"}`}>{aviso.texto}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
