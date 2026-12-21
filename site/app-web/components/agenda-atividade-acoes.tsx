"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { enviarConvitesAgendaAction, excluirAtividadeAgendaAction } from "@/app/manutencao/calendario/actions";

export function AgendaAtividadeAcoes({ id, podeExcluir, temOutros }: { id: string; podeExcluir: boolean; temOutros: boolean }) {
  const [aviso, setAviso] = useState("");
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();

  function enviar() {
    setAviso("");
    iniciar(async () => {
      const r = await enviarConvitesAgendaAction(id);
      if (!r.ok) return setAviso(r.erro);
      const c = r.convite;
      setAviso(`E-mail enviado para ${c.enviados} pessoa(s).${c.semEmail.length ? ` Sem e-mail: ${c.semEmail.join(", ")}.` : ""}${c.falhas.length ? ` Falhou: ${c.falhas.join(", ")}.` : ""}`);
      router.refresh();
    });
  }

  function excluir() {
    if (!window.confirm("Apagar esta atividade do calendário?")) return;
    iniciar(async () => {
      const r = await excluirAtividadeAgendaAction(id);
      if (!r.ok) return setAviso(r.erro);
      router.push("/manutencao/calendario");
    });
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {temOutros && (
        <button type="button" onClick={enviar} disabled={ocupado} className="text-xs rounded-lg px-3 py-1.5 font-semibold border border-gray-300 bg-white text-gray-700 disabled:opacity-50">
          Enviar e-mail aos marcados
        </button>
      )}
      {podeExcluir && (
        <button type="button" onClick={excluir} disabled={ocupado} className="text-xs rounded-lg px-3 py-1.5 font-semibold border border-red-300 text-red-600 disabled:opacity-50">
          Apagar
        </button>
      )}
      {aviso && <span className="text-xs text-gray-600">{aviso}</span>}
    </div>
  );
}
