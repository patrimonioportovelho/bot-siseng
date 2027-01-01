import Link from "next/link";
import { Topbar } from "@/components/topbar";
import { MapaImoveis, BotaoLocalizarPendentes, type PontoDoMapa } from "@/components/mapa-imoveis";
import { prisma } from "@/lib/prisma";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";
import { lojasSelecionadas, whereLojaFiltro } from "@/lib/lojas/filtro";
import { ORIGEM_EXTERNO } from "@/lib/imoveis/externo";
import { idsPendentesDeLocalizacao } from "@/lib/imoveis/localizacao";

export const dynamic = "force-dynamic";
// "Buscar pela inscrição" consulta a Prefeitura imóvel por imóvel
export const maxDuration = 60;

const MOSTRAR_SEM_PONTO = 100;

// Mapa de avaliação (só administrativo): os imóveis do cadastro, da casa e externos.
export default async function MapaDeImoveisPage() {
  const lojasFiltro = await lojasSelecionadas();
  const [session, imoveis, pendentes] = await Promise.all([
    getAdminSession(),
    prisma.imoveis.findMany({
      where: { excluido: false, ...whereLojaFiltro(lojasFiltro) },
      orderBy: { created_at: "desc" },
      select: {
        id: true, id_legado: true, endereco: true, tipo_imovel: true, valor_venda: true, valor_avaliacao: true,
        origem: true, latitude: true, longitude: true, localizacao_origem: true, anuncio_contrato: true, parceiros: { select: { nome: true } }
      }
    }),
    idsPendentesDeLocalizacao()
  ]);
  const podeEditar = !!session && nivelEmModulos(acessosDaSessao(session), ["imoveis"]) === "editar";

  const titulo = (i: { endereco: string | null; id_legado: string | null }) => i.endereco || i.id_legado || "Imóvel sem endereço";
  const pontos: PontoDoMapa[] = imoveis.flatMap((i) =>
    i.latitude == null || i.longitude == null
      ? []
      : [{
          id: i.id,
          latitude: i.latitude,
          longitude: i.longitude,
          titulo: titulo(i),
          tipo: i.tipo_imovel,
          valorVenda: i.valor_venda == null ? null : Number(i.valor_venda),
          valorAvaliacao: i.valor_avaliacao == null ? null : Number(i.valor_avaliacao),
          corretor: i.parceiros?.nome ?? null,
          externo: i.origem === ORIGEM_EXTERNO,
          aproximado: i.localizacao_origem === "ibge_aproximado",
          contrato: i.anuncio_contrato
        }]
  );
  const semPonto = imoveis.filter((i) => i.latitude == null || i.longitude == null);

  return (
    <div>
      <Topbar />

      <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
        <div>
          <Link href="/imoveis" className="text-xs text-gray-500 hover:text-gray-800">
            ← Voltar para Imóveis
          </Link>
          <div className="text-sm font-bold text-gray-800 mt-1">Mapa de avaliação</div>
          <p className="text-[11px] text-gray-500">
            {pontos.length} no mapa · {semPonto.length} sem localização ·{" "}
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-primary align-middle" /> da casa{" "}
            <span className="inline-block w-2.5 h-2.5 rounded-full align-middle ml-1" style={{ background: "#c97a1a" }} /> externo{" "}
            <span className="inline-block w-2.5 h-2.5 rounded-full align-middle ml-1 border-[3px] border-primary bg-white" /> aproximado · endereços: IBGE
          </p>
        </div>
        {podeEditar && <BotaoLocalizarPendentes quantidade={pendentes.length} />}
      </div>

      <MapaImoveis pontos={pontos} />

      {semPonto.length > 0 && (
        <details className="bg-white border border-gray-200 rounded-xl p-4 mt-3">
          <summary className="text-xs font-semibold text-gray-700 cursor-pointer">Imóveis sem localização ({semPonto.length})</summary>
          <p className="text-[11px] text-gray-500 mt-2 mb-1">Abra o cadastro e clique no mapa para marcar o ponto.</p>
          <div className="flex flex-col divide-y divide-gray-100">
            {semPonto.slice(0, MOSTRAR_SEM_PONTO).map((i) => (
              <Link key={i.id} href={`/imoveis/${i.id}`} className="text-xs text-gray-700 py-1.5 hover:text-primary truncate">
                {titulo(i)}
                <span className="text-gray-400"> · {i.parceiros?.nome ?? "sem corretor"}</span>
              </Link>
            ))}
          </div>
          {semPonto.length > MOSTRAR_SEM_PONTO && <p className="text-[11px] text-gray-400 mt-1">e mais {semPonto.length - MOSTRAR_SEM_PONTO}.</p>}
        </details>
      )}
    </div>
  );
}
