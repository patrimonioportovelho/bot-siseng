"use client";

// Recebe o anúncio enviado pelo botão do navegador (vem depois do "#", sem passar pelo servidor), mostra para
// conferir e inclui no estudo escolhido.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AmostraForm, CAMPO, Rotulado, type AmostraInicial } from "@/components/amostra-form";
import { lerAnuncio, type PaginaDeAnuncio } from "@/lib/acm/anuncio";
import { salvarAmostraAction } from "@/app/gestoes/estudo-actions";

import { CHAVE_ULTIMO_ESTUDO } from "@/lib/acm/opcoes";

export function CapturarAmostra({ etiquetas, area }: { etiquetas: { id: string; rotulo: string }[]; area: "portal" | "admin" }) {
  const base = area === "portal" ? "/portal/gestao" : "/gestoes";
  const router = useRouter();
  const [inicial, setInicial] = useState<AmostraInicial | null | undefined>(undefined);
  const [destino, setDestino] = useState("");

  useEffect(() => {
    try {
      const p = JSON.parse(decodeURIComponent(window.location.hash.slice(1))) as PaginaDeAnuncio;
      const d = lerAnuncio(p);
      setInicial({ ...d, anunciado_em: d.anunciado_em || null, url: /^https?:\/\//i.test(d.url) ? d.url : "", foto_url: d.foto.startsWith("https://") ? d.foto : null });
    } catch {
      setInicial(null);
    }
    try {
      const ultimo = window.localStorage.getItem(CHAVE_ULTIMO_ESTUDO);
      if (ultimo && etiquetas.some((e) => e.id === ultimo)) setDestino(ultimo);
    } catch {
      // sem armazenamento: escolhe na lista
    }
  }, [etiquetas]);

  if (inicial === undefined) return <p className="text-xs text-gray-400">Lendo o anúncio...</p>;
  if (inicial === null) return <p className="text-xs text-gray-600">Nenhum anúncio recebido. Abra o anúncio no portal e clique no botão “Enviar para o SisEng”.</p>;

  return (
    <div className="flex flex-col gap-3">
      <Rotulado rotulo="Incluir no estudo de">
        <select value={destino} onChange={(e) => setDestino(e.target.value)} className={CAMPO}>
          <option value="">Só guardar no banco de amostras</option>
          {etiquetas.map((e) => (
            <option key={e.id} value={e.id}>
              {e.rotulo}
            </option>
          ))}
        </select>
      </Rotulado>
      <AmostraForm
        inicial={inicial}
        rotuloSalvar={destino ? "Salvar e incluir no estudo" : "Salvar no banco"}
        aoCancelar={() => router.push(base)}
        aoSalvar={async (f) => {
          const r = await salvarAmostraAction(area, destino || null, f);
          if (r.ok) {
            try {
              if (destino) window.localStorage.setItem(CHAVE_ULTIMO_ESTUDO, destino);
            } catch {
              // ignora
            }
            router.push(destino ? `${base}/${destino}?aba=estudo` : base);
          }
          return r;
        }}
      />
    </div>
  );
}
