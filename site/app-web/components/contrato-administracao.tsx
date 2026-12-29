"use client";

// Contrato de administração, na aba "Contrato" da administração: o mesmo painel da ficha de captação, do contrato de
// gestão e do de associação, ligado às ações da administração.
import { GestaoDocumento, type AcoesDocumento } from "@/components/gestao-documento";
import type { GestaoDocTela } from "@/lib/gestoes/documento";
import * as a from "@/app/administracoes/documento-actions";

export function ContratoAdministracao({ admId, dados, podeEditar, faltas }: { admId: string; dados: GestaoDocTela; podeEditar: boolean; faltas: { impede: string[]; avisos: string[] } }) {
  const acoes = {
    abrirAssinadoGestaoAction: (i) => a.abrirAssinadoContratoAdmAction(admId, i),
    abrirVersaoGestaoAction: (v, f) => a.abrirVersaoContratoAdmAction(admId, v, f),
    atualizarAssinaturaGestaoAction: () => a.atualizarAssinaturaContratoAdmAction(admId),
    baixaPessoaGestaoAction: (i, b) => a.baixaPessoaContratoAdmAction(admId, i, b),
    baixaTotalGestaoAction: (b) => a.baixaTotalContratoAdmAction(admId, b),
    cancelarEnvioGestaoAction: () => a.cancelarEnvioContratoAdmAction(admId),
    enviarGestaoAction: (l) => a.enviarContratoAdmAction(admId, l),
    gerarDefinitivoGestaoAction: () => a.gerarDefinitivoContratoAdmAction(admId),
    lerTextoGestaoAction: (v) => a.lerTextoContratoAdmAction(admId, v),
    linkClienteGestaoAction: () => a.linkContratoAdmAction(admId),
    prepararAnexoAssinadoAction: (n) => a.prepararAnexoAssinadoContratoAdmAction(admId, n),
    prepararDocumentoAction: () => a.prepararContratoAdmAction(admId),
    reabrirGestaoAction: () => a.reabrirContratoAdmAction(admId),
    reenviarConvitesGestaoAction: () => a.reenviarConvitesContratoAdmAction(admId),
    salvarEdicaoGestaoAction: (n, itens) => a.salvarEdicaoContratoAdmAction(admId, n, itens)
  } satisfies AcoesDocumento;
  const aberto = dados.status === "sem_documento" || dados.status === "em_edicao";
  return (
    <div className="flex flex-col gap-3">
      {podeEditar && aberto && faltas.impede.length > 0 && (
        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Para preparar o contrato, complete o cadastro. Falta: <strong>{faltas.impede.join(", ")}</strong>.
        </div>
      )}
      {podeEditar && aberto && faltas.avisos.length > 0 && (
        <div className="text-xs text-gray-600 bg-white border border-gray-200 rounded-lg p-3">
          Vale conferir antes de enviar, para o texto não sair em branco: <strong>{faltas.avisos.join("; ")}</strong>.
        </div>
      )}
      <GestaoDocumento area="admin" gestaoId={admId} dados={dados} podeEditar={podeEditar} acoes={acoes} />
    </div>
  );
}
