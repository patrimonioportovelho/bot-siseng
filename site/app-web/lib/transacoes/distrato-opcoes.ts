// Constantes do pedido de distrato que também as telas (componentes de cliente) usam, sem puxar o banco.
import { STATUS_COMPRA_VENDA_OPCOES } from "@/lib/transacoes/opcoes";

// Status em que a venda fica enquanto o pedido de distrato espera a decisão do administrativo.
export const STATUS_PEDIDO_DISTRATO = STATUS_COMPRA_VENDA_OPCOES[0];
export const MINIMO_CARACTERES_CONDICOES = 10;
