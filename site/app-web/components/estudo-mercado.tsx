"use client";

// Aba "Estudo de mercado" da etiqueta da captação/gestão, no portal do corretor e no administrativo.
import { useEffect, useRef, useState } from "react";
import { AmostraForm, BTN_NEUTRO, BTN_PRINCIPAL, CAMPO, Rotulado, reduzirFoto, type AmostraInicial } from "@/components/amostra-form";
import { Secao } from "@/components/etiqueta-campos";
import { botaoDeCaptura, lerAnuncio, type DadosDoAnuncio } from "@/lib/acm/anuncio";
import { FAIXAS, ROTULO_BASE, areaDe, calcular, destoa, valorPorM2, type Base, type Faixa } from "@/lib/acm/calculo";
import { CHAVE_ULTIMO_ESTUDO, numeroDigitado, paraCampo } from "@/lib/acm/opcoes";
import type { AmostraTela, EstudoTela } from "@/lib/acm/dados";
import { formatMoeda } from "@/lib/format";
import {
  apagarAmostraAction,
  buscarBancoAction,
  buscarDoSistemaAction,
  incluirAmostraAction,
  lerAnuncioAction,
  moverAmostraAction,
  salvarAmostraAction,
  salvarEstudoAction,
  salvarImovelDoEstudoAction,
  tirarAmostraAction,
  type DoSistema
} from "@/app/gestoes/estudo-actions";

type Area = "portal" | "admin";
type Entrada = "link" | "texto" | "banco" | "sistema" | null;

const doAnuncio = (d: DadosDoAnuncio): AmostraInicial => ({ ...d, anunciado_em: d.anunciado_em || null, foto_url: d.foto || null });

const resumo = (x: { area_construida: number | null; area_total: number | null; dormitorios: number | null; banheiros: number | null; vagas: number | null }) =>
  [
    x.area_construida ? `${paraCampo(x.area_construida)} m² construídos` : "",
    x.area_total ? `${paraCampo(x.area_total)} m² totais` : "",
    x.dormitorios != null ? `${x.dormitorios} dorm.` : "",
    x.banheiros != null ? `${x.banheiros} banh.` : "",
    x.vagas != null ? `${x.vagas} vaga(s)` : ""
  ]
    .filter(Boolean)
    .join(" · ");

function Foto({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-16 w-24 object-cover rounded-lg border border-gray-200 shrink-0" />
  ) : (
    <div className="h-16 w-24 rounded-lg bg-gray-100 text-[10px] text-gray-400 flex items-center justify-center shrink-0">Sem foto</div>
  );
}

