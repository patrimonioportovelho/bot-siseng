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
import { GestaoEtiqueta, SELECT_IMOVEL_DA_ETIQUETA } from "@/components/gestao-etiqueta";
import { EstudoMercado } from "@/components/estudo-mercado";
import { carregarEstudo } from "@/lib/acm/dados";
import { historicoDaGestao } from "@/lib/gestoes/historico";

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
      updated_at: true,
      valor_venda: true,
      porc_honorario: true,
      prazo_gestao_dias: true,
      data_assinatura: true,
      chave_posse: true,
      chave_com: true,
      ficha: true,
      clientes: { select: { nome: true, telefone: true } },
      imoveis: {
        select: { ...SELECT_IMOVEL_DA_ETIQUETA, imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { nome: true } } } } }
      }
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

  const [historico, estudo] = await Promise.all([historicoDaGestao(gestao.id, { interno: false }), carregarEstudo(gestao.id, { parceiroId: session.parceiroId, admin: false })]);
  const demais = gestao.imoveis.imoveis_proprietarios.map((v) => v.clientes.nome).filter((n) => n !== gestao.clientes.nome);

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6 flex flex-col gap-4">
        <Link href="/portal/gestao" className="text-xs text-gray-500 hover:text-gray-800 inline-block">
          ← Voltar para Gestão dos Imóveis
        </Link>

        <GestaoEtiqueta
          chave={`gestao-${gestao.id}`}
          versao={gestao.id}
          gestao={gestao}
          imovel={gestao.imoveis}
          proprietarios={[gestao.clientes.nome, ...demais]}
          corretor={session.nome}
          abaInicial={editar === "1" ? "documento" : undefined}
          historico={historico}
          estudo={estudo && <EstudoMercado area="portal" gestaoId={gestao.id} dados={estudo} />}
          documento={
            <>
              {urlFicha && ficha && !documento?.versoes.length && (
                <a href={urlFicha} target="_blank" rel="noopener noreferrer" className="text-xs text-primary underline self-start">
                  {rotuloFicha} · {ehFicha ? "gerada" : "gerado"} em {formatData(ficha.gerado_em)}
                </a>
              )}
              {documento && <GestaoDocumento area="portal" gestaoId={gestao.id} dados={documento} podeEditar abrirEditor={editar === "1"} />}
            </>
          }
          mensagens={
            ehFicha ? (
              <GestaoWhatsapp
                coluna={gestao.coluna}
                nome={gestao.clientes.nome}
                telefone={gestao.clientes.telefone}
                endereco={endereco}
                remetente={session.nome}
                anuncioUrl={gestao.imoveis.anuncio_url}
                urlFicha={urlFicha}
                rotuloFicha={rotuloFicha}
              />
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
