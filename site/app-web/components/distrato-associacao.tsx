"use client";

// Distrato do contrato de associação do corretor e do estagiário, na ficha do parceiro: só dá para fazer quem já tinha contrato
// (assinado no sistema, ou confirmado aqui pelo administrativo). Depois de assinado por todos o cadastro vira Inativo.
import { useState } from "react";
import { GestaoDocumento, type AcoesDocumento } from "@/components/gestao-documento";
import type { GestaoDocTela } from "@/lib/gestoes/documento";
import * as a from "@/app/parceiros/documento-actions";

const CAMPO = "w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white disabled:bg-gray-50 disabled:text-gray-500";
const dia = (iso: string) => iso.split("-").reverse().join("/");

export function DistratoAssociacao({ parceiroId, dados, podeEditar }: { parceiroId: string; dados: GestaoDocTela; podeEditar: boolean }) {
  const d = dados.distrato;
  const quem = dados.modelo.includes("estagiario") ? "corretor estagiário" : "corretor";
  const original = d?.original ?? null;
  const [dataSaida, setDataSaida] = useState(d?.params?.dataSaida ?? "");
  const [contratoData, setContratoData] = useState(d?.params?.contratoData ?? "");
  const [clicksign, setClicksign] = useState(d?.params?.contratoClicksign ?? original?.clicksign ?? "");
  const [confirmado, setConfirmado] = useState(d?.params?.origem === "informado");
  const editavel = podeEditar && (dados.status === "sem_documento" || dados.status === "em_edicao");
  const entrada = () => ({ dataSaida, contratoData: original ? original.data : contratoData, contratoClicksign: clicksign, confirmado });

  const acoes = {
    abrirAssinadoGestaoAction: (i) => a.abrirAssinadoDistratoAction(parceiroId, i),
    abrirVersaoGestaoAction: (v, f) => a.abrirVersaoDistratoAction(parceiroId, v, f),
    atualizarAssinaturaGestaoAction: () => a.atualizarAssinaturaDistratoAction(parceiroId),
    baixaPessoaGestaoAction: (i, b) => a.baixaPessoaDistratoAction(parceiroId, i, b),
    baixaTotalGestaoAction: (b) => a.baixaTotalDistratoAction(parceiroId, b),
    cancelarEnvioGestaoAction: () => a.cancelarEnvioDistratoAction(parceiroId),
    enviarGestaoAction: (l) => a.enviarDistratoAction(parceiroId, l),
    gerarDefinitivoGestaoAction: () => a.gerarDefinitivoDistratoAction(parceiroId),
    lerTextoGestaoAction: (v) => a.lerTextoDistratoAction(parceiroId, v),
    linkClienteGestaoAction: () => a.linkDistratoAction(parceiroId),
    prepararAnexoAssinadoAction: (n) => a.prepararAnexoAssinadoAssociacaoAction(parceiroId, n),
    prepararDocumentoAction: () => a.prepararDistratoAction(parceiroId, entrada()),
    reabrirGestaoAction: () => a.reabrirDistratoAction(parceiroId),
    reenviarConvitesGestaoAction: () => a.reenviarConvitesDistratoAction(parceiroId),
    salvarEdicaoGestaoAction: (n, itens) => a.salvarEdicaoDistratoAction(parceiroId, n, itens)
  } satisfies AcoesDocumento;

  const mostrarForm = dados.status === "sem_documento" || dados.status === "em_edicao";
  return (
    <div className="flex flex-col gap-3">
      {mostrarForm && (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-gray-600">
            O distrato só pode ser feito para quem já tinha contrato de associação. Quando ele for assinado por todos (Clicksign ou baixa manual), o cadastro do {quem} passa automaticamente para <strong>Inativo</strong>
            , com a data de saída abaixo.
          </p>
          {original ? (
            <div className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg p-3">
              Contrato de associação assinado em <strong>{dia(original.data)}</strong> (registrado no sistema){original.clicksign ? <>, documento Clicksign nº {original.clicksign}</> : null}.
            </div>
          ) : (
            <div className="border border-amber-200 bg-amber-50 rounded-lg p-3 flex flex-col gap-2">
              <div className="text-xs text-amber-900">Não há contrato de associação assinado no sistema para este {quem}. Confirme que o contrato existe e informe quando foi assinado.</div>
              <label className="text-xs text-gray-800 flex items-center gap-2">
                <input type="checkbox" checked={confirmado} disabled={!editavel} onChange={(e) => setConfirmado(e.target.checked)} />
                Confirmo que este {quem} já tinha contrato de associação assinado
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-[11px] text-gray-700">
                  Data em que o contrato foi assinado
                  <input type="date" className={CAMPO} value={contratoData} disabled={!editavel || !confirmado} onChange={(e) => setContratoData(e.target.value)} />
                </label>
                <label className="text-[11px] text-gray-700">
                  Nº do documento na Clicksign (se houver)
                  <input className={CAMPO} value={clicksign} disabled={!editavel || !confirmado} onChange={(e) => setClicksign(e.target.value)} />
                </label>
              </div>
            </div>
          )}
          <label className="text-[11px] text-gray-700 sm:max-w-xs">
            Data de saída do {quem}
            <input type="date" className={CAMPO} value={dataSaida} disabled={!editavel} onChange={(e) => setDataSaida(e.target.value)} />
          </label>
          {d && d.faltas.length > 0 && editavel && (
            <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
              Para preparar o distrato, complete o cadastro. Falta: <strong>{d.faltas.join(", ")}</strong>.
            </div>
          )}
        </div>
      )}
      {!mostrarForm && d?.params && (
        <div className="text-xs text-gray-600">
          Contrato original assinado em {dia(d.params.contratoData)}
          {d.params.origem === "informado" ? " (confirmado pelo administrativo)" : ""}. Data de saída: <strong>{dia(d.params.dataSaida)}</strong>.
        </div>
      )}
      <GestaoDocumento area="admin" gestaoId={parceiroId} dados={dados} podeEditar={podeEditar} acoes={acoes} />
    </div>
  );
}
