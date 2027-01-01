// Listas do estudo de mercado.
export const TIPOS_AMOSTRA = ["Casa", "Casa de condomínio", "Sobrado", "Apartamento", "Cobertura", "Kitnet", "Studio", "Terreno", "Chácara / Sítio / Fazenda", "Sala comercial", "Loja / Ponto comercial", "Galpão", "Prédio", "Outro"];

// número digitado: aceita "1.250.000,50", "120,5", "120.5" e "R$ 350.000"
export function numeroDigitado(texto: string): number | null {
  let t = texto.replace(/[^\d.,]/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return t && Number.isFinite(n) && n > 0 && n < 1e10 ? Math.round(n * 100) / 100 : null;
}

export const paraCampo = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("pt-BR", { maximumFractionDigits: 2 }));

// navegador: último estudo aberto, para a tela do botão já vir com ele escolhido
export const CHAVE_ULTIMO_ESTUDO = "sis-acm-ultimo";