export function EstudoMercado({ area, gestaoId, dados }: { area: Area; gestaoId: string; dados: EstudoTela }) {
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState("");
  const [entrada, setEntrada] = useState<Entrada>(null);
  const [form, setForm] = useState<AmostraInicial | null>(null);

  const [base, setBase] = useState<Base>(dados.base);
  const [pct, setPct] = useState<Record<Faixa, string>>(() => Object.fromEntries(FAIXAS.map((f) => [f.id, paraCampo(dados.pct[f.id])])) as Record<Faixa, string>);
  const [valor, setValor] = useState<Record<Faixa, string>>(() => Object.fromEntries(FAIXAS.map((f) => [f.id, paraCampo(dados.valor[f.id])])) as Record<Faixa, string>);
  const [mostrar, setMostrar] = useState(dados.mostrar);
  const [como, setComo] = useState(dados.apresentar_como);
  const [presente, setPresente] = useState(dados.apresentar_parceiro_id);
  const [conclusao, setConclusao] = useState(dados.conclusao);

  const areaImovel = areaDe(dados.imovel, base);
  const pctNum = Object.fromEntries(
    FAIXAS.map((f) => {
      const n = Number(pct[f.id].replace("−", "-").replace(",", "."));
      return [f.id, pct[f.id].trim() && Number.isFinite(n) ? n : f.pct];
    })
  ) as Record<Faixa, number>;
  const valorNum = Object.fromEntries(FAIXAS.map((f) => [f.id, numeroDigitado(valor[f.id])])) as Record<Faixa, number | null>;
  const conta = calcular({ amostras: dados.amostras, base, area: areaImovel, pct: pctNum, valor: valorNum, mostrar });

  async function fazer(rotulo: string, fn: () => Promise<{ ok: true } | { ok: false; erro: string }>) {
    setErro("");
    setAviso("");
    setOcupado(rotulo);
    let ok = false;
    try {
      const r = await fn();
      ok = r.ok;
      if (!r.ok) setErro(r.erro);
    } catch {
      setErro("Não foi possível concluir agora. Tente de novo.");
    }
    setOcupado("");
    return ok;
  }

  function dadosDoEstudo() {
    const f = new FormData();
    f.set("base", base);
    for (const x of FAIXAS) {
      f.set(`pct_${x.id}`, pct[x.id]);
      f.set(`valor_${x.id}`, valor[x.id]);
      f.set(`mostrar_${x.id}`, mostrar[x.id] ? "1" : "0");
    }
    f.set("apresentar_como", como);
    f.set("apresentar_parceiro_id", presente);
    f.set("conclusao", conclusao);
    return f;
  }
  const salvarEstudo = () => fazer("estudo", () => salvarEstudoAction(area, gestaoId, dadosDoEstudo()));

  useEffect(() => {
    try {
      window.localStorage.setItem(CHAVE_ULTIMO_ESTUDO, gestaoId);
    } catch {
      // sem armazenamento: a pessoa escolhe na lista
    }
  }, [gestaoId]);

  async function gerarPdf() {
    // a janela abre já no clique, senão o navegador bloqueia
    const janela = window.open("", "_blank");
    janela?.document.write("Montando o estudo de mercado...");
    if (await salvarEstudo()) {
      const url = `${area === "portal" ? "/portal/gestao" : "/gestoes"}/${gestaoId}/estudo`;
      if (janela) janela.location.href = url;
      else window.location.href = url;
    } else janela?.close();
  }

  async function salvarImovel(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (await fazer("imovel", async () => salvarImovelDoEstudoAction(area, gestaoId, await reduzirFoto(f)))) setAviso("Dados do imóvel salvos.");
  }

  return (
    <>
      <Secao titulo="Imóvel avaliado" subtitulo={dados.imovel.endereco}>
        <form onSubmit={salvarImovel} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            {(
              [
                ["area_construida", "Área construída (m²)"],
                ["area_total", "Terreno / área total (m²)"],
                ["dormitorios", "Dormitórios"],
                ["suites", "Suítes"],
                ["banheiros", "Banheiros"],
                ["vagas", "Vagas"]
              ] as const
            ).map(([nome, rotulo]) => (
              <Rotulado key={nome} rotulo={rotulo}>
                <input name={nome} inputMode="decimal" defaultValue={paraCampo(dados.imovel[nome])} className={CAMPO} />
              </Rotulado>
            ))}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <Foto url={dados.imovel.fotoUrl} />
            <Rotulado rotulo={dados.imovel.fotoUrl ? "Trocar a foto do imóvel" : "Foto do imóvel"}>
              <input name="foto" type="file" accept="image/*" className="text-xs" />
            </Rotulado>
            <button type="submit" disabled={!!ocupado} className={`${BTN_PRINCIPAL} ml-auto`}>
              {ocupado === "imovel" ? "Salvando..." : "Salvar dados do imóvel"}
            </button>
          </div>
        </form>
      </Secao>

      <Secao titulo={`Amostras comparativas (${dados.amostras.length})`} subtitulo="Imóveis parecidos, anunciados ou vendidos">
        <div className="flex flex-col gap-2">
          {dados.amostras.map((a, i) => {
            const m2 = valorPorM2(a, base);
            return (
              <div key={a.id} className="flex gap-3 border border-gray-200 rounded-lg p-2 items-start flex-wrap sm:flex-nowrap">
                <Foto url={a.fotoUrl} />
                <div className="min-w-0 flex-1 text-xs">
                  <div className="font-semibold text-gray-800 break-words">
                    {i + 1}. {a.endereco}
                  </div>
                  <div className="text-gray-500">{resumo(a)}</div>
                  <div className="text-gray-800 mt-0.5">
                    {formatMoeda(a.valor)} <span className="text-gray-400">({a.valor_tipo})</span>
                    {m2 ? <> · {formatMoeda(m2)} por m²</> : <span className="text-amber-700"> · sem {ROTULO_BASE[base].toLowerCase()}: fica fora da conta</span>}
                  </div>
                  {destoa(m2, conta.mediana, conta.usadas) && <div className="text-amber-700">Destoa das demais: confira se é mesmo parecido.</div>}
                  {a.url && (
                    <a href={a.url} target="_blank" rel="noreferrer" className="text-primary underline">
                      Ver anúncio
                    </a>
                  )}
                </div>
                <div className="flex gap-1 text-[11px] shrink-0">
                  <button type="button" title="Subir" disabled={i === 0 || !!ocupado} onClick={() => fazer("mover", () => moverAmostraAction(area, gestaoId, a.id, -1))} className={BTN_NEUTRO}>
                    ↑
                  </button>
                  <button type="button" title="Descer" disabled={i === dados.amostras.length - 1 || !!ocupado} onClick={() => fazer("mover", () => moverAmostraAction(area, gestaoId, a.id, 1))} className={BTN_NEUTRO}>
                    ↓
                  </button>
                  {a.podeEditar && (
                    <button type="button" onClick={() => setForm(a)} className={BTN_NEUTRO}>
                      Corrigir
                    </button>
                  )}
                  <button type="button" disabled={!!ocupado} onClick={() => fazer("tirar", () => tirarAmostraAction(area, gestaoId, a.id))} className={BTN_NEUTRO}>
                    Tirar
                  </button>
                </div>
              </div>
            );
          })}
          {!dados.amostras.length && <p className="text-xs text-gray-400">Nenhuma amostra ainda. Inclua de 4 a 8 imóveis parecidos.</p>}
        </div>

        <div className="flex gap-2 flex-wrap mt-3">
          {(
            [
              ["texto", "+ Colar o anúncio"],
              ["link", "+ Por link"],
              ["banco", "+ Do banco de amostras"],
              ["sistema", "+ Imóveis do SisEng"]
            ] as const
          ).map(([id, rotulo]) => (
            <button key={id} type="button" onClick={() => { setForm(null); setEntrada(entrada === id ? null : id); }} className={entrada === id ? BTN_PRINCIPAL : BTN_NEUTRO}>
              {rotulo}
            </button>
          ))}
          <button type="button" onClick={() => { setEntrada(null); setForm({}); }} className={BTN_NEUTRO}>
            + Na mão
          </button>
        </div>

        {entrada === "link" && <PorLink area={area} aoLer={(d) => { setForm(doAnuncio(d)); setEntrada(null); }} />}
        {entrada === "texto" && <PorTexto aoLer={(d) => { setForm(doAnuncio(d)); setEntrada(null); }} />}
        {entrada === "banco" && (
          <DoBanco
            area={area}
            gestaoId={gestaoId}
            incluir={(id) => fazer("incluir", () => incluirAmostraAction(area, gestaoId, id))}
            apagar={(id) => fazer("apagar", () => apagarAmostraAction(area, gestaoId, id))}
          />
        )}
        {entrada === "sistema" && (
          <DoSistemaLista
            area={area}
            gestaoId={gestaoId}
            usar={(x) => {
              setForm({ ...x, imovel_id: x.imovelId, tipo_imovel: null });
              setEntrada(null);
            }}
          />
        )}

        {form && (
          <div className="mt-3">
            <AmostraForm
              key={form.id ?? `${form.url ?? ""}${form.endereco ?? ""}`}
              inicial={form}
              aoCancelar={() => setForm(null)}
              aoSalvar={async (f) => {
                const r = await salvarAmostraAction(area, gestaoId, f);
                if (r.ok) setForm(null);
                return r;
              }}
            />
          </div>
        )}
        <BotaoDoNavegador area={area} />
      </Secao>

      <Secao titulo="Valores" subtitulo="Média do preço por m² das amostras, ajustada e multiplicada pela área do imóvel">
        <div className="flex items-end gap-3 flex-wrap mb-3">
          <Rotulado rotulo="Calcular por">
            <select value={base} onChange={(e) => setBase(e.target.value as Base)} className={CAMPO}>
              <option value="construida">Área construída</option>
              <option value="total">Área total</option>
            </select>
          </Rotulado>
          <div className="text-xs text-gray-600 pb-1.5">
            {conta.media ? (
              <>
                Média: <strong>{formatMoeda(conta.media)}</strong> por m² ({conta.usadas} amostra{conta.usadas === 1 ? "" : "s"}) · mediana {formatMoeda(conta.mediana!)}
              </>
            ) : (
              "Inclua amostras para calcular."
            )}
            {!areaImovel && <span className="text-amber-700"> Falta a {ROTULO_BASE[base].toLowerCase()} do imóvel avaliado.</span>}
          </div>
        </div>
        <div className="grid md:grid-cols-3 gap-3">
          {FAIXAS.map((f) => {
            const s = conta.sugestoes.find((x) => x.id === f.id);
            return (
              <div key={f.id} className={`border rounded-lg p-3 flex flex-col gap-2 ${mostrar[f.id] ? "border-primary/40 bg-white" : "border-gray-200 bg-gray-50"}`}>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-800">
                  <input type="checkbox" checked={mostrar[f.id]} onChange={(e) => setMostrar({ ...mostrar, [f.id]: e.target.checked })} />
                  {f.rotulo}
                </label>
                <div className="text-lg font-bold text-primary">{s ? formatMoeda(s.total) : "—"}</div>
                <div className="text-[11px] text-gray-500">{s?.m2 ? `${formatMoeda(s.m2)} por m²` : f.texto}</div>
                <div className="grid grid-cols-2 gap-2">
                  <Rotulado rotulo="% sobre a média">
                    <input value={pct[f.id]} onChange={(e) => setPct({ ...pct, [f.id]: e.target.value })} className={CAMPO} />
                  </Rotulado>
                  <Rotulado rotulo="Ou valor fixo (R$)">
                    <input value={valor[f.id]} onChange={(e) => setValor({ ...valor, [f.id]: e.target.value })} placeholder="automático" inputMode="decimal" className={CAMPO} />
                  </Rotulado>
                </div>
              </div>
            );
          })}
        </div>
      </Secao>

      <Secao titulo="Documento" subtitulo="O que vai para o PDF do proprietário">
        <div className="flex flex-col gap-3">
          <div className="grid md:grid-cols-2 gap-2">
            <Rotulado rotulo="Apresentar em nome de">
              <select value={como} onChange={(e) => setComo(e.target.value as "corretor" | "empresa")} className={CAMPO}>
                <option value="corretor">Um corretor</option>
                <option value="empresa">Da empresa (Imóveis RE/MAX Engimob)</option>
              </select>
            </Rotulado>
            {como === "corretor" && (
              <Rotulado rotulo="Corretor">
                <select value={presente} onChange={(e) => setPresente(e.target.value)} className={CAMPO}>
                  <option value="">—</option>
                  {dados.corretores.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </Rotulado>
            )}
          </div>
          <Rotulado rotulo="Conclusão do estudo (opcional)">
            <textarea rows={4} value={conclusao} onChange={(e) => setConclusao(e.target.value)} maxLength={4000} className={CAMPO} />
          </Rotulado>
          <div className="flex gap-2 justify-end flex-wrap">
            <button type="button" disabled={!!ocupado} onClick={async () => (await salvarEstudo()) && setAviso("Estudo salvo.")} className={BTN_NEUTRO}>
              Salvar estudo
            </button>
            <button type="button" disabled={!!ocupado || !dados.amostras.length} onClick={gerarPdf} className={BTN_PRINCIPAL}>
              {ocupado === "estudo" ? "Salvando..." : "Gerar o PDF"}
            </button>
          </div>
        </div>
      </Secao>
      {(erro || aviso) && <p className={`text-xs sticky bottom-2 rounded-lg border px-3 py-2 ${erro ? "bg-red-50 border-red-200 text-red-700" : "bg-green-50 border-green-200 text-green-700"}`}>{erro || aviso}</p>}
    </>
  );
}

// O favorito que manda o anúncio aberto para o SisEng. No administrativo ele abre a tela do administrativo.
function FavoritoSisEng({ area }: { area: Area }) {
  const link = useRef<HTMLAnchorElement>(null);
  // o React não aceita "javascript:" direto no atributo
  useEffect(() => {
    link.current?.setAttribute("href", botaoDeCaptura(`${window.location.origin}${area === "portal" ? "/portal" : "/gestoes"}/amostra`));
  }, [area]);
  return (
    <a ref={link} onClick={(e) => e.preventDefault()} className="inline-block bg-primary text-white rounded-lg px-3 py-1.5 font-semibold cursor-grab">
      {area === "portal" ? "Enviar para o SisEng" : "Enviar para o SisEng (ADM)"}
    </a>
  );
}

// Como usar o favorito: aparece quando o portal recusa o link e no rodapé das amostras.
function PassosDoBotao({ area, url }: { area: Area; url?: string }) {
  return (
    <ol className="list-decimal pl-4 flex flex-col gap-1.5">
      <li>
        Só na primeira vez, no computador: arraste este botão para a barra de favoritos do Chrome (se ela não aparece, aperte Ctrl+Shift+B).
        <div className="mt-1">
          <FavoritoSisEng area={area} />
        </div>
      </li>
      <li>
        {url && /^https?:\/\//i.test(url) ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary font-semibold underline">
            Abra o anúncio
          </a>
        ) : (
          "Abra o anúncio no portal"
        )}
        .
      </li>
      <li>Com o anúncio na tela, clique no favorito. O SisEng abre com os dados e a foto para você conferir e salvar.</li>
    </ol>
  );
}

