import { ServicosLoginForm } from "@/components/servicos-login-form";
import { LinkPrivacidade } from "@/components/link-privacidade";
import { loginServicosAction } from "../actions";

// Página de entrada do portal de Serviços (para onde o sistema manda quando a sessão expira).
export default async function ServicosLoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; email?: string }> }) {
  const { erro, email } = await searchParams;

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="bg-white border border-gray-200 rounded-xl p-8 w-full max-w-sm shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-192.png" alt="SisEng" className="h-9 w-9" />
          <div className="text-lg font-bold text-gray-900">Serviços imobiliários</div>
        </div>
        <div className="text-sm text-gray-500 mb-6">Portal de serviços</div>
        <ServicosLoginForm action={loginServicosAction} erro={erro} emailInicial={email} />
        <div className="text-center text-[11px] mt-5">
          <LinkPrivacidade />
        </div>
      </div>
    </div>
  );
}
