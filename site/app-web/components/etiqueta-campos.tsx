import type { ReactNode } from "react";

// Caixas do padrão de etiqueta (o mesmo da compra e venda): campo com o rótulo em cima e seção com título.
export function Campo({ label, valor }: { label: string; valor: ReactNode }) {
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2 min-w-0">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className="text-xs text-gray-800 mt-0.5 font-medium break-words">{valor === null || valor === undefined || valor === "" ? "—" : valor}</div>
    </div>
  );
}

export function Secao({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="border-l-[3px] border-amber-400 pl-3 mb-4">
        <div className="text-sm font-bold text-primary">{titulo}</div>
        {subtitulo && <div className="text-xs text-gray-500">{subtitulo}</div>}
      </div>
      {children}
    </div>
  );
}
