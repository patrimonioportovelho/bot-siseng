// Indicadores dos contratos de compra e venda para o Dashboard: alterações, prazos e ordem das assinaturas.
// Arquivo puro (só conta o que recebe); quem busca no banco é components/dashboard-contratos.tsx.

export type SignatarioDado = { nome: string; cpf: string; papel: string; role: string; assinado_em?: string | null; recusou?: string | null };

export type ContratoDado = {
  id: string;
  codigo: string;
  transacaoId: string;
  status: string;
  versaoAtual: number;
  abertoEm: Date;
  assinadoEm: Date | null;
  eventos: { tipo: string; ts: string; detalhe: unknown }[];
  envios: { status: string; criadoEm: Date; finalizadoEm: Date | null; signatarios: SignatarioDado[] }[];
  pessoas: { nome: string; cpf: string | null; sexo: string | null }[];
};

// Contrato assinado na Clicksign sem ter sido feito pelo sistema: entra só nas contas de assinatura.
export type EnvioExterno = { codigo: string; transacaoId: string; envio: ContratoDado["envios"][number]; pessoas: ContratoDado["pessoas"] };

export type Contagem = { rotulo: string; vezes: number };
export type Tempo = { rotulo: string; media: number | null; assinaram: number; pendentes: number };

const PARTES: Record<string, string> = { seller: "Vendedor", buyer: "Comprador" };
const GRUPOS: Record<string, string> = { ...PARTES, broker: "Corretor / imobiliária", intervening: "Corretor / imobiliária", intermediary: "Corretor / imobiliária", witness: "Testemunha" };
const SEXOS = ["Mulher", "Homem", "Sem informação"];

const media = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const soNumeros = (v: string | null) => (v ?? "").replace(/\D/g, "");
const semAcento = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

// Sexo do signatário vem do cadastro da parte (por CPF; sem CPF, pelo nome).
export function sexoDe(s: { nome: string; cpf: string }, pessoas: ContratoDado["pessoas"]): string {
  const cpf = soNumeros(s.cpf);
  const p = pessoas.find((x) => (cpf && soNumeros(x.cpf) === cpf) || semAcento(x.nome) === semAcento(s.nome));
  return p?.sexo === "Homem" || p?.sexo === "Mulher" ? p.sexo : "Sem informação";
}

