import type { ReactNode } from "react";
import { EtiquetaAbas, type AbaEtiqueta } from "@/components/etiqueta-abas";
import { Campo, Secao } from "@/components/etiqueta-campos";
import { ImovelHistorico } from "@/components/imovel-historico";
import type { ItemDoImovel } from "@/lib/imoveis/historico";
import { labelColuna, TIPO_GESTAO_LABEL, CHAVE_POSSE_LABEL } from "@/lib/gestoes/opcoes";
import { CAMPOS_FICHA, ESCOLHAS_FICHA, GRUPOS_FICHA, fichaDoJson } from "@/lib/gestoes/ficha";
import { formatData, formatDataCalendario, formatInscricao, formatMoeda, formatPercentual } from "@/lib/format";

// Etiqueta da captação/gestão no padrão das demais: resumo sempre à vista e o resto em abas. A mesma no portal do
// corretor e no administrativo; cada tela entrega os blocos que o seu usuário pode ver.
export type GestaoDaEtiqueta = {
  id: string;
  id_legado: string | null;
  coluna: string;
  tipo: string;
  created_at: Date;
  valor_venda: unknown;
  porc_honorario: unknown;
  prazo_gestao_dias: number | null;
  data_assinatura: Date | null;
  chave_posse: string;
  chave_com: string | null;
  ficha: unknown;
};

export type ImovelDaEtiqueta = {
  id_legado: string | null;
  tipo_imovel: string | null;
  endereco: string | null;
  rua: string | null;
  n_predial: string | null;
  complemento: string | null;
  bairro: string | null;
  cep: string | null;
  inscricao: string | null;
  matricula: string | null;
  anuncio_id: string | null;
  anuncio_url: string | null;
  cidades: { nome: string } | null;
};

export const SELECT_IMOVEL_DA_ETIQUETA = {
  id: true,
  id_legado: true,
  tipo_imovel: true,
  endereco: true,
  rua: true,
  n_predial: true,
  complemento: true,
  bairro: true,
  cep: true,
  inscricao: true,
  matricula: true,
  anuncio_id: true,
  anuncio_url: true,
  cidades: { select: { nome: true } }
} as const;

const GRADE = "grid grid-cols-1 gap-2 md:grid-cols-3 md:gap-4";

