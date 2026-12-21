// Regras da agenda que valem no servidor e na tela (sem acesso a banco).

export const TAMANHOS_IMOVEL = [
  { id: "pequeno", rotulo: "Pequeno (até 70 m²)", minutos: { Foto: 45, "Vídeo": 60, Ambos: 90 } },
  { id: "medio", rotulo: "Médio (70 a 150 m²)", minutos: { Foto: 60, "Vídeo": 90, Ambos: 120 } },
  { id: "grande", rotulo: "Grande (150 a 300 m²)", minutos: { Foto: 90, "Vídeo": 150, Ambos: 210 } },
  { id: "muito_grande", rotulo: "Muito grande (acima de 300 m², chácara ou área comercial)", minutos: { Foto: 150, "Vídeo": 210, Ambos: 300 } }
] as const;

export function duracaoEstimada(tamanho: string, tipo: string): number | null {
  const t = TAMANHOS_IMOVEL.find((x) => x.id === tamanho);
  return t ? (t.minutos[tipo as keyof typeof t.minutos] ?? null) : null;
}

export const rotuloTamanho = (id: string | null | undefined) => TAMANHOS_IMOVEL.find((x) => x.id === id)?.rotulo ?? null;

export function textoDuracao(min: number | null | undefined): string {
  if (!min) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

// "09:00" + 90 -> "10:30"
export function horaFinal(hora: string | null | undefined, min: number | null | undefined): string | null {
  if (!hora || !min || !/^\d{2}:\d{2}$/.test(hora)) return null;
  const [h, m] = hora.split(":").map(Number);
  const total = (h * 60 + m + min) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export const DIAS_DA_SEMANA = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

export type Bloqueio = {
  id: string;
  tipo: "data" | "semanal";
  inicio: string; // yyyy-mm-dd
  fim: string | null;
  diaSemana: number | null;
  motivo: string;
};

const diaDaSemana = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();

export function bloqueioDoDia(ymd: string, bloqueios: readonly Bloqueio[]): Bloqueio | null {
  return (
    bloqueios.find((b) => {
      if (ymd < b.inicio) return false;
      if (b.tipo === "semanal") return (!b.fim || ymd <= b.fim) && diaDaSemana(ymd) === b.diaSemana;
      return ymd <= (b.fim ?? b.inicio);
    }) ?? null
  );
}

export const dataBr = (ymd: string) => ymd.split("-").reverse().join("/");

export function descricaoBloqueio(b: Bloqueio): string {
  if (b.tipo === "semanal") {
    const todo = b.diaSemana === 0 || b.diaSemana === 6 ? "Todo" : "Toda";
    return `${todo} ${DIAS_DA_SEMANA[b.diaSemana ?? 0]}, a partir de ${dataBr(b.inicio)}${b.fim ? ` até ${dataBr(b.fim)}` : ""}`;
  }
  return b.fim && b.fim !== b.inicio ? `De ${dataBr(b.inicio)} a ${dataBr(b.fim)}` : `Dia ${dataBr(b.inicio)}`;
}

export const mensagemDiaBloqueado = (ymd: string, b: Bloqueio) => `O marketing não recebe agendamento em ${dataBr(ymd)}: ${b.motivo}. Escolha outra data.`;

// Dia de calendário em Porto Velho (UTC-4, sem horário de verão) de um instante.
export const ymdPortoVelho = (d: Date) => new Date(d.getTime() - 4 * 3600_000).toISOString().slice(0, 10);

// ---------- Google Agenda ----------
export type ParaAgenda = { titulo: string; data: string; hora: string | null; duracaoMin: number | null; descricao?: string | null; local?: string | null };

// Link "Adicionar ao Google Agenda": abre o evento preenchido na conta de quem clicar.
export function urlGoogleAgenda(a: ParaAgenda): string {
  const compacta = (ymd: string) => ymd.replace(/-/g, "");
  let datas: string;
  if (a.hora && /^\d{2}:\d{2}$/.test(a.hora)) {
    const inicio = new Date(`${a.data}T${a.hora}:00-04:00`);
    const fim = new Date(inicio.getTime() + (a.duracaoMin || 60) * 60_000);
    const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    datas = `${utc(inicio)}/${utc(fim)}`;
  } else {
    const seguinte = new Date(`${a.data}T00:00:00Z`);
    seguinte.setUTCDate(seguinte.getUTCDate() + 1);
    datas = `${compacta(a.data)}/${compacta(seguinte.toISOString().slice(0, 10))}`;
  }
  const q = new URLSearchParams({ action: "TEMPLATE", text: a.titulo, dates: datas, ctz: "America/Porto_Velho" });
  if (a.descricao) q.set("details", a.descricao);
  if (a.local) q.set("location", a.local);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// ---------- distância até o imóvel ----------
export const ENDERECO_DO_ESCRITORIO = "Rua Décima Avenida, 4517, Rio Madeira, Porto Velho - RO";

export type EnderecoImovel = { endereco: string | null; rua: string | null; n_predial: string | null; bairro: string | null; lojas?: { cidade: string | null } | null };

export function enderecoDoImovel(im: EnderecoImovel): string | null {
  const base = im.endereco?.trim() || [im.rua, im.n_predial, im.bairro].filter(Boolean).join(", ");
  if (!base) return null;
  const cidade = im.lojas?.cidade ?? "Porto Velho";
  return base.toLowerCase().includes(cidade.toLowerCase()) ? base : `${base} - ${cidade} - RO`;
}

export const urlRota = (destino: string) =>
  `https://www.google.com/maps/dir/?${new URLSearchParams({ api: "1", origin: ENDERECO_DO_ESCRITORIO, destination: destino }).toString()}`;
