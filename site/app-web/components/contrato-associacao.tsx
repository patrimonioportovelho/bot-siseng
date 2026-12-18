"use client";

// Contrato de associação do corretor e do corretor estagiário, na ficha do parceiro: o mesmo painel da ficha de
// captação e do contrato de gestão, ligado às ações do parceiro.
import { GestaoDocumento, type AcoesDocumento } from "@/components/gestao-documento";
import type { GestaoDocTela } from "@/lib/gestoes/documento";
import * as a from "@/app/parceiros/documento-actions";

export function ContratoAssociacao({ parceiroId, dados, podeEditar, faltas }: { parceiroId: string; dados: GestaoDocTela; podeEditar: boolean; faltas: string[] }) {
  const acoes = {
    abrirAssinadoGestaoAction: (i) => a.abrirAssinadoAssociacaoAction(parceiroId, i),
    abrirVersaoGestaoAction: (v, f) => a.abrirVersaoAssociacaoAction(parceiroId, v, f),
    atualizarAssinaturaGestaoAction: () => a.atualizarAssinaturaAssociacaoAction(parceiroId),
    baixaPessoaGestaoAction: (i, b) => a.baixaPessoaAssociacaoAction(parceiroId, i, b),
    baixaTotalGestaoAction: (b) => a.baixaTotalAssociacaoAction(parceiroId, b),
    cancelarEnvioGestaoAction: () => a.cancelarEnvioAssociacaoAction(parceiroId),
    enviarGestaoAction: (l) => a.enviarAssociacaoAction(parceiroId, l),
    gerarDefinitivoGestaoAction: () => a.gerarDefinitivoAssociacaoAction(parceiroId),
    lerTextoGestaoAction: (v) => a.lerTextoAssociacaoAction(parceiroId, v),
    linkClienteGestaoAction: () => a.linkAssociacaoAction(parceiroId),
    prepararAnexoAssinadoAction: (n) => a.prepararAnexoAssinadoAssociacaoAction(parceiroId, n),
    prepararDocumentoAction: () => a.prepararAssociacaoAction(parceiroId),
    reabrirGestaoAction: () => a.reabrirAssociacaoAction(parceiroId),
    reenviarConvitesGestaoAction: () => a.reenviarConvitesAssociacaoAction(parceiroId),
    salvarEdicaoGestaoAction: (n, itens) => a.salvarEdicaoAssociacaoAction(parceiroId, n, itens)
  } satisfies AcoesDocumento;
  return (
    <div className="flex flex-col gap-3">
      {podeEditar && dados.status === "sem_documento" && faltas.length > 0 && (
        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
          Para preparar o contrato, complete o cadastro. Falta: <strong>{faltas.join(", ")}</strong>.
        </div>
      )}
      <GestaoDocumento area="admin" gestaoId={parceiroId} dados={dados} podeEditar={podeEditar} acoes={acoes} />
    </div>
  );
}
