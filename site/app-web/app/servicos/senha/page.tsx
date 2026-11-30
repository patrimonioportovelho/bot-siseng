import Link from "next/link";
import { ServicosHeader } from "@/components/servicos-header";
import { BotaoSubmit } from "@/components/botao-submit";
import { requireServicosSession } from "@/lib/servicos-auth";
import { trocarSenhaServicosAction } from "../actions";

export const dynamic = "force-dynamic";

const CAMPOS = [
  { nome: "senhaAtual", rotulo: "Senha atual" },
  { nome: "senhaNova", rotulo: "Nova senha (mínimo 6 caracteres)" },
  { nome: "senhaNovaConfirma", rotulo: "Confirmar nova senha" }
];

export default async function ServicosSenhaPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const session = await requireServicosSession();
  const { erro, salvo } = await searchParams;

  return (
    <div className="min-h-screen bg-gray-50">
      <ServicosHeader nome={session.nome} />
      <div className="max-w-sm mx-auto px-4 py-6">
        <Link href="/servicos" className="text-xs text-gray-500 hover:text-gray-800 inline-block mb-3">
          ← Voltar
        </Link>
        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="text-lg font-bold text-gray-900 mb-1">Trocar senha</div>
          <p className="text-xs text-gray-500 mb-4">A senha é uma só: vale também no administrativo e no portal do corretor, se você tiver esses acessos.</p>
          {salvo === "1" && <div className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg p-3 mb-4">Senha alterada com sucesso.</div>}
          {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">{erro}</div>}
          <form action={trocarSenhaServicosAction} className="flex flex-col gap-3">
            {CAMPOS.map((c) => (
              <div key={c.nome}>
                <label className="text-xs text-gray-600 block mb-1">{c.rotulo}</label>
                <input type="password" name={c.nome} required minLength={c.nome === "senhaAtual" ? undefined : 6} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary" />
              </div>
            ))}
            <BotaoSubmit carregandoTexto="Salvando..." className="bg-primary text-white rounded-lg py-2 text-sm font-semibold hover:opacity-90 mt-1">
              Salvar nova senha
            </BotaoSubmit>
          </form>
        </div>
      </div>
    </div>
  );
}
