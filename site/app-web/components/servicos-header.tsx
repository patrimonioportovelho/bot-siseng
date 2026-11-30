import Link from "next/link";
import { BotaoSubmit } from "@/components/botao-submit";
import { logoutServicosAction } from "@/app/servicos/actions";

export function ServicosHeader({ nome }: { nome: string }) {
  return (
    <header className="bg-primary">
      <div className="w-full px-4 md:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
        <Link href="/servicos" className="flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-192.png" alt="SisEng" className="h-9 w-9" />
          <div>
            <div className="text-white text-sm font-bold leading-tight">Serviços Imobiliários</div>
            <div className="text-white/60 text-[11px] leading-tight">{nome}</div>
          </div>
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/servicos/senha" className="text-xs bg-white/10 border border-white/30 text-white rounded-lg px-3 py-1.5 font-semibold hover:bg-white/20 whitespace-nowrap">
            Trocar senha
          </Link>
          <form action={logoutServicosAction}>
            <BotaoSubmit carregandoTexto="Saindo..." className="text-xs bg-white text-primary rounded-lg px-3 py-1.5 font-semibold hover:opacity-90">
              Sair
            </BotaoSubmit>
          </form>
        </div>
      </div>
    </header>
  );
}