function PorLink({ area, aoLer }: { area: Area; aoLer: (d: DadosDoAnuncio) => void }) {
  const [url, setUrl] = useState("");
  const [erro, setErro] = useState("");
  const [lendo, setLendo] = useState(false);
  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setLendo(true);
    try {
      const r = await lerAnuncioAction(area, url);
      if (r.ok) aoLer(r.dados);
      else setErro(r.erro);
    } catch {
      setErro("Não consegui ler o link. Use o botão do navegador ou cole o texto do anúncio.");
    }
    setLendo(false);
  }
  return (
    <form onSubmit={buscar} className="mt-3 flex gap-2 flex-wrap">
      <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Cole o link do anúncio" className={`${CAMPO} flex-1 min-w-52`} />
      <button type="submit" disabled={lendo} className={BTN_PRINCIPAL}>
        {lendo ? "Lendo..." : "Buscar"}
      </button>
      {erro && (
        <div className="w-full text-xs border border-amber-300 bg-amber-50 rounded-lg p-3 flex flex-col gap-2 text-gray-700">
          <p className="font-semibold text-amber-800">{erro}</p>
          <PassosDoBotao area={area} url={url} />
          <p>No celular, use “Colar o anúncio”.</p>
        </div>
      )}
    </form>
  );
}

