"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { criarAtividadeAgendaAction, criarBloqueioAction, removerBloqueioAction } from "@/app/manutencao/calendario/actions";
import { DIAS_DA_SEMANA, descricaoBloqueio, type Bloqueio } from "@/lib/agenda/regras";

export type PessoaDaAgenda = { id: string; nome: string; funcao: string; temEmail: boolean };

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const BOTAO = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50";
const ROTULO = "text-xs text-gray-600 block mb-1";

const DURACOES = [
  [0, "Sem duração definida"],
  [30, "30 min"],
  [60, "1h"],
  [90, "1h30"],
  [120, "2h"],
  [180, "3h"],
  [240, "4h"],
  [480, "Dia todo (8h)"]
] as const;

// o calendário guarda os meses já carregados: avisa para buscar de novo
const avisarCalendario = () => window.dispatchEvent(new Event("calendario:mudou"));

function CampoPin({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  return (
    <input
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={4}
      value={valor}
      onChange={(e) => mudar(e.target.value.replace(/\D/g, ""))}
      placeholder="PIN"
      aria-label="Seu PIN de 4 dígitos"
      className="text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-24 tracking-widest outline-none focus:border-primary bg-white"
    />
  );
}

function NovaAtividade({ pessoas, hoje }: { pessoas: PessoaDaAgenda[]; hoje: string }) {
  const vazio = { tipo: "atividade" as "atividade" | "lembrete", titulo: "", descricao: "", local: "", data: hoje, hora: "09:00", duracaoMin: 60, publico: "so_eu" as "todos" | "alguns" | "so_eu" };
  const [f, setF] = useState(vazio);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [busca, setBusca] = useState("");
  const [email, setEmail] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();
  const set = <K extends keyof typeof vazio>(k: K, v: (typeof vazio)[K]) => setF((a) => ({ ...a, [k]: v }));
  const visiveis = pessoas.filter((p) => p.nome.toLowerCase().includes(busca.trim().toLowerCase()));
  const marcar = (ids: string[]) => setMarcadas((a) => [...new Set([...a, ...ids])]);

  function salvar(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    iniciar(async () => {
      try {
        const r = await criarAtividadeAgendaAction({ ...f, pessoas: marcadas }, email && f.publico !== "so_eu");
        if (!r.ok) return setAviso({ ok: false, texto: r.erro });
        const c = r.convite;
        const textoEmail = c
          ? ` E-mail enviado para ${c.enviados} pessoa(s).${c.semEmail.length ? ` Sem e-mail no cadastro: ${c.semEmail.join(", ")}.` : ""}${c.falhas.length ? ` Não consegui enviar para: ${c.falhas.join(", ")}.` : ""}`
          : "";
        setAviso({ ok: true, texto: `Salvo no calendário (${r.participantes} pessoa(s)).${textoEmail}` });
        setF({ ...vazio, data: f.data });
        setMarcadas([]);
        avisarCalendario();
        router.refresh();
      } catch {
        setAviso({ ok: false, texto: "Não consegui salvar. Atualize a página e tente de novo." });
      }
    });
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-2">
      <div className="grid sm:grid-cols-[140px_1fr] gap-2">
        <div>
          <label className={ROTULO}>Tipo</label>
          <select className={CAMPO} value={f.tipo} onChange={(e) => set("tipo", e.target.value as "atividade" | "lembrete")}>
            <option value="atividade">Atividade</option>
            <option value="lembrete">Lembrete</option>
          </select>
        </div>
        <div>
          <label className={ROTULO}>Título</label>
          <input className={CAMPO} value={f.titulo} onChange={(e) => set("titulo", e.target.value)} maxLength={150} required placeholder="Ex.: Reunião geral da equipe" />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label className={ROTULO}>Data</label>
          <input type="date" className={CAMPO} value={f.data} onChange={(e) => set("data", e.target.value)} required />
        </div>
        <div>
          <label className={ROTULO}>Horário (opcional)</label>
          <input type="time" className={CAMPO} value={f.hora} onChange={(e) => set("hora", e.target.value)} />
        </div>
        <div>
          <label className={ROTULO}>Duração</label>
          <select className={CAMPO} value={f.duracaoMin} onChange={(e) => set("duracaoMin", Number(e.target.value))} disabled={!f.hora}>
            {DURACOES.map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <div>
          <label className={ROTULO}>Local (opcional)</label>
          <input className={CAMPO} value={f.local} onChange={(e) => set("local", e.target.value)} />
        </div>
        <div>
          <label className={ROTULO}>Descrição (opcional)</label>
          <input className={CAMPO} value={f.descricao} onChange={(e) => set("descricao", e.target.value)} />
        </div>
      </div>

      <div>
        <label className={ROTULO}>Quem participa</label>
        <div className="flex gap-4 flex-wrap text-xs text-gray-700">
          {(
            [
              ["so_eu", "Só eu"],
              ["alguns", "Marcar algumas pessoas"],
              ["todos", `Todo mundo (${pessoas.length})`]
            ] as const
          ).map(([v, r]) => (
            <label key={v} className="flex items-center gap-1.5">
              <input type="radio" name="publico" checked={f.publico === v} onChange={() => set("publico", v)} /> {r}
            </label>
          ))}
        </div>
      </div>

      {f.publico === "alguns" && (
        <div className="border border-gray-200 rounded-lg p-2">
          <div className="flex gap-2 flex-wrap items-center mb-2">
            <input className={`${CAMPO} sm:w-56`} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo nome" />
            {["Corretor", "Corretor Estagiário", "Administrativo"].map((fn) => (
              <button type="button" key={fn} className="text-[11px] underline text-gray-500" onClick={() => marcar(pessoas.filter((p) => p.funcao === fn).map((p) => p.id))}>
                + {fn}
              </button>
            ))}
            <button type="button" className="text-[11px] underline text-gray-400" onClick={() => setMarcadas([])}>
              limpar
            </button>
            <span className="text-[11px] text-gray-500 ml-auto">{marcadas.length} marcada(s)</span>
          </div>
          <div className="max-h-44 overflow-y-auto grid sm:grid-cols-2 gap-x-3 gap-y-1">
            {visiveis.map((p) => (
              <label key={p.id} className="flex items-center gap-1.5 text-xs text-gray-700">
                <input type="checkbox" checked={marcadas.includes(p.id)} onChange={(e) => setMarcadas((a) => (e.target.checked ? [...a, p.id] : a.filter((x) => x !== p.id)))} />
                <span className="truncate">{p.nome}</span>
                <span className="text-[10px] text-gray-400 shrink-0">{p.temEmail ? p.funcao : "sem e-mail"}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {f.publico !== "so_eu" && (
        <label className="flex items-start gap-1.5 text-xs text-gray-700">
          <input type="checkbox" className="mt-0.5" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          Depois de salvar, enviar e-mail aos marcados perguntando se querem colocar na agenda do Google
        </label>
      )}

      {aviso && <div className={`text-xs rounded-lg px-3 py-2 border ${aviso.ok ? "bg-green-50 border-green-200 text-green-700" : "bg-red-50 border-red-200 text-red-700"}`}>{aviso.texto}</div>}
      <button type="submit" className={`${BOTAO} bg-primary text-white self-start`} disabled={ocupado}>
        {ocupado ? "Salvando..." : email && f.publico !== "so_eu" ? "Salvar e enviar e-mail" : "Salvar no calendário"}
      </button>
    </form>
  );
}

function Bloqueios({ bloqueios, hoje }: { bloqueios: Bloqueio[]; hoje: string }) {
  const [modo, setModo] = useState<"dia" | "periodo" | "semanal">("dia");
  const [inicio, setInicio] = useState(hoje);
  const [fim, setFim] = useState("");
  const [diaSemana, setDiaSemana] = useState(1);
  const [motivo, setMotivo] = useState("");
  const [pin, setPin] = useState("");
  const [removendo, setRemovendo] = useState<string | null>(null);
  const [pinRemover, setPinRemover] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, iniciar] = useTransition();
  const router = useRouter();

  function mudou(texto: string) {
    setAviso({ ok: true, texto });
    avisarCalendario();
    router.refresh();
  }

  function bloquear(e: React.FormEvent) {
    e.preventDefault();
    setAviso(null);
    iniciar(async () => {
      try {
        const r = await criarBloqueioAction({ modo, inicio, fim, diaSemana, motivo }, pin);
        setPin("");
        if (!r.ok) return setAviso({ ok: false, texto: r.erro });
        setMotivo("");
        mudou(r.jaMarcados > 0 ? `Bloqueado. Atenção: ${r.jaMarcados} compromisso(s) do marketing já marcado(s) nesses dias continuam valendo.` : "Bloqueado. Ninguém consegue agendar com o marketing nesses dias.");
      } catch {
        setAviso({ ok: false, texto: "Não consegui salvar. Atualize a página e tente de novo." });
      }
    });
  }

  function liberar(id: string) {
    setAviso(null);
    iniciar(async () => {
      try {
        const r = await removerBloqueioAction(id, pinRemover);
        setPinRemover("");
        if (!r.ok) return setAviso({ ok: false, texto: r.erro });
        setRemovendo(null);
        mudou("Bloqueio removido.");
      } catch {
        setAviso({ ok: false, texto: "Não consegui remover. Atualize a página e tente de novo." });
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={bloquear} className="flex flex-col gap-2">
        <div className="grid sm:grid-cols-3 gap-2">
          <div>
            <label className={ROTULO}>O que bloquear</label>
            <select className={CAMPO} value={modo} onChange={(e) => setModo(e.target.value as "dia" | "periodo" | "semanal")}>
              <option value="dia">Um dia</option>
              <option value="periodo">Um período</option>
              <option value="semanal">Toda semana (ex.: segundas)</option>
            </select>
          </div>
          {modo === "semanal" && (
            <div>
              <label className={ROTULO}>Dia da semana</label>
              <select className={CAMPO} value={diaSemana} onChange={(e) => setDiaSemana(Number(e.target.value))}>
                {DIAS_DA_SEMANA.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className={ROTULO}>{modo === "dia" ? "Data" : "A partir de"}</label>
            <input type="date" className={CAMPO} value={inicio} onChange={(e) => setInicio(e.target.value)} required />
          </div>
          {modo !== "dia" && (
            <div>
              <label className={ROTULO}>{modo === "semanal" ? "Até (vazio = sem fim)" : "Até"}</label>
              <input type="date" className={CAMPO} value={fim} onChange={(e) => setFim(e.target.value)} required={modo === "periodo"} />
            </div>
          )}
        </div>
        <div>
          <label className={ROTULO}>Motivo (aparece para os corretores)</label>
          <input className={CAMPO} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={200} required placeholder="Ex.: Dia de edição, sem captação" />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-600">Assine com o seu PIN:</span>
          <CampoPin valor={pin} mudar={setPin} />
          <button type="submit" className={`${BOTAO} bg-gray-800 text-white`} disabled={ocupado || pin.length !== 4}>
            {ocupado ? "Aguarde..." : "Bloquear"}
          </button>
        </div>
      </form>

      {aviso && <div className={`text-xs rounded-lg px-3 py-2 border ${aviso.ok ? "bg-green-50 border-green-200 text-green-700" : "bg-red-50 border-red-200 text-red-700"}`}>{aviso.texto}</div>}

      <div>
        <div className="text-xs font-semibold text-gray-700 mb-1">Bloqueios ativos</div>
        {bloqueios.length === 0 && <p className="text-xs text-gray-400">Nenhum dia bloqueado.</p>}
        <div className="flex flex-col gap-1">
          {bloqueios.map((b) => (
            <div key={b.id} className="border border-gray-100 rounded-lg px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-gray-700">
                🔒 {descricaoBloqueio(b)} — {b.motivo}
              </span>
              {removendo === b.id ? (
                <span className="flex items-center gap-2">
                  <CampoPin valor={pinRemover} mudar={setPinRemover} />
                  <button type="button" className={`${BOTAO} bg-red-600 text-white`} disabled={ocupado || pinRemover.length !== 4} onClick={() => liberar(b.id)}>
                    Liberar
                  </button>
                  <button type="button" className="text-[11px] text-gray-400 underline" onClick={() => setRemovendo(null)}>
                    cancelar
                  </button>
                </span>
              ) : (
                <button type="button" className="text-[11px] text-red-500 underline" onClick={() => (setRemovendo(b.id), setPinRemover(""))}>
                  remover
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AgendaGerenciar({ pessoas, bloqueios, hoje, podeCriar, podeBloquear }: { pessoas: PessoaDaAgenda[]; bloqueios: Bloqueio[]; hoje: string; podeCriar: boolean; podeBloquear: boolean }) {
  const [aberto, setAberto] = useState<"atividade" | "bloqueio" | null>(null);
  if (!podeCriar && !podeBloquear) return null;
  const aba = (id: "atividade" | "bloqueio", texto: string) => (
    <button type="button" onClick={() => setAberto((a) => (a === id ? null : id))} className={`${BOTAO} ${aberto === id ? "bg-primary text-white" : "border border-gray-300 bg-white text-gray-700"}`}>
      {texto}
    </button>
  );
  return (
    <div className="mb-4">
      <div className="flex gap-2 flex-wrap">
        {podeCriar && aba("atividade", "+ Atividade ou lembrete")}
        {podeBloquear && aba("bloqueio", `🔒 Bloquear dias do marketing${bloqueios.length ? ` (${bloqueios.length})` : ""}`)}
      </div>
      {aberto && (
        <div className="bg-white border border-gray-200 rounded-xl p-4 mt-2 max-w-3xl">
          {aberto === "atividade" ? <NovaAtividade pessoas={pessoas} hoje={hoje} /> : <Bloqueios bloqueios={bloqueios} hoje={hoje} />}
        </div>
      )}
    </div>
  );
}
