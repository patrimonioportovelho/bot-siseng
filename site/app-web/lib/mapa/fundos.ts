import type * as Leaflet from "leaflet";

// Fundo do mapa (só navegador). Google Maps pela Map Tiles API quando há chave, senão OpenStreetMap.
// Regras do Google: mostrar a marca "Google Maps" e os direitos das imagens e não guardar as imagens.

const BASE = "https://tile.googleapis.com";

async function abrirSessao(chave: string, corpo: Record<string, unknown>): Promise<string> {
  const r = await fetch(`${BASE}/v1/createSession?key=${encodeURIComponent(chave)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language: "pt-BR", region: "BR", ...corpo })
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.session) throw new Error(d?.error?.message || `erro ${r.status}`);
  return d.session as string;
}

// `vivo` evita mexer num mapa que já foi desmontado enquanto o Google respondia.
export async function montarFundos(L: typeof Leaflet, map: Leaflet.Map, vivo: () => boolean): Promise<void> {
  const aberto = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxZoom: 21,
    maxNativeZoom: 19
  });

  let chave: string | null = null;
  try {
    const r = await fetch("/api/mapa/google");
    chave = r.ok ? ((await r.json())?.chave ?? null) : null;
  } catch {
    chave = null;
  }

  let sessoes: [string, string] | null = null;
  if (chave) {
    try {
      sessoes = await Promise.all([abrirSessao(chave, { mapType: "roadmap" }), abrirSessao(chave, { mapType: "satellite", layerTypes: ["layerRoadmap"] })]);
    } catch (e) {
      console.warn("Google Maps recusado:", (e as Error).message);
    }
  }
  if (!vivo()) return;
  if (!chave || !sessoes) {
    aberto.addTo(map);
    return;
  }

  const k = encodeURIComponent(chave);
  const url = (sessao: string) => `${BASE}/v1/2dtiles/{z}/{x}/{y}?session=${encodeURIComponent(sessao)}&key=${k}`;
  const mapa = L.tileLayer(url(sessoes[0]), { maxZoom: 21 }).addTo(map);
  const satelite = L.tileLayer(url(sessoes[1]), { maxZoom: 21, maxNativeZoom: 19 });
  L.control.layers({ "Google Maps": mapa, "Google satélite": satelite, "Mapa aberto": aberto }).addTo(map);

  const marca = L.DomUtil.create("div", "", map.getContainer());
  marca.textContent = "Google Maps";
  marca.setAttribute("translate", "no");
  marca.style.cssText =
    "position:absolute;left:8px;bottom:8px;z-index:1000;pointer-events:none;color:#fff;font:500 15px Roboto,Arial,sans-serif;text-shadow:0 0 3px rgba(0,0,0,.85),0 0 2px rgba(0,0,0,.85)";

  let direitos = "";
  async function atualizarDireitos() {
    const sessao = map.hasLayer(mapa) ? sessoes![0] : map.hasLayer(satelite) ? sessoes![1] : null;
    marca.style.display = sessao ? "" : "none";
    if (direitos) map.attributionControl.removeAttribution(direitos);
    direitos = "";
    if (!sessao) return;
    const b = map.getBounds();
    const consulta = new URLSearchParams({
      session: sessao,
      key: chave!,
      zoom: String(Math.round(map.getZoom())),
      north: String(Math.min(b.getNorth(), 85)),
      south: String(Math.max(b.getSouth(), -85)),
      east: String(Math.min(b.getEast(), 180)),
      west: String(Math.max(b.getWest(), -180))
    });
    const d = await fetch(`${BASE}/tile/v1/viewport?${consulta}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (!vivo() || !d?.copyright) return;
    if (direitos) map.attributionControl.removeAttribution(direitos);
    direitos = String(d.copyright);
    map.attributionControl.addAttribution(direitos);
  }
  map.on("moveend baselayerchange", () => void atualizarDireitos());
  void atualizarDireitos();
}