export function calcularIndicadores(contratos: ContratoDado[], externos: EnvioExterno[] = []) {
  const porStatus: Record<string, number> = {};
  const campos = new Map<string, number>();
  const reaberturas: { codigo: string; transacaoId: string; ts: string; motivo: string }[] = [];
  const porContrato: { codigo: string; transacaoId: string; status: string; versoes: number; alteracoes: number; reaberturas: number }[] = [];
  const trechos = { alterados: 0, incluidos: 0, removidos: 0 };
  let noTexto = 0;
  let peloCadastro = 0;
  let enviosAsPartes = 0;
  const ateDefinitivo: number[] = [];
  const envioAteTodos: number[] = [];
  const aberturaAteAssinado: number[] = [];

  const primeiroParte = new Map<string, number>();
  const primeiroSexo = new Map<string, number>();
  const tempos = new Map<string, { ms: number[]; pendentes: number }>();
  const temposSexo = new Map<string, { ms: number[]; pendentes: number }>();
  const aguardando: { codigo: string; transacaoId: string; enviadoEm: Date; assinaram: number; total: number; faltam: string[] }[] = [];
  let envios = 0;

  const anotar = (mapa: typeof tempos, chave: string, ms: number | null) => {
    const t = mapa.get(chave) ?? { ms: [], pendentes: 0 };
    if (ms === null) t.pendentes++;
    else t.ms.push(ms);
    mapa.set(chave, t);
  };

  const contarEnvio = ({ envio, pessoas, codigo, transacaoId }: EnvioExterno) => {
    if (envio.status === "preparando" || envio.status === "falhou") return;
    envios++;
    if (envio.status === "assinado" && envio.finalizadoEm) envioAteTodos.push(envio.finalizadoEm.getTime() - envio.criadoEm.getTime());
    const emAberto = envio.status === "enviado";

    for (const s of envio.signatarios) {
      const grupo = GRUPOS[s.role] ?? "Outros";
      // quem ainda não assinou só conta como pendente enquanto o envio está aberto
      if (!s.assinado_em && !emAberto) continue;
      const ms = s.assinado_em ? Math.max(0, Date.parse(s.assinado_em) - envio.criadoEm.getTime()) : null;
      anotar(tempos, grupo, ms);
      if (PARTES[s.role]) anotar(temposSexo, sexoDe(s, pessoas), ms);
    }

    const primeiro = envio.signatarios
      .filter((s) => PARTES[s.role] && s.assinado_em)
      .sort((a, b) => Date.parse(a.assinado_em!) - Date.parse(b.assinado_em!))[0];
    if (primeiro) {
      primeiroParte.set(PARTES[primeiro.role], (primeiroParte.get(PARTES[primeiro.role]) ?? 0) + 1);
      const sexo = sexoDe(primeiro, pessoas);
      primeiroSexo.set(sexo, (primeiroSexo.get(sexo) ?? 0) + 1);
    }

    if (emAberto) {
      aguardando.push({
        codigo,
        transacaoId,
        enviadoEm: envio.criadoEm,
        assinaram: envio.signatarios.filter((s) => s.assinado_em).length,
        total: envio.signatarios.length,
        faltam: envio.signatarios.filter((s) => !s.assinado_em).map((s) => `${s.nome.split(" ")[0]} (${s.papel}${s.recusou ? ", recusou" : ""})`)
      });
    }
  };

  for (const c of contratos) {
    porStatus[c.status] = (porStatus[c.status] ?? 0) + 1;
    const eventos = [...c.eventos].sort((a, b) => a.ts.localeCompare(b.ts));
    let geradas = 0;
    let editadas = 0;
    let reabertos = 0;
    for (const e of eventos) {
      const d = (e.detalhe ?? {}) as { campos_alterados?: string[]; motivo?: string; alterados?: number; incluidos?: number; removidos?: number };
      if (e.tipo === "minuta_gerada") {
        geradas++;
        for (const campo of d.campos_alterados ?? []) campos.set(campo, (campos.get(campo) ?? 0) + 1);
      } else if (e.tipo === "minuta_editada") {
        editadas++;
        trechos.alterados += d.alterados ?? 0;
        trechos.incluidos += d.incluidos ?? 0;
        trechos.removidos += d.removidos ?? 0;
      } else if (e.tipo === "reaberto") {
        reabertos++;
        reaberturas.push({ codigo: c.codigo, transacaoId: c.transacaoId, ts: e.ts, motivo: d.motivo ?? "" });
      } else if (e.tipo === "versao_enviada") enviosAsPartes++;
    }

    // alteração = cada texto novo depois do primeiro (editado à mão ou gerado de novo pelo cadastro)
    const regeradas = Math.max(0, geradas - 1);
    if (c.versaoAtual > 0) {
      noTexto += editadas;
      peloCadastro += regeradas;
      porContrato.push({ codigo: c.codigo, transacaoId: c.transacaoId, status: c.status, versoes: c.versaoAtual, alteracoes: editadas + regeradas, reaberturas: reabertos });
    }

    const definitivo = eventos.find((e) => e.tipo === "definitivo_gerado");
    if (definitivo) ateDefinitivo.push(Date.parse(definitivo.ts) - c.abertoEm.getTime());
    if (c.status === "assinado" && c.assinadoEm) aberturaAteAssinado.push(Math.max(0, c.assinadoEm.getTime() - c.abertoEm.getTime()));

    for (const envio of c.envios) contarEnvio({ envio, pessoas: c.pessoas, codigo: c.codigo, transacaoId: c.transacaoId });
  }
  for (const e of externos) contarEnvio(e);

  const listaTempos = (mapa: typeof tempos, ordem: string[]): Tempo[] =>
    ordem.filter((r) => mapa.has(r)).map((r) => ({ rotulo: r, media: media(mapa.get(r)!.ms), assinaram: mapa.get(r)!.ms.length, pendentes: mapa.get(r)!.pendentes }));
  const contagens = (mapa: Map<string, number>, ordem: string[]): Contagem[] => ordem.map((r) => ({ rotulo: r, vezes: mapa.get(r) ?? 0 }));

  // por venda: a que está no sistema e também na Clicksign conta uma vez só
  const noSistema = new Set(contratos.filter((c) => c.status === "assinado").map((c) => c.transacaoId));
  const soClicksign = new Set(externos.filter((e) => e.envio.status === "assinado" && !noSistema.has(e.transacaoId)).map((e) => e.transacaoId));

  const comVersao = porContrato.length;
  const totalReaberturas = reaberturas.length;
  return {
    total: contratos.length,
    assinadas: { total: noSistema.size + soClicksign.size, peloSistema: noSistema.size, soClicksign: soClicksign.size },
    porStatus,
    comVersao,
    alteracoes: {
      total: noTexto + peloCadastro,
      media: comVersao ? (noTexto + peloCadastro) / comVersao : null,
      noTexto,
      peloCadastro,
      versoesMedia: media(porContrato.map((c) => c.versoes)),
      reaberturas: totalReaberturas,
      enviosAsPartes,
      trechos
    },
    maisAlterados: porContrato.filter((c) => c.alteracoes > 0).sort((a, b) => b.alteracoes - a.alteracoes).slice(0, 5),
    camposMaisAlterados: [...campos].map(([rotulo, vezes]) => ({ rotulo, vezes })).sort((a, b) => b.vezes - a.vezes || a.rotulo.localeCompare(b.rotulo)).slice(0, 6),
    reaberturasRecentes: [...reaberturas].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 5),
    prazos: {
      ateDefinitivo: { media: media(ateDefinitivo), n: ateDefinitivo.length },
      envioAteTodos: { media: media(envioAteTodos), n: envioAteTodos.length },
      aberturaAteAssinado: { media: media(aberturaAteAssinado), n: aberturaAteAssinado.length }
    },
    assinaturas: {
      envios,
      primeiroPorParte: contagens(primeiroParte, Object.values(PARTES)),
      primeiroPorSexo: contagens(primeiroSexo, SEXOS),
      tempoPorParte: listaTempos(tempos, ["Vendedor", "Comprador", "Corretor / imobiliária", "Testemunha", "Outros"]),
      tempoPorSexo: listaTempos(temposSexo, SEXOS)
    },
    aguardando: aguardando.sort((a, b) => a.enviadoEm.getTime() - b.enviadoEm.getTime())
  };
}

