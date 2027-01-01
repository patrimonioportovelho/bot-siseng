// Contratos que passam pelo fluxo controlado (PIN, versões, histórico, editor em blocos). Arquivo puro: tela e servidor.
// Para incluir outro contrato: acrescentar aqui, o montador de dados em lib/documentos/gerar.ts e a conferência.

export type ModeloContrato = "compra_venda" | "locacao_sem_adm" | "locacao_com_adm";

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
    identificador: "compra e venda",
    // assinatura eletrônica: como cada um entra na Clicksign
    clicksign: true,
    roleDono: "seller",
    roleOutro: "buyer",
    papelJV: "JV Imobiliária",
    roleJV: "intermediary",
    jvAssinaPeloDono: false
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
    identificador: "locação sem administração",
    clicksign: false,
    roleDono: "lessor",
    roleOutro: "lessee",
    papelJV: "JV Imobiliária",
    roleJV: "intermediary",
    jvAssinaPeloDono: false
  },
  locacao_com_adm: {
    titulo: "Contrato de Locação (com administração)",
    nome: "locação",
    negocio: "locação",
    tipoDocumento: "contrato_locacao",
    modulo: "locacao",
    dono: "Locador",
    outro: "Locatário",
    corretorDono: "Corretor do locador",
    corretorOutro: "Corretor do locatário",
    rotuloValor: "Valor do aluguel",
    identificador: "locação com administração",
    clicksign: true,
    roleDono: "lessor",
    roleOutro: "lessee",
    papelJV: "Administradora (JV Imobiliária)",
    roleJV: "administrator",
    // a JV assina pelo locador (mandato): o locador não é signatário
    jvAssinaPeloDono: true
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
  if (t.tipo === "Locação") return administracaoDaLocacao(t) === "com" ? "locacao_com_adm" : "locacao_sem_adm";
  return null;
}
