import { enderecoDoImovel, urlRota, type EnderecoImovel } from "@/lib/agenda/regras";

// Endereço do imóvel com a rota saindo do escritório (o Google Maps mostra a distância e o tempo de viagem).
export function ImovelRota({ imovel }: { imovel: (EnderecoImovel & { id_legado?: string | null }) | null }) {
  const endereco = imovel ? enderecoDoImovel(imovel) : null;
  if (!endereco) return <div className="text-[11px] text-amber-700">📍 Sem imóvel com endereço neste pedido.</div>;
  return (
    <div className="text-[11px] text-gray-600">
      📍 {imovel?.id_legado ? `${imovel.id_legado} · ` : ""}
      {endereco}{" "}
      <a href={urlRota(endereco)} target="_blank" rel="noreferrer" className="text-primary font-semibold underline whitespace-nowrap">
        Ver distância no Google Maps
      </a>
    </div>
  );
}
