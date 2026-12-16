// Página pública (sem login) do link curto enviado por WhatsApp ou e-mail: entrega o PDF do contrato.
import { abrirLinkContrato, type RecusaLink } from "@/lib/contratos/links";

export const dynamic = "force-dynamic";

const AVISOS: Record<RecusaLink, { status: number; titulo: string; texto: string }> = {
  inexistente: { status: 404, titulo: "Link não encontrado", texto: "Confira se o endereço foi copiado por inteiro ou peça um novo link." },
  vencido: { status: 410, titulo: "Este link venceu", texto: "O link vale por 72 horas. Peça um novo para quem enviou." },
  substituido: { status: 410, titulo: "Há uma versão mais nova deste contrato", texto: "Para você não conferir um texto antigo, este link foi encerrado. Peça o link atualizado para quem enviou." },
  cancelado: { status: 410, titulo: "Este contrato foi cancelado", texto: "Em caso de dúvida, fale com quem enviou o link." },
  falha: { status: 503, titulo: "Não foi possível abrir agora", texto: "Tente de novo em alguns minutos." }
};

const SEM_RASTRO = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(_req: Request, { params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const r = await abrirLinkContrato(codigo).catch(() => ({ ok: false as const, motivo: "falha" as const }));
  if (r.ok) {
    return new Response(new Uint8Array(r.pdf), {
      headers: { ...SEM_RASTRO, "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="contrato-remax-engimob.pdf"' }
    });
  }
  const a = AVISOS[r.motivo];
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${a.titulo}</title></head>
<body style="font-family:sans-serif;background:#f4f5f7;color:#1f2937;margin:0;padding:48px 16px;text-align:center">
<main style="max-width:420px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:28px">
<h1 style="font-size:18px;margin:0 0 10px">${a.titulo}</h1><p style="font-size:14px;line-height:1.5;margin:0">${a.texto}</p>
<p style="font-size:12px;color:#6b7280;margin:18px 0 0">RE/MAX Engimob</p></main></body></html>`;
  return new Response(html, { status: a.status, headers: { ...SEM_RASTRO, "Content-Type": "text/html; charset=utf-8" } });
}
