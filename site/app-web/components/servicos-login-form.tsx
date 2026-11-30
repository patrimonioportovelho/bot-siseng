import { BotaoSubmit } from "@/components/botao-submit";

const CAMPO = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary";

// Formulário de entrada do portal de Serviços (usado no site público e em /servicos/login).
export function ServicosLoginForm({ action, erro, emailInicial }: { action: (formData: FormData) => void; erro?: string; emailInicial?: string }) {
  return (
    <form action={action}>
      {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-4">{erro}</div>}
      <label className="text-xs text-gray-600 block mb-1">Email</label>
      <input name="email" type="email" required autoFocus defaultValue={emailInicial} className={`${CAMPO} mb-4`} placeholder="seuemail@exemplo.com" />
      <label className="text-xs text-gray-600 block mb-1">Senha</label>
      <input name="senha" type="password" required className={`${CAMPO} mb-6`} placeholder="Sua senha" />
      <BotaoSubmit carregandoTexto="Entrando..." className="w-full bg-primary text-white rounded-lg py-2 text-sm font-semibold hover:opacity-90">
        Entrar
      </BotaoSubmit>
      <p className="text-[11px] text-gray-400 mt-4 leading-relaxed">
        Acesso liberado pelo Diretor em Configurações. A senha é a mesma que você usa nos outros acessos; se esqueceu ou ainda não tem, peça a um administrador.
      </p>
    </form>
  );
}