export function GestaoEtiqueta({
  chave,
  versao,
  gestao,
  imovel,
  proprietarios,
  corretor,
  linkDoImovel,
  documento,
  estudo,
  mensagens,
  acompanhamento,
  historico,
  edicao,
  abaInicial
}: {
  chave: string;
  // muda quando o cadastro é salvo, para a etiqueta voltar à visualização
  versao: string;
  gestao: GestaoDaEtiqueta;
  imovel: ImovelDaEtiqueta;
  proprietarios: ReactNode[];
  corretor: string | null;
  linkDoImovel?: ReactNode;
  documento: ReactNode;
  // estudo de mercado (análise comparativa)
  estudo: ReactNode;
  // gerador de mensagens de WhatsApp (portal, só na ficha de captação)
  mensagens?: ReactNode;
  // checklist, atividades e notas (só administrativo)
  acompanhamento?: ReactNode;
  historico: ItemDoImovel[];
  edicao?: ReactNode;
  abaInicial?: string;
}) {
  const ehCaptacao = gestao.tipo === "captacao";
  const tipo = ehCaptacao ? "Captação (sem exclusividade)" : "Gestão (exclusividade)";
  const titulo = imovel.endereco || [imovel.rua, imovel.n_predial].filter(Boolean).join(", ") || imovel.id_legado || "Imóvel";
  const valor = gestao.valor_venda === null || gestao.valor_venda === undefined ? null : formatMoeda(gestao.valor_venda);
  const honorario = gestao.porc_honorario === null || gestao.porc_honorario === undefined ? null : `${formatPercentual(gestao.porc_honorario)}%`;
  const chaveCom = `${CHAVE_POSSE_LABEL[gestao.chave_posse] ?? gestao.chave_posse}${gestao.chave_com ? ` · ${gestao.chave_com}` : ""}`;

  const ficha = fichaDoJson(gestao.ficha);
  const escolhas = ESCOLHAS_FICHA.filter((e) => (ficha.escolhas[e.id] ?? []).length > 0);
  const campos = CAMPOS_FICHA.filter((c) => ficha.campos[c.id]);
  const grupos = GRUPOS_FICHA.filter((g) => (ficha.grupos[g.id] ?? []).length > 0);
  const textos = [
    ["Observações", ficha.caracteristicasObs],
    ["Anúncio", ficha.descricaoAnuncios],
    ["Comentário interno", ficha.comentarioInterno]
  ].filter(([, t]) => t);

  const informacoes = (
    <>
      <Secao titulo="Imóvel">
        <div className={GRADE}>
          <Campo label="Tipo de imóvel" valor={imovel.tipo_imovel} />
          <Campo label="Rua" valor={[imovel.rua, imovel.n_predial].filter(Boolean).join(", ")} />
          <Campo label="Complemento" valor={imovel.complemento} />
          <Campo label="Bairro" valor={imovel.bairro} />
          <Campo label="Cidade" valor={imovel.cidades?.nome} />
          <Campo label="CEP" valor={imovel.cep} />
          <Campo label="Inscrição municipal" valor={imovel.inscricao ? formatInscricao(imovel.inscricao) : null} />
          <Campo label="Matrícula" valor={imovel.matricula} />
          <Campo
            label="Anúncio no site"
            valor={
              imovel.anuncio_url ? (
                <a href={imovel.anuncio_url} target="_blank" rel="noreferrer" className="text-primary font-semibold hover:underline">
                  {imovel.anuncio_id ?? "Abrir anúncio"} →
                </a>
              ) : (
                imovel.anuncio_id
              )
            }
          />
        </div>
        {linkDoImovel && <div className="mt-3 text-xs">{linkDoImovel}</div>}
      </Secao>
      <Secao titulo="Proprietários" subtitulo={proprietarios.length > 1 ? "Todos assinam o documento" : undefined}>
        <div className={GRADE}>
          {proprietarios.map((p, n) => (
            <Campo key={n} label={n === 0 ? "Cliente principal" : "Assina junto"} valor={p} />
          ))}
        </div>
      </Secao>
      <Secao titulo="Contrato e chave">
        <div className={GRADE}>
          <Campo label="Etapa no quadro" valor={labelColuna(gestao.coluna)} />
          <Campo label="Corretor responsável" valor={corretor} />
          <Campo label="Valor de venda" valor={valor} />
          <Campo label="Honorários" valor={honorario} />
          <Campo label="Prazo" valor={gestao.prazo_gestao_dias ? `${gestao.prazo_gestao_dias} dias` : null} />
          <Campo label="Data do contrato" valor={gestao.data_assinatura ? formatDataCalendario(gestao.data_assinatura) : null} />
          <Campo label="Chave" valor={chaveCom} />
          <Campo label="Cadastrado em" valor={formatData(gestao.created_at)} />
        </div>
      </Secao>
      {ehCaptacao && (
        <Secao titulo="Ficha de captação" subtitulo="Características marcadas pelo corretor">
          {escolhas.length + campos.length + grupos.length + textos.length === 0 ? (
            <p className="text-xs text-gray-400">Nenhuma característica marcada.</p>
          ) : (
            <div className="flex flex-col gap-3">
              <div className={GRADE}>
                {escolhas.map((e) => (
                  <Campo key={e.id} label={e.rotulo} valor={(ficha.escolhas[e.id] ?? []).join(", ")} />
                ))}
                {campos.map((c) => (
                  <Campo key={c.id} label={c.rotulo} valor={ficha.campos[c.id]} />
                ))}
              </div>
              {grupos.map((g) => (
                <Campo key={g.id} label={g.titulo} valor={(ficha.grupos[g.id] ?? []).join(", ")} />
              ))}
              {textos.map(([rotulo, texto]) => (
                <Campo key={rotulo} label={rotulo as string} valor={<span className="whitespace-pre-wrap font-normal">{texto}</span>} />
              ))}
            </div>
          )}
        </Secao>
      )}
    </>
  );

  const abas: AbaEtiqueta[] = [
    { id: "informacoes", rotulo: "Informações", conteudo: informacoes },
    { id: "documento", rotulo: ehCaptacao ? "Ficha e assinatura" : "Contrato e assinatura", conteudo: documento },
    { id: "estudo", rotulo: "Estudo de mercado", conteudo: estudo },
    ...(mensagens ? [{ id: "mensagens", rotulo: "Mensagens", conteudo: mensagens }] : []),
    ...(acompanhamento ? [{ id: "acompanhamento", rotulo: "Atividades e notas", conteudo: acompanhamento }] : []),
    { id: "historico", rotulo: historico.length ? `Histórico (${historico.length})` : "Histórico", conteudo: <ImovelHistorico itens={historico} subtitulo={`Tudo o que aconteceu com esta ${(TIPO_GESTAO_LABEL[gestao.tipo] ?? "gestão").toLowerCase()}`} /> }
  ];

  return (
    <EtiquetaAbas
      key={versao}
      chave={chave}
      titulo={titulo}
      selo={labelColuna(gestao.coluna)}
      subtitulo={[tipo, corretor ? `Corretor: ${corretor}` : null].filter(Boolean).join(" · ")}
      resumo={
        <>
          <Campo label="Id" valor={gestao.id_legado ?? gestao.id.slice(0, 8)} />
          <Campo label="Tipo" valor={TIPO_GESTAO_LABEL[gestao.tipo] ?? "Gestão"} />
          <Campo label="Cliente" valor={proprietarios[0]} />
          <Campo label="Valor de venda" valor={valor} />
          <Campo label="Honorários" valor={honorario} />
          <Campo label="Chave" valor={chaveCom} />
        </>
      }
      abas={abas}
      edicao={edicao}
      abaInicial={abaInicial}
    />
  );
}
