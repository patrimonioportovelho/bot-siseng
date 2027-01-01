"use client";

// Documento da ficha de captação / contrato de gestão: editar antes de gerar, enviar para assinatura (Clicksign ou fora
// dela) e acompanhar. Usado no portal do corretor e na ficha da gestão no administrativo.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { EditorDocumento } from "@/components/editor-contrato";
import { supabaseBrowser, BUCKET_DOCUMENTOS_PORTAL } from "@/lib/supabase-browser";
import { FORMAS_FORA, type Baixa, type FormaFora, type SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";
import type { GestaoDocTela } from "@/lib/gestoes/documento";
import {
  abrirAssinadoGestaoAction,
  abrirVersaoGestaoAction,
  atualizarAssinaturaGestaoAction,
  baixaPessoaGestaoAction,
  baixaTotalGestaoAction,
  cancelarEnvioGestaoAction,
  enviarGestaoAction,
  gerarDefinitivoGestaoAction,
  lerTextoGestaoAction,
  linkClienteGestaoAction,
  prepararAnexoAssinadoAction,
  prepararDocumentoAction,
  reabrirGestaoAction,
  reenviarConvitesGestaoAction,
  salvarEdicaoGestaoAction
} from "@/app/gestoes/documento-actions";

const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
const BTN_PRINCIPAL = `${BTN} bg-primary text-white`;
const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;
const CAMPO = "w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-primary bg-white";

const STATUS: Record<string, string> = {
  sem_documento: "Ainda não preparado",
  em_edicao: "Em edição",
  definitivo: "Pronto para assinatura",
  em_assinatura: "Aguardando assinaturas",
  assinado: "Assinado"
};
const EVENTO: Record<string, string> = {
  aberto: "abriu o documento",
  minuta_gerada: "gerou o documento a partir do cadastro",
  minuta_editada: "editou o texto",
  definitivo_gerado: "gerou o documento para assinatura",
  reaberto: "reabriu para edição",
  versao_aberta: "abriu o arquivo",
  link_gerado: "gerou o link para o cliente",
  enviado_assinatura: "enviou para assinatura",
  convites_reenviados: "reenviou os convites",
  envio_cancelado: "cancelou o envio",
  assinou: "assinatura recebida",
  recusou: "recusou assinar",
  baixa_manual: "deu baixa de uma assinatura",
  clicksign_concluido: "assinaturas da Clicksign concluídas",
  assinado_clicksign: "documento assinado",
  assinado_manual: "informou que foi assinado",
  assinaturas_completas: "completou as assinaturas"
};

const dia = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Porto_Velho", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const diaLocal = (v: string) => (v.length === 10 ? dia(v) : dataHora(v));

function detalhe(d: Record<string, unknown>): string {
  const partes: string[] = [];
  if (d.versao) partes.push(`versão ${d.versao}`);
  if (typeof d.signatario === "string") partes.push(d.signatario);
  if (typeof d.como === "string") partes.push(d.como);
  if (Array.isArray(d.trechos) && d.trechos.length) partes.push(`alterou: ${d.trechos.slice(0, 6).join(", ")}`);
  if (typeof d.vence === "string") partes.push(`vence em ${dia(d.vence)}`);
  if (d.moveu_para) partes.push("card foi para Gestão Ativa");
  if (typeof d.status_novo === "string") partes.push(`status passou para ${d.status_novo}`);
  return partes.join(" · ");
}

type Area = "portal" | "admin";

const ACOES_GESTAO = {
  abrirAssinadoGestaoAction,
  abrirVersaoGestaoAction,
  atualizarAssinaturaGestaoAction,
  baixaPessoaGestaoAction,
  baixaTotalGestaoAction,
  cancelarEnvioGestaoAction,
  enviarGestaoAction,
  gerarDefinitivoGestaoAction,
  lerTextoGestaoAction,
  linkClienteGestaoAction,
  prepararAnexoAssinadoAction,
  prepararDocumentoAction,
  reabrirGestaoAction,
  reenviarConvitesGestaoAction,
  salvarEdicaoGestaoAction
};
type SemAreaEId<F> = F extends (area: Area, id: string, ...resto: infer R) => infer T ? (...resto: R) => T : never;
// As ações do documento, já sem "quem" e "qual": a ficha e o contrato de gestão usam as da gestão; o contrato de
// associação do corretor passa as dele (ver components/contrato-associacao.tsx).
export type AcoesDocumento = { [K in keyof typeof ACOES_GESTAO]: SemAreaEId<(typeof ACOES_GESTAO)[K]> };
function acoesDaGestao(area: Area, gestaoId: string): AcoesDocumento {
  const f = (fn: (area: Area, id: string, ...r: never[]) => unknown) => (...r: unknown[]) => (fn as (...x: unknown[]) => unknown)(area, gestaoId, ...r);
  return Object.fromEntries(Object.entries(ACOES_GESTAO).map(([k, fn]) => [k, f(fn as never)])) as unknown as AcoesDocumento;
}

type BaixaAberta = { indice: number | null; nome: string };
type Resposta = { ok: true; aviso?: string; url?: string } | { ok: false; erro: string };

export function GestaoDocumento({ area, gestaoId, dados, podeEditar, abrirEditor = false, acoes }: { area: Area; gestaoId: string; dados: GestaoDocTela; podeEditar: boolean; abrirEditor?: boolean; acoes?: AcoesDocumento }) {
  const router = useRouter();
  const A = acoes ?? acoesDaGestao(area, gestaoId);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [msg, setMsg] = useState("");
  const [editor, setEditor] = useState<{ versaoId: string; numero: number; somenteLeitura: boolean } | null>(null);
  const [envio, setEnvio] = useState<SignatarioGestaoForm[] | null>(null);
  const [baixa, setBaixa] = useState<BaixaAberta | null>(null);
  const [verAlteracoes, setVerAlteracoes] = useState(false);
  const [verAnteriores, setVerAnteriores] = useState(false);
  const [verHistorico, setVerHistorico] = useState(false);
  const [link, setLink] = useState("");

  const { status } = dados;
  const atual = dados.versoes[0];
  const assinatura = dados.assinatura;
  const distrato = dados.modo === "distrato";
  const associacao = dados.modo === "associacao" || distrato;
  const administracao = dados.modo === "administracao";
  const ficha = dados.modelo === "ficha_captacao";
  const emEdicao = status === "em_edicao";

  // chegando do formulário, o editor já abre no texto recém-gerado
  useEffect(() => {
    if (abrirEditor && podeEditar && emEdicao && atual) setEditor({ versaoId: atual.id, numero: atual.numero, somenteLeitura: false });
    // só na primeira montagem
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function rodar(fn: () => Promise<Resposta>, sucesso?: string) {
    setErro("");
    setMsg("");
    setOcupado(true);
    try {
      const r = await fn();
      if (!r.ok) setErro(r.erro);
      else {
        setMsg(r.aviso ?? sucesso ?? "");
        router.refresh();
      }
      return r;
    } catch {
      setErro("Não foi possível concluir agora. Confira a conexão e atualize a página antes de repetir.");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  // a janela abre no clique (senão o navegador bloqueia) e recebe o endereço depois
  async function abrirArquivo(fn: () => Promise<Resposta>) {
    const janela = window.open("", "_blank");
    setErro("");
    const r = await fn().catch(() => null);
    if (r?.ok && r.url) {
      if (janela) janela.location.href = r.url;
      else window.location.href = r.url;
    } else {
      janela?.close();
      setErro(r && !r.ok ? r.erro : "Não consegui abrir o arquivo agora.");
    }
  }

  const editarTexto = () => atual && setEditor({ versaoId: atual.id, numero: atual.numero, somenteLeitura: !(emEdicao && podeEditar) });

  async function copiarLink() {
    const r = await rodar(() => A.linkClienteGestaoAction());
    if (r?.ok && r.url) {
      setLink(r.url);
      await navigator.clipboard.writeText(r.url).then(() => setMsg("Link copiado. Vale por 72 horas."), () => undefined);
    }
  }

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-bold text-gray-900">{dados.titulo}</h2>
        <span className={`text-[10px] font-bold rounded-full border px-2 py-0.5 ${status === "assinado" ? "bg-green-50 text-green-700 border-green-200" : status === "em_assinatura" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-gray-50 text-gray-600 border-gray-200"}`}>
          {STATUS[status] ?? status}
        </span>
      </div>

      {status === "assinado" && (
        <div className="text-xs bg-green-50 border border-green-200 rounded-lg p-3 text-green-900">
          Assinado em <strong>{dados.assinadoEm ? dia(dados.assinadoEm) : "—"}</strong>
          {dados.assinadoObs ? ` (${dados.assinadoObs})` : ""}. {associacao || administracao ? null : dados.vence ? <>Prazo de {dados.prazoDias} dias, vence em <strong>{dia(dados.vence)}</strong> (já está na agenda).</> : "Sem prazo informado, então não há vencimento na agenda."}
        </div>
      )}

      {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
      {msg && <div className="text-xs text-gray-700 bg-gray-50 border border-gray-200 rounded-lg p-3">{msg}</div>}

      {atual && (
        <div className="border border-gray-200 rounded-lg p-3 flex flex-col gap-2">
          <div className="text-xs text-gray-800 font-semibold">
            {atual.tipo === "definitivo" ? "Documento para assinatura" : "Texto atual"} (versão {atual.numero})
            <span className="font-normal text-gray-500">
              {" "}
              · {atual.por ?? "—"} · {dataHora(atual.em)}
            </span>
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="button" className={BTN_NEUTRO} onClick={editarTexto}>
              {emEdicao && podeEditar ? "Editar texto" : "Ver texto"}
            </button>
            <button type="button" className={BTN_NEUTRO} onClick={() => void abrirArquivo(() => A.abrirVersaoGestaoAction(atual.id, "pdf"))}>
              PDF
            </button>
            <button type="button" className={BTN_NEUTRO} onClick={() => void abrirArquivo(() => A.abrirVersaoGestaoAction(atual.id, "docx"))}>
              Word
            </button>
            {podeEditar && status !== "assinado" && (
              <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={() => void copiarLink()}>
                Link para o cliente
              </button>
            )}
            {dados.versoes.length > 1 && (
              <button type="button" className="text-[11px] text-gray-500 underline ml-auto" onClick={() => setVerAnteriores((v) => !v)}>
                {verAnteriores ? "Esconder versões anteriores" : `Versões anteriores (${dados.versoes.length - 1})`}
              </button>
            )}
          </div>
          {link && <input readOnly className={CAMPO} value={link} onFocus={(e) => e.target.select()} />}
          {verAnteriores &&
            dados.versoes.slice(1).map((v) => (
              <div key={v.id} className="flex items-center gap-2 flex-wrap text-[11px] text-gray-500 border-t border-gray-100 pt-2">
                <span className="flex-1">
                  Versão {v.numero} · {v.por ?? "—"} · {dataHora(v.em)}
                </span>
                <button type="button" className={BTN_NEUTRO} onClick={() => setEditor({ versaoId: v.id, numero: v.numero, somenteLeitura: true })}>
                  Ver texto
                </button>
                <button type="button" className={BTN_NEUTRO} onClick={() => void abrirArquivo(() => A.abrirVersaoGestaoAction(v.id, "pdf"))}>
                  PDF
                </button>
              </div>
            ))}
        </div>
      )}

      {dados.alteracoes.length > 0 && (
        <div className="text-xs">
          <button type="button" className="text-gray-700 underline" onClick={() => setVerAlteracoes((v) => !v)}>
            {verAlteracoes ? "Esconder" : "Ver"} o que mudou em relação ao padrão RE/MAX ({dados.trechos.join(", ")})
          </button>
          {verAlteracoes && (
            <div className="mt-2 flex flex-col gap-2">
              {dados.alteracoes.map((a, i) => (
                <div key={i} className="border-l-2 border-gray-300 pl-3">
                  {a.antes && <div className="text-gray-400 line-through">{a.antes}</div>}
                  {a.depois ? <div className="text-gray-800">{a.depois}</div> : <div className="text-gray-500 italic">(parágrafo removido)</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {assinatura && (status === "em_assinatura" || status === "assinado") && (
        <div className="border border-gray-200 rounded-lg p-3 flex flex-col gap-2">
          <div className="text-xs font-semibold text-gray-800">Assinaturas</div>
          {assinatura.aviso && status !== "assinado" && <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">{assinatura.aviso}</div>}
          {assinatura.signatarios.map((s, i) => (
            <div key={i} className="flex items-center gap-2 flex-wrap text-xs border-t border-gray-100 pt-2">
              <span className="flex-1 min-w-[180px] text-gray-800">
                {s.nome} <span className="text-[11px] text-gray-500">· {s.papel}</span>
              </span>
              <span className={`text-[11px] ${s.assinado_em ? "text-green-700" : s.recusou ? "text-red-700" : "text-gray-500"}`}>
                {s.assinado_em
                  ? `✓ assinou em ${diaLocal(s.assinado_em)}${s.como ? ` · ${FORMAS_FORA[s.como]}` : " · Clicksign"}`
                  : s.recusou
                    ? `recusou: ${s.recusou}`
                    : s.fora
                      ? "assina fora da Clicksign — falta a baixa"
                      : "aguardando na Clicksign"}
              </span>
              {s.comprovante && (
                <button type="button" className={BTN_NEUTRO} onClick={() => void abrirArquivo(() => A.abrirAssinadoGestaoAction(i))}>
                  Anexo
                </button>
              )}
              {!s.assinado_em && status === "em_assinatura" && podeEditar && (
                <button type="button" className={BTN_NEUTRO} onClick={() => setBaixa({ indice: i, nome: s.nome })}>
                  Assinou fora
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {podeEditar && (
        <div className="flex gap-2 flex-wrap items-center">
          {(status === "sem_documento" || (emEdicao && !atual)) && (
            <button type="button" className={BTN_PRINCIPAL} disabled={ocupado} onClick={() => void rodar(() => A.prepararDocumentoAction())}>
              Preparar documento
            </button>
          )}
          {emEdicao && atual && (
            <>
              <button type="button" className={BTN_PRINCIPAL} disabled={ocupado} onClick={() => void rodar(() => A.gerarDefinitivoGestaoAction(), "Documento gerado. Agora envie para assinatura.")}>
                Gerar documento para assinatura
              </button>
              <button
                type="button"
                className={BTN_NEUTRO}
                disabled={ocupado}
                title="Use depois de corrigir o cadastro. As edições feitas no texto são descartadas."
                onClick={() => window.confirm("Refazer o texto a partir do cadastro? As edições feitas no texto serão descartadas (as versões antigas continuam guardadas).") && void rodar(() => A.prepararDocumentoAction(), "Texto refeito a partir do cadastro.")}
              >
                Refazer do cadastro
              </button>
            </>
          )}
          {status === "definitivo" && (
            <>
              <button type="button" className={BTN_PRINCIPAL} disabled={ocupado} onClick={() => setEnvio(dados.sugeridos.map((s) => ({ ...s })))}>
                Enviar para assinatura
              </button>
              <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={() => void rodar(() => A.reabrirGestaoAction())}>
                Reabrir para editar
              </button>
            </>
          )}
          {status === "em_assinatura" && assinatura?.temEnvelope && (
            <>
              <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={() => void rodar(() => A.atualizarAssinaturaGestaoAction(), "Situação atualizada.")}>
                Atualizar situação
              </button>
              <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={() => void rodar(() => A.reenviarConvitesGestaoAction(), "Convites reenviados.")}>
                Reenviar convites
              </button>
            </>
          )}
          {status === "em_assinatura" && (
            <button
              type="button"
              className="text-xs text-gray-500 hover:text-red-700 underline ml-auto"
              disabled={ocupado}
              onClick={() => window.confirm("Cancelar o envio? Quem já assinou pela Clicksign terá de assinar de novo num próximo envio.") && void rodar(() => A.cancelarEnvioGestaoAction(), "Envio cancelado.")}
            >
              Cancelar envio
            </button>
          )}
          {["sem_documento", "em_edicao", "definitivo"].includes(status) && (
            <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={() => setBaixa({ indice: null, nome: "" })}>
              Já foi assinado (gov, certificado ou papel)
            </button>
          )}
        </div>
      )}
      {podeEditar && emEdicao && atual && <p className="text-[11px] text-gray-500">Revise o texto antes. O que você alterar fica registrado com o seu nome.</p>}
      {assinatura?.temArquivo && status === "assinado" && (
        <div>
          <button type="button" className={BTN_NEUTRO} onClick={() => void abrirArquivo(() => A.abrirAssinadoGestaoAction(null))}>
            Abrir o documento assinado
          </button>
        </div>
      )}

      {dados.eventos.length > 0 && (
        <div className="text-xs">
          <button type="button" className="text-[11px] text-gray-500 underline" onClick={() => setVerHistorico((v) => !v)}>
            {verHistorico ? "Esconder histórico" : "Ver histórico"}
          </button>
          {verHistorico && (
            <ol className="mt-2 flex flex-col gap-1">
              {dados.eventos.map((e) => (
                <li key={e.seq} className="text-[11px] text-gray-600">
                  <span className="text-gray-400">{dataHora(e.ts)}</span> — <strong>{e.quem ?? "sistema"}</strong> {EVENTO[e.tipo] ?? e.tipo}
                  {detalhe(e.detalhe) && <span className="text-gray-500"> ({detalhe(e.detalhe)})</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {editor && (
        <Editor
          A={A}
          {...editor}
          aoFechar={() => setEditor(null)}
          aoSalvar={() => {
            setEditor(null);
            setMsg("Nova versão salva.");
            router.refresh();
          }}
        />
      )}

      {envio && (
        <Envio
          lista={envio}
          mudar={setEnvio}
          modo={distrato ? "distrato" : associacao ? "associacao" : administracao ? "administracao" : ficha ? "ficha" : "gestao"}
          representantes={dados.representantes ?? []}
          teste={dados.clicksign.teste}
          configurado={dados.clicksign.configurado}
          ocupado={ocupado}
          erro={erro}
          fechar={() => setEnvio(null)}
          enviar={async () => {
            const r = await rodar(() => A.enviarGestaoAction(envio), "Enviado para assinatura.");
            if (r?.ok) setEnvio(null);
          }}
        />
      )}

      {baixa && (
        <ModalBaixa
          A={A}
          associacao={associacao}
          distrato={distrato}
          administracao={administracao}
          alvo={baixa}
          fechar={() => setBaixa(null)}
          concluir={async (b) => {
            const r = baixa.indice === null ? await A.baixaTotalGestaoAction(b) : await A.baixaPessoaGestaoAction(baixa.indice, b);
            if (r.ok) {
              setBaixa(null);
              setMsg("Assinatura registrada.");
              router.refresh();
            }
            return r;
          }}
        />
      )}
    </section>
  );
}

function Editor({ A, versaoId, numero, somenteLeitura, aoFechar, aoSalvar }: { A: AcoesDocumento; versaoId: string; numero: number; somenteLeitura: boolean; aoFechar: () => void; aoSalvar: () => void }) {
  const [paragrafos, setParagrafos] = useState<{ texto: string; fixo: boolean }[] | null>(null);
  const [erroCarga, setErroCarga] = useState("");

  useEffect(() => {
    let vivo = true;
    void A.lerTextoGestaoAction(versaoId).then((r) => {
      if (!vivo) return;
      if (r.ok) setParagrafos(r.paragrafos);
      else setErroCarga(r.erro);
    });
    return () => {
      vivo = false;
    };
    // as ações não mudam de verdade entre renderizações; só a versão pede nova leitura
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versaoId]);

  return (
    <EditorDocumento
      semPin
      numero={numero}
      somenteLeitura={somenteLeitura}
      paragrafos={paragrafos}
      erroCarga={erroCarga}
      aoFechar={aoFechar}
      salvar={async (itens) => {
        const r = await A.salvarEdicaoGestaoAction(numero, itens);
        if (r.ok) aoSalvar();
        return r.ok ? { ok: true } : r;
      }}
    />
  );
}

// Conferência de quem assina antes do envio. "Assina fora" = não recebe convite; a baixa é dada depois, com o anexo.
function Envio({
  lista,
  mudar,
  modo,
  representantes,
  teste,
  configurado,
  ocupado,
  erro,
  fechar,
  enviar
}: {
  lista: SignatarioGestaoForm[];
  mudar: (l: SignatarioGestaoForm[]) => void;
  modo: "ficha" | "gestao" | "associacao" | "distrato" | "administracao";
  representantes: SignatarioGestaoForm[];
  teste: boolean;
  configurado: boolean;
  ocupado: boolean;
  erro: string;
  fechar: () => void;
  enviar: () => Promise<void>;
}) {
  const trocar = (i: number, p: Partial<SignatarioGestaoForm>) => mudar(lista.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const ficha = modo === "ficha";
  const incluir = (papel: string, role: string) => mudar([...lista, { nome: "", email: "", cpf: "", telefone: "", nascimento: "", papel, role, canal: "email" }]);
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-3" role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[92vh] flex flex-col">
        <div className="px-5 py-3 border-b border-gray-200">
          <h4 className="text-base font-bold text-gray-900">Enviar para assinatura</h4>
          <p className="text-[11px] text-gray-500">
            {modo === "ficha" ? "Na ficha de captação assinam só os proprietários." : modo === "distrato" ? "No distrato assinam o associado e a JV. Quando todos assinarem, o cadastro passa para Inativo." : modo === "associacao" ? "No contrato de associação assinam o corretor e a JV, e o texto prevê duas testemunhas." : modo === "administracao" ? "No contrato de administração assinam o(s) proprietário(s) e a JV como administradora; o texto prevê duas testemunhas. Quando todos assinarem, o que estiver em Captação passa para Ativo." : "No contrato de gestão a JV sempre assina como contratada."} Confira os dados: o convite sai direto para cada pessoa.
            {teste && " (Ambiente de testes da Clicksign.)"}
          </p>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3 flex flex-col gap-3">
          {lista.map((s, i) => (
            <div key={i} className="border border-gray-200 rounded-lg p-3 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-gray-600">{s.papel}</span>
                {!(!ficha && s.papel.includes("JV")) && (
                  <button type="button" className="text-[11px] text-gray-500 underline" onClick={() => mudar(lista.filter((_, k) => k !== i))}>
                    tirar da lista
                  </button>
                )}
              </div>
              {!ficha && s.papel.includes("JV") && representantes.length > 0 && (
                <label className="text-[11px] text-gray-700 flex flex-col gap-1">
                  Quem assina pela JV
                  <select
                    className={CAMPO}
                    value={representantes.find((r) => r.cpf === s.cpf)?.cpf ?? ""}
                    onChange={(e) => {
                      const r = representantes.find((x) => x.cpf === e.target.value);
                      if (r) trocar(i, { email: r.email, cpf: r.cpf, telefone: r.telefone, nascimento: r.nascimento, canal: r.canal, fora: false });
                    }}
                  >
                    <option value="" disabled>
                      Outra pessoa (preencha abaixo)
                    </option>
                    {representantes.map((r) => (
                      <option key={r.cpf} value={r.cpf}>
                        {r.nome} · {r.email}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <input className={CAMPO} placeholder="Nome e sobrenome" value={s.nome} onChange={(e) => trocar(i, { nome: e.target.value })} />
              <label className="text-[11px] text-gray-700 flex items-center gap-2">
                <input type="checkbox" checked={!!s.fora} onChange={(e) => trocar(i, { fora: e.target.checked })} />
                Assina fora da Clicksign (gov.br, certificado ou papel)
              </label>
              {!s.fora && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input className={CAMPO} placeholder="E-mail" value={s.email} onChange={(e) => trocar(i, { email: e.target.value })} />
                  <input className={CAMPO} placeholder="WhatsApp com DDD" inputMode="tel" value={s.telefone} onChange={(e) => trocar(i, { telefone: e.target.value })} />
                  <input className={CAMPO} placeholder="CPF" inputMode="numeric" value={s.cpf} onChange={(e) => trocar(i, { cpf: e.target.value })} />
                  <select className={CAMPO} value={s.canal} onChange={(e) => trocar(i, { canal: e.target.value as "email" | "whatsapp" })}>
                    <option value="email">Recebe por e-mail</option>
                    <option value="whatsapp">Recebe por WhatsApp</option>
                  </select>
                </div>
              )}
            </div>
          ))}
          <div className="flex gap-2 flex-wrap">
            {modo !== "associacao" && modo !== "distrato" && (
              <button type="button" className={BTN_NEUTRO} onClick={() => incluir(ficha || modo === "administracao" ? "Proprietário(a)" : "Contratante", "sign")}>
                + {ficha || modo === "administracao" ? "Proprietário" : "Contratante"}
              </button>
            )}
            {!ficha && modo !== "distrato" && (
              <button type="button" className={BTN_NEUTRO} onClick={() => incluir("Testemunha", "witness")}>
                + Testemunha
              </button>
            )}
          </div>
        </div>
        <div className="px-5 py-3 border-t border-gray-200 flex flex-col gap-2">
          {!configurado && <p className="text-[11px] text-amber-800">A Clicksign não está configurada: só dá para registrar quem assina fora dela.</p>}
          {erro && <p className="text-xs text-red-700">{erro}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={fechar}>
              Voltar
            </button>
            <button type="button" className={BTN_PRINCIPAL} disabled={ocupado || !lista.length} onClick={() => void enviar()}>
              {ocupado ? "Enviando..." : "Confirmar e enviar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ModalBaixa({ A, associacao, distrato, administracao, alvo, fechar, concluir }: { A: AcoesDocumento; associacao: boolean; distrato: boolean; administracao: boolean; alvo: BaixaAberta; fechar: () => void; concluir: (b: Baixa) => Promise<Resposta> }) {
  const [como, setComo] = useState<FormaFora>("gov");
  const [data, setData] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function gravar() {
    if (!arquivo) return;
    setErro("");
    setOcupado(true);
    try {
      const preparo = await A.prepararAnexoAssinadoAction(arquivo.name);
      if (!preparo.ok) return setErro(preparo.erro);
      const { error } = await supabaseBrowser().storage.from(BUCKET_DOCUMENTOS_PORTAL).uploadToSignedUrl(preparo.caminho, preparo.token, arquivo, { contentType: arquivo.type });
      if (error) return setErro(`Falha ao enviar o anexo: ${error.message}`);
      const r = await concluir({ como, data, caminho: preparo.caminho });
      if (!r.ok) setErro(r.erro);
    } catch {
      setErro("Não foi possível concluir agora. Atualize a página e confira antes de repetir.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
        <h4 className="text-base font-bold text-gray-900">{alvo.indice === null ? "Já foi assinado" : `${alvo.nome} assinou fora`}</h4>
        <p className="text-xs text-gray-600">
          {alvo.indice === null
            ? distrato
              ? "Use quando todos já assinaram sem a Clicksign. O distrato fica registrado como assinado e o cadastro passa para Inativo."
              : associacao
              ? "Use quando todos já assinaram sem a Clicksign. O contrato fica registrado como assinado na data informada."
              : administracao
              ? "Use quando todos já assinaram sem a Clicksign. A data vai para a administração e o que estiver em Captação passa para Ativo."
              : "Use quando todos já assinaram sem a Clicksign. O prazo passa a contar da data informada e o card vai para Gestão Ativa do Imóvel."
            : "A pessoa sai do envio da Clicksign (se ainda não assinou) e fica registrada como assinada pela forma informada."}
        </p>
        <label className="text-xs text-gray-600">
          Como foi assinado
          <select className={`${CAMPO} mt-1`} value={como} onChange={(e) => setComo(e.target.value as FormaFora)}>
            {Object.entries(FORMAS_FORA).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-gray-600">
          {alvo.indice === null ? "Data da última assinatura" : "Data da assinatura"}
          <input type="date" className={`${CAMPO} mt-1`} value={data} onChange={(e) => setData(e.target.value)} />
        </label>
        <label className="text-xs text-gray-600">
          Documento assinado (PDF ou foto, obrigatório)
          <input type="file" accept=".pdf,.jpg,.jpeg,.png" className="mt-1 block w-full text-xs" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
        {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
        <div className="flex justify-end gap-2">
          <button type="button" className={BTN_NEUTRO} disabled={ocupado} onClick={fechar}>
            Voltar
          </button>
          <button type="button" className={BTN_PRINCIPAL} disabled={ocupado || !data || !arquivo} onClick={() => void gravar()}>
            {ocupado ? "Gravando..." : "Confirmar assinatura"}
          </button>
        </div>
      </div>
    </div>
  );
}