// ---------------------------------------------------------------------------------------------------------
// Perfil de quem compra e de quem vende, e forma de pagamento (todas as vendas, não só as do fluxo novo)
// ---------------------------------------------------------------------------------------------------------
export type Parte = { id: string; tipo_cliente: string | null; sexo: string | null; estado_civil: string | null; data_nascimento: Date | null };
export type VendaDado = { data: Date; vendedor: Parte | null; compradores: Parte[]; condicoes: { tipo: string | null; forma_pagamento: string | null }[] };

function perfil(lista: { parte: Parte; data: Date }[]) {
  const unicos = [...new Map(lista.map((x) => [x.parte.id, x])).values()];
  const pf = unicos.filter((x) => x.parte.tipo_cliente !== "Pessoa Jurídica");
  const conta = (f: (p: Parte) => boolean) => pf.filter((x) => f(x.parte)).length;
  // idade na data da venda; fora de 18 a 110 é data digitada errada
  const idades = pf
    .filter((x) => x.parte.data_nascimento)
    .map((x) => (x.data.getTime() - x.parte.data_nascimento!.getTime()) / (365.25 * 86400000))
    .filter((i) => i >= 18 && i <= 110);
  return {
    pessoas: unicos.length,
    empresas: unicos.length - pf.length,
    mulheres: conta((p) => p.sexo === "Mulher"),
    homens: conta((p) => p.sexo === "Homem"),
    sexoNaoInformado: conta((p) => p.sexo !== "Mulher" && p.sexo !== "Homem"),
    idadeMedia: idades.length ? Math.round(media(idades)!) : null,
    comIdade: idades.length,
    casados: conta((p) => p.estado_civil === "Casado"),
    solteiros: conta((p) => p.estado_civil === "Solteiro"),
    divorciados: conta((p) => p.estado_civil === "Divorciado")
  };
}

export function calcularPerfil(vendas: VendaDado[]) {
  const comCondicoes = vendas.filter((v) => v.condicoes.length > 0);
  const tem = (f: (c: VendaDado["condicoes"][number]) => boolean) => comCondicoes.filter((v) => v.condicoes.some(f)).length;
  return {
    vendas: vendas.length,
    compradores: perfil(vendas.flatMap((v) => v.compradores.map((parte) => ({ parte, data: v.data })))),
    vendedores: perfil(vendas.flatMap((v) => (v.vendedor ? [{ parte: v.vendedor, data: v.data }] : []))),
    pagamento: {
      comCondicoes: comCondicoes.length,
      itens: [
        { rotulo: "Com financiamento", vezes: tem((c) => c.tipo === "Financiamento") },
        { rotulo: "Com parcelamento", vezes: tem((c) => c.tipo === "Parcelado" || c.forma_pagamento === "parcelado") },
        { rotulo: "Com permuta", vezes: tem((c) => c.tipo === "Permuta") }
      ]
    }
  };
}

export function duracao(ms: number | null): string {
  if (ms === null) return "—";
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const horas = min / 60;
  if (horas < 48) return `${horas.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  return `${(horas / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`;
}
