import Link from "next/link";
import { assinaturasParadas, HORAS_ALERTA_ASSINATURA, type AssinaturaParada } from "@/lib/contratos/pendencias";
import { duracao } from "@/lib/contratos/indicadores";

// Aviso no topo do Dashboard: contratos enviados para assinatura que continuam parados, com quem falta e o endereço
// usado. É por aqui que um e-mail errado aparece no sistema.
export async function DashboardAssinaturasPendentes() {
  const lista = await assinaturasParadas().catch((erro) => {
    console.error("assinaturas paradas", erro);
    return [] as AssinaturaParada[];
  });
  if (!lista.length) return null;

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-3 mb-4 flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-bold text-gray-800">Assinaturas paradas há mais de {HORAS_ALERTA_ASSINATURA} horas</h3>
        <p className="text-[11px] text-gray-500">
          Confira o e-mail de quem falta. Se estiver errado, corrija na Clicksign ou cancele o envio e mande de novo pelo contrato.
        </p>
      </div>
      {lista.map((a) => (
        <Link
          key={a.id}
          href={a.href}
          className={`block text-xs rounded-lg px-3 py-2 border transition-colors ${
            a.urgente ? "bg-red-50 border-red-300 text-red-800 hover:bg-red-100" : "bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100"
          }`}
        >
          <span className="font-semibold">
            {a.codigo} — {a.recusa ? "assinatura recusada" : `falta${a.faltam.length > 1 ? "m" : ""} ${a.faltam.length} de ${a.total}`} · enviado há {duracao(a.esperaMs)} →
          </span>
          <ul className="mt-1 flex flex-col gap-0.5">
            {a.faltam.map((f, i) => (
              <li key={i} className="break-all">
                · {f.nome} ({f.papel}) — {f.destino}
                {f.recusou && <strong> · recusou: {f.recusou}</strong>}
              </li>
            ))}
          </ul>
        </Link>
      ))}
    </div>
  );
}
