// Contas do bloco "Fichas e contratos de gestão" do Dashboard. Arquivo puro.
import { FORMAS_FORA, type SignatarioGestao } from "@/lib/gestoes/assinatura-tipos";

export type DocDado = {
  modelo: string;
  status: string;
  versaoAtual: number;
  abertoEm: Date;
  assinadoEm: Date | null;
  corretor: string;
  eventos: { seq: number; tipo: string; detalhe: unknown }[];
  signatarios: SignatarioGestao[];
};

const GEROU_TEXTO = ["minuta_gerada", "minuta_editada", "definitivo_gerado"];

// trechos diferentes do padrão na última versão: cada versão nova grava os seus no histórico
export function trechosDoDocumento(eventos: DocDado["eventos"]): string[] {
  const ultimo = eventos.filter((e) => GEROU_TEXTO.includes(e.tipo)).sort((a, b) => b.seq - a.seq)[0];
  return (ultimo?.detalhe as { trechos?: string[] } | undefined)?.trechos ?? [];
}

const contar = (itens: string[]) => {
  const m = new Map<string, number>();
  for (const i of itens) m.set(i, (m.get(i) ?? 0) + 1);
  return [...m].map(([rotulo, vezes]) => ({ rotulo, vezes })).sort((a, b) => b.vezes - a.vezes || a.rotulo.localeCompare(b.rotulo));
};

export function calcularGestoesDocs(docs: DocDado[]) {
  const porTipo = (modelo: string) => {
    const l = docs.filter((d) => d.modelo === modelo);
    const gerados = l.filter((d) => d.versaoAtual > 0);
    const alterados = gerados.map((d) => trechosDoDocumento(d.eventos)).filter((t) => t.length);
    return {
      total: l.length,
      emPreparo: l.filter((d) => d.status === "em_edicao" || d.status === "definitivo").length,
      aguardando: l.filter((d) => d.status === "em_assinatura").length,
      assinados: l.filter((d) => d.status === "assinado").length,
      gerados: gerados.length,
      comAlteracao: alterados.length,
      trechos: contar(alterados.flat()).slice(0, 8)
    };
  };
  const assinados = docs.filter((d) => d.status === "assinado" && d.assinadoEm);
  // assinado_em é só o dia: conta dias de calendário desde a abertura do documento
  const dias = assinados.map((d) => Math.max(0, Math.round((d.assinadoEm!.getTime() - Date.parse(`${d.abertoEm.toISOString().slice(0, 10)}T00:00:00Z`)) / 86_400_000)));
  const formas = contar(assinados.flatMap((d) => d.signatarios.filter((s) => s.assinado_em).map((s) => (s.como ? FORMAS_FORA[s.como] : "Clicksign"))));
  const corretores = [...new Set(docs.map((d) => d.corretor))]
    .map((nome) => {
      const l = docs.filter((d) => d.corretor === nome);
      return { nome, documentos: l.length, alterados: l.filter((d) => d.versaoAtual > 0 && trechosDoDocumento(d.eventos).length).length, assinados: l.filter((d) => d.status === "assinado").length };
    })
    .sort((a, b) => b.documentos - a.documentos || a.nome.localeCompare(b.nome));
  return {
    total: docs.length,
    ficha: porTipo("ficha_captacao"),
    contrato: porTipo("contrato_gestao"),
    diasAteAssinar: dias.length ? dias.reduce((a, b) => a + b, 0) / dias.length : null,
    assinados: assinados.length,
    formas,
    corretores
  };
}