function PorTexto({ aoLer }: { aoLer: (d: DadosDoAnuncio) => void }) {
  const [url, setUrl] = useState("");
  const [texto, setTexto] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        aoLer(lerAnuncio({ url, texto }));
      }}
      className="mt-3 flex flex-col gap-2"
    >
      <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Link do anúncio (opcional)" className={CAMPO} />
      <textarea required rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Abra o anúncio, selecione tudo, copie e cole aqui" className={CAMPO} />
      <button type="submit" className={`${BTN_PRINCIPAL} self-end`}>
        Ler o texto
      </button>
    </form>
  );
}

function DoBanco({ area, gestaoId, incluir, apagar }: { area: Area; gestaoId: string; incluir: (id: string) => Promise<boolean>; apagar: (id: string) => Promise<boolean> }) {
  const sair = (id: string) => setLista((l) => l?.filter((x) => x.id !== id) ?? null);
  const [busca, setBusca] = useState("");
  const [lista, setLista] = useState<AmostraTela[] | null>(null);
  const procurar = async (q: string) => {
    const r = await buscarBancoAction(area, gestaoId, q);
    setLista(r.ok ? r.amostras : []);
  };
  useEffect(() => {
    procurar("");
    // busca inicial só ao abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="mt-3 flex flex-col gap-2">
      <form onSubmit={(e) => { e.preventDefault(); procurar(busca); }} className="flex gap-2">
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Rua, bairro ou tipo" className={CAMPO} />
        <button type="submit" className={BTN_NEUTRO}>
          Filtrar
        </button>
      </form>
      {lista === null && <p className="text-xs text-gray-400">Carregando...</p>}
      {lista?.length === 0 && <p className="text-xs text-gray-400">Nenhuma amostra guardada fora deste estudo.</p>}
      {lista?.map((a) => (
        <div key={a.id} className="flex gap-3 items-center border border-gray-200 rounded-lg p-2">
          <Foto url={a.fotoUrl} />
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-semibold text-gray-800 break-words">{a.endereco}</div>
            <div className="text-gray-500">{[a.km != null ? `a ${a.km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : null, resumo(a)].filter(Boolean).join(" · ")}</div>
            <div>{formatMoeda(a.valor)}</div>
          </div>
          <button type="button" onClick={async () => (await incluir(a.id)) && sair(a.id)} className={BTN_NEUTRO}>
            Incluir
          </button>
          {a.podeEditar && (
            <button
              type="button"
              onClick={async () => window.confirm("Apagar esta amostra do banco? Ela sai também de outros estudos.") && (await apagar(a.id)) && sair(a.id)}
              className="text-[11px] text-red-600 hover:underline"
            >
              Apagar
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function DoSistemaLista({ area, gestaoId, usar }: { area: Area; gestaoId: string; usar: (x: DoSistema) => void }) {
  const [itens, setItens] = useState<DoSistema[] | null>(null);
  useEffect(() => {
    buscarDoSistemaAction(area, gestaoId).then((r) => setItens(r.ok ? r.itens : []), () => setItens([]));
  }, [area, gestaoId]);
  return (
    <div className="mt-3 flex flex-col gap-1.5">
      {itens === null && <p className="text-xs text-gray-400">Procurando imóveis próximos...</p>}
      {itens?.length === 0 && <p className="text-xs text-gray-400">Nenhum imóvel nosso com valor a até 5 km (ou no mesmo bairro).</p>}
      {itens?.map((x) => (
        <div key={`${x.imovelId}-${x.valor_tipo}-${x.valor}`} className="flex gap-3 items-center border border-gray-200 rounded-lg px-3 py-2 text-xs">
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-gray-800 break-words">{x.endereco}</div>
            <div className="text-gray-500">
              {[x.km !== null ? `${x.km.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} km` : "mesmo bairro", resumo(x) || "sem área no cadastro"].join(" · ")}
            </div>
            <div>
              {formatMoeda(x.valor)} <span className="text-gray-400">({x.valor_tipo})</span>
            </div>
          </div>
          <button type="button" onClick={() => usar(x)} className={BTN_NEUTRO}>
            Usar
          </button>
        </div>
      ))}
    </div>
  );
}

function BotaoDoNavegador({ area }: { area: Area }) {
  return (
    <details className="mt-3 text-xs text-gray-600">
      <summary className="cursor-pointer text-primary font-semibold">Botão do navegador: preenche o anúncio com um clique (OLX, ZAP, VivaReal)</summary>
      <div className="mt-2 flex flex-col gap-2">
        <PassosDoBotao area={area} />
        <p>No celular, use “Colar o anúncio”.</p>
      </div>
    </details>
  );
}
