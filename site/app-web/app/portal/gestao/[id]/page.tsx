import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePortalSession } from "@/lib/portal-auth";
import { GestaoDocumento } from "@/components/gestao-documento";
import { carregarDocumentoGestao } from "@/lib/gestoes/documento";
import { PortalHeader } from "@/components/portal-header";
import { GestaoWhatsapp } from "@/components/gestao-whatsapp";
import { prisma } from "@/lib/prisma";
import { resolverUrlDocumentoGerado } from "@/lib/supabase-admin";
import { formatData } from "@/lib/format";
import { labelColuna, TIPO_GESTAO_LABEL } from "@/lib/gestoes/opcoes";

export const dynamic = "force-dynamic";
// gerar o documento e enviar para a Clicksign fazem várias chamadas em sequência
export const maxDuration = 60;

// Etiqueta do imóvel no portal do corretor: onde o card está no quadro e o documento gerado (ficha de captação ou
// contrato de gestão). Na ficha, também o gerador de mensagens de WhatsApp para o proprietário. Só abre o que é dele.
export default async function PortalGestaoEtiquetaPage({ params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string }>;
}) {
  const session = await requirePortalSession();
  const { id } = await params;

  const gestao = await prisma.gestoes.findFirst({
    where: { id, parceiro_id: session.parceiroId, excluido: false },
    select: {
      id: true,
      id_legado: true,
      coluna: true,
      tipo: true,
      created_at: true,
      clientes: { select: { nome: true, telefone: true } },
      imoveis: { select: { endereco: true, id_legado: true, anuncio_id: true, anuncio_url: true } }
    }
  });
  if (!gestao) notFound();
  const documento = await carregarDocumentoGestao(gestao.id);
  const { editar } = await searchParams;

  const ehFicha = gestao.tipo === "captacao";
  const ficha = await prisma.documentos_gerados.findFirst({
    where: { entidade_tipo: "gestao", entidade_id: gestao.id, tipo_documento: ehFicha ? "ficha_captacao" : "contrato_gestao", status: "Sucesso" },
    orderBy: { gerado_em: "desc" }
  });
  const urlFicha = ficha ? await resolverUrlDocumentoGerado(ficha) : null;
  const rotuloFicha = `Baixar ${ehFicha ? "a ficha" : "o contrato"} (${ficha?.arquivo_caminho?.endsWith(".pdf") ? "PDF" : "Word"})`;

  const endereco = gestao.imoveis?.endereco ?? gestao.imoveis?.id_legado ?? "Imóvel";

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6 flex flex-col gap-4">
        <Link href="/portal/gestao" className="text-xs text-gray-500 hover:text-gray-800 inline-block">
          ← Voltar para Gestão dos Imóveis
        </Link>

        <div className="bg-white border border-gray-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
            <span className="text-sm font-bold text-gray-800">{endereco}</span>
            <span className="text-[11px] font-semibold px-2 py-1 rounded-lg border bg-blue-50 text-blue-700 border-blue-200 whitespace-nowrap">
              {labelColuna(gestao.coluna)}
            </span>
          </div>
          <div className="text-[11px] text-gray-400">
            {TIPO_GESTAO_LABEL[gestao.tipo] ?? "Gestão"} · {gestao.id_legado ?? gestao.id} · cadastrado em {formatData(gestao.created_at)}
            {gestao.clientes?.nome && <> · Cliente: {gestao.clientes.nome}</>}
          </div>
          {gestao.imoveis?.anuncio_id && (
            <div className="text-[11px] text-green-700 mt-1">
              🌐 Anunciado no site · ID {gestao.imoveis.anuncio_id}
              {gestao.imoveis.anuncio_url && (
                <>
                  {" · "}
                  <a href={gestao.imoveis.anuncio_url} target="_blank" rel="noreferrer" className="text-primary underline">
                    Abrir anúncio ↗
                  </a>
                </>
              )}
            </div>
          )}
          {urlFicha && ficha && !documento?.versoes.length && (
            <a href={urlFicha} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline inline-block mt-2">
              {rotuloFicha} · {ehFicha ? "gerada" : "gerado"} em {formatData(ficha.gerado_em)}
            </a>
          )}
        </div>

        {documento && <GestaoDocumento area="portal" gestaoId={gestao.id} dados={documento} podeEditar abrirEditor={editar === "1"} />}

        {ehFicha && (
          <GestaoWhatsapp
            coluna={gestao.coluna}
            nome={gestao.clientes?.nome ?? ""}
            telefone={gestao.clientes?.telefone ?? null}
            endereco={endereco}
            remetente={session.nome}
            anuncioUrl={gestao.imoveis?.anuncio_url ?? null}
            urlFicha={urlFicha}
            rotuloFicha={rotuloFicha}
          />
        )}
      </div>
    </div>
  );
}
