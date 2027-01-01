import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/auth";
import { acessosDaSessao, nivelEmModulos } from "@/lib/acessos";

// Chave do Google Maps para o mapa de imóveis. O middleware não cobre /api, por isso a sessão é conferida aqui.
// A chave vai para o navegador (é ele que baixa as imagens do mapa): no Google Cloud ela precisa ficar restrita
// aos endereços do SisEng e à "Map Tiles API". Sem chave, a tela usa o mapa aberto.
export const dynamic = "force-dynamic";

export async function GET() {
  const sessao = await getAdminSession();
  if (!sessao || !nivelEmModulos(acessosDaSessao(sessao), ["imoveis"])) {
    return NextResponse.json({ chave: null }, { status: 401 });
  }
  return NextResponse.json({ chave: process.env.GOOGLE_MAPS_KEY?.trim() || null });
}
