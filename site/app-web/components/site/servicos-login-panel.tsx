"use client";

import { useState } from "react";
import { ServicosLoginForm } from "@/components/servicos-login-form";

// Painel de "Serviços imobiliários" na página pública: mesmo padrão dos painéis do corretor e do administrativo.
export function ServicosLoginPanel({ action, erro, emailInicial }: { action: (formData: FormData) => void; erro?: string; emailInicial?: string }) {
  const [aberto, setAberto] = useState(Boolean(erro));

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="text-xs bg-white/10 border border-white/30 text-white rounded-lg px-3 py-1.5 font-semibold hover:bg-white/20 transition-colors whitespace-nowrap"
      >
        Serviços imobiliários
      </button>

      {aberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 px-4" onClick={() => setAberto(false)}>
          <div onClick={(e) => e.stopPropagation()} className="bg-white border border-gray-200 rounded-xl p-8 w-full max-w-sm shadow-xl relative">
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="absolute top-3 right-3 text-gray-400 hover:text-gray-700 text-sm">
              ✕
            </button>
            <div className="flex items-center gap-2 mb-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo-192.png" alt="SisEng" className="h-8 w-8" />
              <div className="text-lg font-bold text-gray-900">Serviços imobiliários</div>
            </div>
            <div className="text-sm text-gray-500 mb-6">Portal de serviços</div>
            <ServicosLoginForm action={action} erro={erro} emailInicial={emailInicial} />
          </div>
        </div>
      )}
    </>
  );
}
