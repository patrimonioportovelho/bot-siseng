import { randomUUID } from "crypto";
import sharp from "sharp";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { lerAnuncio, type DadosDoAnuncio } from "@/lib/acm/anuncio";

// Fotos do estudo de mercado e leitura de anúncio pelo link. O servidor só acessa os endereços dos portais abaixo.
export const BUCKET_ACM = "acm-fotos";

const PORTAIS = ["olx.com.br", "zapimoveis.com.br", "vivareal.com.br", "imovelweb.com.br", "wimoveis.com.br", "casamineira.com.br", "remax.com.br", "dfimoveis.com.br", "mercadolivre.com.br", "loft.com.br", "chavesnamao.com.br"];
const IMAGENS = [...PORTAIS, "vivareal.com", "imovelwebcdn.com", "mlstatic.com", "gryphtech.com", "olx.io"];

function permitido(endereco: string, lista: string[]): URL | null {
  try {
    const u = new URL(endereco);
    if (u.protocol !== "https:" || u.username || u.port) return null;
    return lista.some((d) => u.hostname === d || u.hostname.endsWith(`.${d}`)) ? u : null;
  } catch {
    return null;
  }
}

async function buscar(endereco: string, lista: string[], maximo: number): Promise<{ status: number; tipo: string; corpo: Buffer | null }> {
  let alvo = permitido(endereco, lista);
  for (let pulo = 0; alvo && pulo < 4; pulo++) {
    const r = await fetch(alvo, { redirect: "manual", signal: AbortSignal.timeout(10_000), headers: { "User-Agent": "Mozilla/5.0 (compatible; SisEng)", Accept: "text/html,image/*,*/*" }, cache: "no-store" });
    const destino = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && destino) {
      alvo = permitido(new URL(destino, alvo).toString(), lista);
      continue;
    }
    if (!r.ok || !r.body) return { status: r.status, tipo: "", corpo: null };
    const partes: Uint8Array[] = [];
    let total = 0;
    for await (const parte of r.body as unknown as AsyncIterable<Uint8Array>) {
      total += parte.length;
      if (total > maximo) return { status: 413, tipo: "", corpo: null };
      partes.push(parte);
    }
    return { status: r.status, tipo: r.headers.get("content-type") ?? "", corpo: Buffer.concat(partes) };
  }
  return { status: 0, tipo: "", corpo: null };
}

const desescapar = (t: string) => t.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

export async function lerLink(url: string): Promise<{ ok: true; dados: DadosDoAnuncio } | { ok: false; erro: string }> {
  if (!permitido(url, PORTAIS)) return { ok: false, erro: "Cole o link de um anúncio de portal (OLX, Zap, VivaReal, Imovelweb, RE/MAX…)." };
  const recusado = "Este portal não deixa o sistema ler o anúncio. Use o botão do navegador ou cole o texto do anúncio.";
  let r;
  try {
    r = await buscar(url, PORTAIS, 4_000_000);
  } catch {
    return { ok: false, erro: "O portal não respondeu. Use o botão do navegador ou cole o texto do anúncio." };
  }
  if (!r.corpo) return { ok: false, erro: recusado };
  const html = r.corpo.toString("utf8");
  const meta = (nome: string) =>
    desescapar(
      new RegExp(`<meta[^>]+(?:property|name)=["']${nome}["'][^>]+content=["']([^"']*)["']`, "i").exec(html)?.[1] ??
        new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${nome}["']`, "i").exec(html)?.[1] ??
        ""
    );
  const dados = lerAnuncio({
    url,
    titulo: meta("og:title") || desescapar(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? ""),
    foto: meta("og:image"),
    descricao: meta("og:description"),
    ld: [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).slice(0, 8),
    texto: desescapar(
      html
        .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<\/(p|div|li|h\d|span|tr|section)>|<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n+/g, "\n")
    ).slice(0, 40_000)
  });
  if (!dados.valor && !dados.area_construida && !dados.area_total) return { ok: false, erro: recusado };
  return { ok: true, dados };
}

let bucketPronto = false;
async function garantirBucket() {
  if (bucketPronto) return;
  const { error } = await supabaseAdmin().storage.createBucket(BUCKET_ACM, { public: false, fileSizeLimit: "5MB" });
  if (error && !error.message.toLowerCase().includes("already exists")) throw new Error(`Não consegui preparar o armazenamento: ${error.message}`);
  bucketPronto = true;
}

// Toda foto vira JPEG pequeno: o PDF só aceita JPEG/PNG e precisa caber no limite de download.
export async function guardarFoto(original: Buffer): Promise<string> {
  const jpeg = await sharp(original).rotate().resize({ width: 1200, height: 900, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 76 }).toBuffer();
  await garantirBucket();
  const caminho = `${randomUUID()}.jpg`;
  const { error } = await supabaseAdmin().storage.from(BUCKET_ACM).upload(caminho, jpeg, { contentType: "image/jpeg" });
  if (error) throw new Error(`Não consegui salvar a foto: ${error.message}`);
  return caminho;
}

// foto que vem do anúncio: se o portal recusar, o estudo segue sem ela
export async function guardarFotoDoLink(url: string): Promise<string | null> {
  try {
    const r = await buscar(url, IMAGENS, 8_000_000);
    return r.corpo && r.tipo.startsWith("image/") ? await guardarFoto(r.corpo) : null;
  } catch {
    return null;
  }
}

export async function baixarFoto(caminho: string | null): Promise<Buffer | null> {
  if (!caminho) return null;
  const { data } = await supabaseAdmin().storage.from(BUCKET_ACM).download(caminho);
  return data ? Buffer.from(await data.arrayBuffer()) : null;
}

export async function enderecosDasFotos(caminhos: (string | null)[]): Promise<Map<string, string>> {
  const lista = [...new Set(caminhos.filter((c): c is string => !!c))];
  if (!lista.length) return new Map();
  const { data } = await supabaseAdmin().storage.from(BUCKET_ACM).createSignedUrls(lista, 60 * 60);
  return new Map((data ?? []).filter((d) => d.path && d.signedUrl).map((d) => [d.path as string, d.signedUrl as string]));
}
