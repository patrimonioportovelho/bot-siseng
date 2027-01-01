import { apagarClienteAction } from "@/app/clientes/actions";
import { BotaoComConfirmacao } from "@/components/botao-com-confirmacao";

// Botão "Excluir cliente", só para administrador (a action confere de novo). O cadastro sai das listas e dos
// quadros, mas o histórico (imóveis, transações, financeiro) fica no banco.
export function ExcluirCliente({ id, nome }: { id: string; nome: string }) {
  return (
    <form action={apagarClienteAction}>
      <input type="hidden" name="clienteId" value={id} />
      <BotaoComConfirmacao
        mensagem={`Excluir o cadastro de ${nome}? Ele sai das listas e dos quadros; o histórico de negócios continua guardado.`}
        className="text-xs border border-red-200 text-red-600 rounded-lg px-3 py-1.5 font-semibold hover:bg-red-50"
      >
        Excluir cliente
      </BotaoComConfirmacao>
    </form>
  );
}
