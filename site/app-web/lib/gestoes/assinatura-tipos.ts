// Assinatura da ficha de captação e do contrato de gestão. Arquivo puro (tela e servidor).
import type { Signatario, SignatarioForm } from "@/lib/contratos/signatarios";

export const FORMAS_FORA = { gov: "Assinatura gov.br", certificado: "Certificado digital", fisico: "Assinado no papel" } as const;
export type FormaFora = keyof typeof FORMAS_FORA;

// fora = assina sem passar pela Clicksign; a baixa é dada com o documento assinado anexado
export type SignatarioGestaoForm = SignatarioForm & { fora?: boolean };
export type SignatarioGestao = Signatario & { fora?: boolean; como?: FormaFora | null; comprovante?: string | null; baixa_por?: string | null };

export type Baixa = { como: FormaFora; data: string; caminho: string };
