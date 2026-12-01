import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";

// Linha do tempo encadeada do contrato: cada evento guarda o hash do anterior, então apagar, trocar ou reordenar
// qualquer evento quebra a corrente e a tela mostra "adulterado". Só hashes e dados do próprio contrato: nada de
// conteúdo de documento nem de pessoa fora do necessário (LGPD).
export const GENESE = "0".repeat(64);

export const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest("hex");

// JSON com chaves em ordem fixa, para o mesmo conteúdo dar sempre o mesmo hash.
export function jsonCanonico(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(jsonCanonico).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${jsonCanonico(o[k])}`)
    .join(",")}}`;
}

export function hashDoEvento(anterior: string, seq: number, tipo: string, atorId: string | null, ts: string, detalhe: unknown): string {
  return sha256([anterior, seq, tipo, atorId ?? "", ts, jsonCanonico(detalhe)].join("|"));
}

export type Ator = { parceiroId: string; nome: string };
// O cliente do Prisma tem extensão, então o "tx" de $transaction tem tipo próprio (não é o Prisma.TransactionClient puro).
type TxExtendido = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Cliente = TxExtendido | typeof prisma;

// Acrescenta um evento no fim da corrente (dentro da transação de quem chama).
export async function novoEvento(db: Cliente, contratoId: string, ator: Ator | null, tipo: string, detalhe: Record<string, unknown> = {}) {
  const ultimo = await db.contratos_cv_eventos.findFirst({ where: { contrato_id: contratoId }, orderBy: { seq: "desc" }, select: { seq: true, hash: true } });
  const seq = (ultimo?.seq ?? 0) + 1;
  const anterior = ultimo?.hash ?? GENESE;
  const ts = new Date().toISOString();
  const hash = hashDoEvento(anterior, seq, tipo, ator?.parceiroId ?? null, ts, detalhe);
  return db.contratos_cv_eventos.create({
    data: { contrato_id: contratoId, seq, tipo, ator_id: ator?.parceiroId ?? null, ator_nome: ator?.nome ?? null, ts, detalhe: detalhe as object, hash_anterior: anterior, hash }
  });
}

// Refaz a corrente do início. ok = tudo confere; senão, em que evento ela quebra.
export async function verificarCadeia(contratoId: string): Promise<{ ok: true; eventos: number } | { ok: false; quebraEm: number; motivo: string }> {
  const eventos = await prisma.contratos_cv_eventos.findMany({ where: { contrato_id: contratoId }, orderBy: { seq: "asc" } });
  let anterior = GENESE;
  let esperado = 1;
  for (const e of eventos) {
    if (e.seq !== esperado) return { ok: false, quebraEm: esperado, motivo: "falta um evento na sequência" };
    if (e.hash_anterior !== anterior) return { ok: false, quebraEm: e.seq, motivo: "o encadeamento não confere" };
    if (hashDoEvento(anterior, e.seq, e.tipo, e.ator_id, e.ts, e.detalhe) !== e.hash) return { ok: false, quebraEm: e.seq, motivo: "o conteúdo foi alterado" };
    anterior = e.hash;
    esperado++;
  }
  return { ok: true, eventos: eventos.length };
}
