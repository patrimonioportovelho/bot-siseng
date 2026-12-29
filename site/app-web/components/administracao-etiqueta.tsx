import type { ReactNode } from "react";
import { EtiquetaAbas, type AbaEtiqueta } from "@/components/etiqueta-abas";
import { Campo, Secao } from "@/components/etiqueta-campos";
import { formatDataCalendario, formatMoeda, formatPercentual, formatInscricao } from "@/lib/format";

// Etiqueta da administração no padrão da compra e venda. A mesma no administrativo e no portal do corretor: o que
// muda é o que cada tela entrega (edição, links para as fichas, financeiro e histórico só no administrativo).
export type DadosAdministracao = {
  id: string;
  id_legado: string | null;
  status: string;
  data_entrada: Date | null;
  data_assinatura: Date | null;
  prazo_contrato_meses: number | null;
  valor_transacao: unknown;
  porc_honorario: unknown;
  tx_administracao: unknown;
  valor_cliente: unknown;
  valor_administracao: unknown;
  iptu: unknown;
  tem_vistoria: boolean | null;
  arquivo_vistoria_url: string | null;
  tem_condominio: boolean | null;
  condominio: unknown;
  agua: string | null;
  uc_caerd: string | null;
  energia: string | null;
  uc_energisa: string | null;
  observacao: string | null;
};

const moeda = (v: unknown) => (v === null || v === undefined ? null : formatMoeda(v));
const percentual = (v: unknown) => (v === null || v === undefined ? null : `${formatPercentual(v)}%`);
const data = (d: Date | null) => (d ? formatDataCalendario(d) : null);
const linkExterno = (url: string | null, texto: string) =>
  url ? (
    <a href={url} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:underline">
      {texto}
    </a>
  ) : null;

export function AdministracaoEtiqueta({
  administracao: a,
  lojaNome,
  endereco,
  inscricao,
  imovel,
  proprietarios,
  proprietariosNomes,
  contrato,
  corretor,
  pasta,
  locacoes,
  totalLocacoes,
  financeiro,
  totalMovimentacoes,
  historico,
  edicao
}: {
  administracao: DadosAdministracao;
  lojaNome: string;
  endereco: string;
  inscricao: string | null;
  // o imóvel e os proprietários já montados (com painel lateral no administrativo, só texto no portal)
  imovel: ReactNode;
  proprietarios: ReactNode;
  proprietariosNomes: string;
  // contrato de administração: completo no administrativo, só a situação no portal
  contrato: ReactNode;
  corretor: string | null;
  // link da pasta: só o administrativo recebe
  pasta?: string | null;
  locacoes: ReactNode;
  totalLocacoes: number;
  financeiro?: ReactNode;
  totalMovimentacoes?: number;
  historico?: ReactNode;
  edicao?: ReactNode;
}) {
  const abas: AbaEtiqueta[] = [
    {
      id: "informacoes",
      rotulo: "Informações",
      conteudo: (
        <>
          <Secao titulo="Identificação" subtitulo="Loja, situação e corretor">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
              <Campo label="Loja" valor={lojaNome} />
              <Campo label="Status" valor={a.status} />
              <Campo label="Corretor (captador)" valor={corretor} />
              {pasta !== undefined && <Campo label="Pasta (link)" valor={linkExterno(pasta, "Abrir pasta →")} />}
            </div>
          </Secao>
          <Secao titulo="Vínculo" subtitulo="Imóvel e proprietário">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
              <Campo label="Imóvel" valor={imovel} />
              <Campo label="Inscrição" valor={inscricao ? formatInscricao(inscricao) : null} />
              <Campo label="Proprietário(s)" valor={proprietarios} />
            </div>
          </Secao>
          <Secao titulo="Datas e prazo" subtitulo="Entrada, assinatura e duração do contrato">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
              <Campo label="Data de entrada" valor={data(a.data_entrada)} />
              <Campo label="Data de assinatura" valor={data(a.data_assinatura)} />
              <Campo label="Prazo do contrato (meses)" valor={a.prazo_contrato_meses} />
            </div>
          </Secao>
          <Secao titulo="Condomínio, água e energia">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
              <Campo label="Condomínio" valor={a.tem_condominio ? (moeda(a.condominio) ?? "Sim") : "Não tem"} />
              <Campo label="Água" valor={a.agua} />
              <Campo label="UC Caerd" valor={a.uc_caerd} />
              <Campo label="Energia" valor={a.energia} />
              <Campo label="UC Energisa" valor={a.uc_energisa} />
            </div>
          </Secao>
          <Secao titulo="Vistoria" subtitulo="Se tem vistoria e o arquivo">
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:gap-4">
              <Campo label="Tem vistoria?" valor={a.tem_vistoria ? "Sim" : "Não"} />
              <Campo label="Arquivo da vistoria" valor={linkExterno(a.arquivo_vistoria_url, "Abrir arquivo →")} />
            </div>
          </Secao>
          <Secao titulo="Observação">
            <p className="text-xs text-gray-800 whitespace-pre-wrap">{a.observacao || "—"}</p>
          </Secao>
        </>
      )
    },
    {
      id: "comissionamento",
      rotulo: "Comissionamento",
      conteudo: (
        <Secao titulo="Valores e comissão" subtitulo="Aluguel, honorário e taxa de administração">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4">
            <Campo label="Valor da transação" valor={moeda(a.valor_transacao)} />
            <Campo label="Honorário na intermediação" valor={percentual(a.porc_honorario)} />
            <Campo label="Taxa de administração" valor={percentual(a.tx_administracao)} />
            <Campo label="Valor líquido do cliente" valor={moeda(a.valor_cliente)} />
            <Campo label="Valor da administração" valor={moeda(a.valor_administracao)} />
            <Campo label="IPTU" valor={moeda(a.iptu)} />
          </div>
        </Secao>
      )
    },
    { id: "contrato", rotulo: "Contrato", conteudo: contrato },
    { id: "locacoes", rotulo: totalLocacoes ? `Locações (${totalLocacoes})` : "Locações", conteudo: locacoes },
    ...(financeiro ? [{ id: "financeiro", rotulo: totalMovimentacoes ? `Financeiro (${totalMovimentacoes})` : "Financeiro", conteudo: financeiro }] : []),
    ...(historico ? [{ id: "historico", rotulo: "Histórico", conteudo: historico }] : [])
  ];

  return (
    <EtiquetaAbas
      chave={`administracao-${a.id}`}
      titulo={endereco}
      selo="Administração"
      subtitulo={[proprietariosNomes ? `Proprietário(s): ${proprietariosNomes}` : null, corretor ? `Corretor: ${corretor}` : null].filter(Boolean).join(" · ")}
      resumo={
        <>
          <Campo label="Id" valor={a.id_legado ?? a.id} />
          <Campo label="Status" valor={a.status} />
          <Campo label="Entrada" valor={data(a.data_entrada)} />
          <Campo label="Assinatura" valor={data(a.data_assinatura) ?? "Não informada"} />
          <Campo label="Valor" valor={moeda(a.valor_transacao)} />
          <Campo label="Loja" valor={lojaNome} />
        </>
      }
      abas={abas}
      edicao={edicao}
    />
  );
}
