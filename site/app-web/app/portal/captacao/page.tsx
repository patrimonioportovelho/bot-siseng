import { redirect } from "next/navigation";

// A Ficha de Captação agora fica no quadro "Gestão dos Imóveis" (endereço antigo mantido para quem já tinha salvo).
export default function PortalCaptacaoPage() {
  redirect("/portal/gestao");
}
