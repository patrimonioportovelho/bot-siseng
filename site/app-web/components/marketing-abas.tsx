import Link from "next/link";

// Abas da Central de Marketing. O Tráfego entra na próxima etapa.
export function MarketingAbas({ ativa }: { ativa: "demandas" | "producao" }) {
  const item = (href: string, rotulo: string, ligada: boolean) => (
    <Link href={href} aria-current={ligada ? "page" : undefined} className={`text-xs px-4 py-2 border-b-2 ${ligada ? "border-primary text-primary font-semibold" : "border-transparent text-gray-500 hover:text-gray-800"}`}>
      {rotulo}
    </Link>
  );
  return (
    <nav className="flex gap-1 border-b border-gray-200 mb-3">
      {item("/marketing", "Demandas", ativa === "demandas")}
      {item("/marketing/producao", "Produção", ativa === "producao")}
    </nav>
  );
}
