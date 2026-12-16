// Cliente da API 3.0 da Clicksign (JSON:API). Só no servidor. Configuração na Vercel:
//   CLICKSIGN_TOKEN           access token da conta (Configurações → API)
//   CLICKSIGN_URL             opcional; padrão https://app.clicksign.com (sandbox: https://sandbox.clicksign.com)
//   CLICKSIGN_WEBHOOK_SECRET  segredo do webhook cadastrado na Clicksign
import { createHmac, timingSafeEqual } from "node:crypto";

export const enderecoClicksign = () => (process.env.CLICKSIGN_URL || "https://app.clicksign.com").replace(/\/+$/, "");
export const clicksignConfigurado = () => !!process.env.CLICKSIGN_TOKEN?.trim();
export const clicksignDeTeste = () => enderecoClicksign().includes("sandbox");

export class ErroClicksign extends Error {
  constructor(
    public etapa: string,
    public status: number,
    public detalhe: string
  ) {
    super(
      status === 401
        ? "A Clicksign recusou o token. Confira CLICKSIGN_TOKEN na Vercel e o “e-mail do usuário da API” na conta."
        : `A Clicksign não aceitou (${etapa}): ${detalhe || `erro ${status}`}`
    );
  }
}

type Json = Record<string, unknown>;
export type Recurso = { id: string; type: string; attributes?: Json; links?: Json };

async function chamar(etapa: string, metodo: "GET" | "POST" | "PATCH" | "DELETE", caminho: string, corpo?: Json): Promise<Json | null> {
  let r: Response;
  try {
    r = await fetch(`${enderecoClicksign()}/api/v3${caminho}`, {
      method: metodo,
      headers: { Authorization: process.env.CLICKSIGN_TOKEN?.trim() ?? "", Accept: "application/vnd.api+json", "Content-Type": "application/vnd.api+json" },
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(30_000)
    });
  } catch {
    throw new ErroClicksign(etapa, 0, "sem resposta da Clicksign, tente de novo");
  }
  const texto = await r.text();
  if (!r.ok) {
    let detalhe = texto.slice(0, 300);
    try {
      const erros = (JSON.parse(texto) as { errors?: { detail?: string; title?: string; source?: { pointer?: string } }[] }).errors;
      if (erros?.length) detalhe = erros.map((e) => [e.detail ?? e.title, e.source?.pointer].filter(Boolean).join(" em ")).join("; ");
    } catch {
      // resposta que não é JSON: fica o começo do texto
    }
    console.error(`clicksign ${etapa} ${r.status}: ${detalhe}`);
    throw new ErroClicksign(etapa, r.status, detalhe);
  }
  return texto ? (JSON.parse(texto) as Json) : null;
}

const recurso = (j: Json | null, etapa: string): Recurso => {
  const d = (j as { data?: Recurso } | null)?.data;
  if (!d?.id) throw new ErroClicksign(etapa, 200, "resposta sem identificador");
  return d;
};
const rel = (documento: string, signatario: string) => ({ document: { data: { type: "documents", id: documento } }, signer: { data: { type: "signers", id: signatario } } });

export const clicksign = {
  async criarEnvelope(attributes: Json) {
    return recurso(await chamar("criar envelope", "POST", "/envelopes", { data: { type: "envelopes", attributes } }), "criar envelope").id;
  },
  async enviarDocumento(envelope: string, nomeArquivo: string, pdf: Buffer, metadata: Json) {
    const j = await chamar("enviar o PDF", "POST", `/envelopes/${envelope}/documents`, {
      data: { type: "documents", attributes: { filename: nomeArquivo, content_base64: `data:application/pdf;base64,${pdf.toString("base64")}`, metadata } }
    });
    return recurso(j, "enviar o PDF").id;
  },
  async criarSignatario(envelope: string, attributes: Json) {
    return recurso(await chamar("cadastrar signatário", "POST", `/envelopes/${envelope}/signers`, { data: { type: "signers", attributes } }), "cadastrar signatário").id;
  },
  async qualificar(envelope: string, documento: string, signatario: string, role: string) {
    await chamar(`qualificação “${role}”`, "POST", `/envelopes/${envelope}/requirements`, { data: { type: "requirements", attributes: { action: "agree", role }, relationships: rel(documento, signatario) } });
  },
  async autenticar(envelope: string, documento: string, signatario: string, auth: "email" | "whatsapp") {
    await chamar("forma de confirmação", "POST", `/envelopes/${envelope}/requirements`, { data: { type: "requirements", attributes: { action: "provide_evidence", auth }, relationships: rel(documento, signatario) } });
  },
  async ativar(envelope: string) {
    await chamar("ativar", "PATCH", `/envelopes/${envelope}`, { data: { id: envelope, type: "envelopes", attributes: { status: "running" } } });
  },
  async notificar(envelope: string) {
    await chamar("enviar os convites", "POST", `/envelopes/${envelope}/notifications`, { data: { type: "notifications", attributes: {} } });
  },
  async verEnvelope(envelope: string) {
    return recurso(await chamar("consultar envelope", "GET", `/envelopes/${envelope}`), "consultar envelope");
  },
  async verDocumento(envelope: string, documento: string) {
    return recurso(await chamar("consultar documento", "GET", `/envelopes/${envelope}/documents/${documento}`), "consultar documento");
  },
  async eventos(envelope: string) {
    const j = await chamar("consultar eventos", "GET", `/envelopes/${envelope}/events`);
    return ((j as { data?: Recurso[] } | null)?.data ?? []) as Recurso[];
  },
  // em andamento: cancela o documento; ainda rascunho: apaga o envelope
  async cancelarDocumento(envelope: string, documento: string) {
    await chamar("cancelar", "PATCH", `/envelopes/${envelope}/documents/${documento}`, { data: { id: documento, type: "documents", attributes: { status: "canceled" } } });
  },
  // só funciona enquanto a pessoa não assinou
  async excluirSignatario(envelope: string, signatario: string) {
    await chamar("retirar signatário", "DELETE", `/envelopes/${envelope}/signers/${signatario}`);
  },
  // encerra o documento com as assinaturas já colhidas
  async finalizarDocumento(envelope: string, documento: string) {
    await chamar("finalizar", "PATCH", `/envelopes/${envelope}/documents/${documento}`, { data: { id: documento, type: "documents", attributes: { status: "closed" } } });
  },
  async apagarRascunho(envelope: string) {
    await chamar("apagar rascunho", "DELETE", `/envelopes/${envelope}`);
  }
};

// Confere o cabeçalho "sha256=<hex>" do webhook sobre o corpo exatamente como chegou.
export function assinaturaDoWebhookConfere(corpo: string, cabecalho: string | null): boolean {
  const segredo = process.env.CLICKSIGN_WEBHOOK_SECRET?.trim();
  if (!segredo || !cabecalho) return false;
  const esperado = Buffer.from(createHmac("sha256", segredo).update(corpo, "utf8").digest("hex"));
  const recebido = Buffer.from(cabecalho.trim().replace(/^sha256=/i, "").toLowerCase());
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

// O PDF assinado só é baixado de endereços da própria Clicksign.
export function enderecoDeArquivoConfiavel(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.host === new URL(enderecoClicksign()).host) return true;
    return u.protocol === "https:" && (/(^|\.)clicksign\.com$/.test(u.hostname) || /^clicksign[a-z0-9-]*\.s3([.-][a-z0-9-]+)?\.amazonaws\.com$/.test(u.hostname));
  } catch {
    return false;
  }
}
