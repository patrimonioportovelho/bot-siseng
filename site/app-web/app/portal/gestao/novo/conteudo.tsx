import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { NAO_EXCLUIDO } from "@/lib/clientes/nao-excluido";
import { requirePortalSession } from "@/lib/portal-auth";
import { PortalHeader } from "@/components/portal-header";
import { PortalGestaoForm } from "@/components/portal-gestao-form";
import { formatCpf, formatCnpj } from "@/lib/format";

// Formulário "Elaboração de Contrato de Gestão" — só corretor logado no
// portal (email @remax.com.br + função Corretor, ver lib/portal-auth.ts)
// preenche isso. Os dados de cliente(s) e imóvel vão pro banco de verdade
// (mesmo padrão de cadastro do admin); o corretor em si vem sempre da
// própria sessão, sem poder escolher outro.
export async function ConteudoNovoGestao({ modo }: { modo: "gestao" | "captacao" }) {
  const session = await requirePortalSession();

  const [corretor, estados, cidades, clientesDoCorretor, bancos, bairrosCadastrados] = await Promise.all([
    prisma.parceiros.findUnique({
      where: { id: session.parceiroId },
      select: { id: true, nome: true, creci: true, cpf: true }
    }),
    prisma.estados.findMany({ orderBy: { nome: "asc" } }),
    prisma.cidades.findMany({ orderBy: { nome: "asc" } }),
    // Clientes que esse corretor já cadastrou antes (por ele mesmo, via
    // portal ou pelo admin) — oferecido no formulário pra evitar cadastro
    // duplicado do mesmo cliente a cada novo contrato. Junto de cada um já
    // vêm os imóveis que ele tem cadastrados, pro corretor poder reaproveitar
    // em vez de cadastrar o mesmo imóvel de novo.
    prisma.clientes.findMany({
      where: { parceiro_id: session.parceiroId, ...NAO_EXCLUIDO },
      orderBy: { nome: "asc" },
      include: {
        imoveis_proprietarios: {
          include: { imoveis: true }
        }
      }
    }),
    // Dados bancários — mesmo cadastro completo do administrativo (ver
    // components/cliente-form.tsx), liberado aqui pro corretor já deixar o
    // cliente novo com a conta certinha desde o cadastro.
    prisma.bancos.findMany({ orderBy: { nome: "asc" } }),
    // Sugestão de bairro por cidade (EnumList) — a mesma lista sincronizada
    // usada no cadastro de imóvel do admin.
    prisma.imoveis.findMany({
      where: { excluido: false, bairro: { not: null }, cidade_id: { not: null } },
      select: { cidade_id: true, bairro: true },
      distinct: ["cidade_id", "bairro"]
    })
  ]);

  if (!corretor) {
    return (
      <div className="min-h-screen bg-gray-50">
        <PortalHeader nome={session.nome} />
        <div className="w-full px-4 md:px-6 py-6">
          <p className="text-sm text-red-600">
            Não encontrei seu cadastro de parceiro. Avise um administrador.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PortalHeader nome={session.nome} />

      <div className="w-full px-4 md:px-6 py-6">
        <Link href="/portal/gestao" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
          ← Voltar
        </Link>

        <div className="text-lg font-bold text-gray-900 mb-1">
          {modo === "captacao" ? "Ficha de Captação (sem exclusividade)" : "Elaboração de Contrato de Gestão"}
        </div>
        <p className="text-xs text-gray-500 mb-6">
          {modo === "captacao"
            ? "Para imóveis captados sem gestão (exclusividade): preencha o cliente principal, o imóvel, as características e os honorários. O cliente vai para Clientes, o imóvel para Imóveis e a ficha para o quadro de Gestões / Captações; no final o documento é gerado."
            : "Preencha os dados do cliente e do imóvel. Só o primeiro cliente cadastrado aparece no corpo do contrato — os demais (se houver) entram só no bloco de assinatura."}
        </p>

        <PortalGestaoForm
          modo={modo}
          corretor={{ id: corretor.id, nome: corretor.nome, creci: corretor.creci, cpf: corretor.cpf }}
          estados={estados.map((e) => ({ id: e.id, nome: e.nome }))}
          cidades={cidades.map((c) => ({ id: c.id, nome: c.nome, estado_id: c.estado_id }))}
          bancos={bancos.map((b) => ({ id: b.id, nome: b.nome, codigo: b.codigo }))}
          bairrosCadastrados={bairrosCadastrados}
          clientesDoCorretor={clientesDoCorretor.map((c) => ({
            id: c.id,
            nome: c.nome,
            rg: c.rg ?? "",
            cpfCnpj: c.cpf ? formatCpf(c.cpf) : c.cnpj ? formatCnpj(c.cnpj) : "",
            endereco: c.endereco ?? "",
            nacionalidade: c.nacionalidade ?? "",
            estadoCivil: c.estado_civil ?? "",
            email: c.email ?? "",
            telefone: c.telefone ?? "",
            imoveis: c.imoveis_proprietarios
              .filter((v) => !v.imoveis.excluido)
              .map((v) => ({
                id: v.imoveis.id,
                tipoImovel: v.imoveis.tipo_imovel ?? "",
                cep: v.imoveis.cep ?? "",
                rua: v.imoveis.rua ?? "",
                nPredial: v.imoveis.n_predial ?? "",
                complemento: v.imoveis.complemento ?? "",
                bairro: v.imoveis.bairro ?? "",
                estadoId: v.imoveis.estado_id ?? "",
                cidadeId: v.imoveis.cidade_id ?? "",
                valorVenda: v.imoveis.valor_venda != null ? String(v.imoveis.valor_venda) : "",
                matricula: v.imoveis.matricula ?? "",
                inscricaoMunicipal: v.imoveis.inscricao ?? "",
                endereco: v.imoveis.endereco ?? ""
              }))
          }))}
        />
      </div>
    </div>
  );
}
