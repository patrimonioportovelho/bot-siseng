"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

// Busca da agenda por ano, mês e dia. mes = 0 mostra o ano inteiro; dia = 0, o mês inteiro.
export function PortalAgendaFiltro({ ano, mes, dia, anos }: { ano: number; mes: number; dia: number; anos: number[] }) {
  const router = useRouter();
  const [carregando, iniciar] = useTransition();
  const ir = (a: number, m: number, d: number) => {
    const ultimo = m ? new Date(Date.UTC(a, m, 0)).getUTCDate() : 0;
    iniciar(() => router.push(`/portal/agenda?ano=${a}&mes=${m}&dia=${Math.min(d, ultimo)}`, { scroll: false }));
  };
  const diasNoMes = mes ? new Date(Date.UTC(ano, mes, 0)).getUTCDate() : 0;
  const CAMPO = "text-xs border border-gray-300 rounded-lg px-2 py-1.5 bg-white outline-none focus:border-primary disabled:opacity-50";

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <label className="flex items-center gap-1 text-xs text-gray-500">
        Dia
        <select className={CAMPO} value={dia} disabled={!mes} onChange={(e) => ir(ano, mes, Number(e.target.value))}>
          <option value={0}>Todos</option>
          {Array.from({ length: diasNoMes }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-xs text-gray-500">
        Mês
        <select className={CAMPO} value={mes} onChange={(e) => ir(ano, Number(e.target.value), Number(e.target.value) ? dia : 0)}>
          <option value={0}>Ano inteiro</option>
          {MESES.map((n, i) => (
            <option key={n} value={i + 1}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-1 text-xs text-gray-500">
        Ano
        <select className={CAMPO} value={ano} onChange={(e) => ir(Number(e.target.value), mes, dia)}>
          {anos.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      {carregando && <span className="text-[11px] text-gray-400">carregando…</span>}
    </div>
  );
}
