// Contratos que passam pelo fluxo controlado (PIN, versões, histórico, editor em blocos). Arquivo puro: tela e servidor.
// Para incluir outro contrato: acrescentar aqui, o montador de dados em lib/documentos/gerar.ts e a conferência.

export type ModeloContrato = "compra_venda" | "locacao_sem_adm";

export const MODELOS_CONTRATO = {
  compra_venda: {
    titulo: "Contrato de Compra e Venda",
    // como o contrato é chamado no meio de uma frase ("o contrato de ...")
    nome: "compra e venda",
    negocio: "venda",
    tipoDocumento: "contrato_compra_venda",
    modulo: "compra_venda",
    dono: "Vendedor",
    outro: "Comprador",
    corretorDono: "Corretor do vendedor",
    corretorOutro: "Corretor do comprador",
    rotuloValor: "Valor da venda",
    identificador: "compra e venda"
  },
  locacao_sem_adm: {
    titulo: "Contrato de Locação (sem administração)",
    nome: "locação",
    negocio: "locação",
    tipoDocumento: "contrato_locacao_sem_administracao",
    modulo: "locacao",
    dono: "Locador",
    outro: "Locatário",
    corretorDono: "Corretor do locador",
    corretorOutro: "Corretor do locatário",
    rotuloValor: "Valor do aluguel",
    identificador: "locação sem administração"
  }
} as const;

// Qual contrato controlado vale para a transação (null = nenhum: a locação com administração segue como antes).
export function modeloDaTransacao(t: { tipo: string; eh_administracao: boolean | null }): ModeloContrato | null {
  if (t.tipo === "Compra e Venda") return "compra_venda";
  if (t.tipo === "Locação" && t.eh_administracao === false) return "locacao_sem_adm";
  return null;
}
