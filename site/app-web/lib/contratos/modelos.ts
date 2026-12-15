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

export type Administracao = "com" | "sem" | "indefinida";
type DadosLocacao = { status: string | null; adm_imovel_id: string | null; eh_administracao: boolean | null };

// A locação é com ou sem administração? O campo eh_administracao só foi preenchido nos registros importados (nos novos
// fica "false" mesmo quando há administração), então quem manda é o status e o vínculo com a Administração.
export function administracaoDaLocacao(t: DadosLocacao): Administracao {
  if (t.status?.includes("sem administração")) return "sem";
  if (t.adm_imovel_id || t.eh_administracao === true) return "com";
  // estes status têm o par "sem administração", então sozinhos querem dizer "com"
  if (t.status === "Imóvel em Locação" || t.status === "Transação Finalizada") return "com";
  return "indefinida";
}

// Qual contrato controlado vale para a transação (null = nenhum: a locação com administração segue como antes).
// Na locação ainda indefinida (em elaboração) o bloco aparece, e quem inicia confirma que é sem administração.
export function modeloDaTransacao(t: { tipo: string } & DadosLocacao): ModeloContrato | null {
  if (t.tipo === "Compra e Venda") return "compra_venda";
  if (t.tipo === "Locação" && administracaoDaLocacao(t) !== "com") return "locacao_sem_adm";
  return null;
}
