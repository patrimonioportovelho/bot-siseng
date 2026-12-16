import { NextResponse } from "next/server";
import { assinaturaDoWebhookConfere } from "@/lib/clicksign/api";
import { aplicarWebhook } from "@/lib/contratos/assinatura";

// Avisos da Clicksign (assinou, recusou, finalizou, cancelou). Rota pública: só vale o que vier com o HMAC certo.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const corpo = await req.text();
  const cabecalho = req.headers.get("content-hmac") ?? req.headers.get("x-clicksign-signature");
  if (!assinaturaDoWebhookConfere(corpo, cabecalho)) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    await aplicarWebhook(JSON.parse(corpo));
  } catch (e) {
    console.error("webhook clicksign:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
