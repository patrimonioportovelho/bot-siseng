"use client";

import { useState } from "react";
import Link from "next/link";
import { BotaoSubmit } from "@/components/botao-submit";
import { TAMANHOS_IMOVEL, bloqueioDoDia, duracaoEstimada, horaFinal, mensagemDiaBloqueado, textoDuracao, type Bloqueio } from "@/lib/agenda/regras";

const CAMPO = "text-xs border border-gray-300 rounded-lg px-3 py-1.5 w-full outline-none focus:border-primary bg-white";
const ROTULO = "text-xs text-gray-600 block mb-1";

export function PortalSolicitarAtividade({
  imoveis,
  tipos,
  bloqueios,
  hoje,
  dataInicial,
  acao
}: {
  imoveis: { id: string; rotulo: string; temEndereco: boolean }[];
  tipos: string[];
  bloqueios: Bloqueio[];
  hoje: string;
  dataInicial: string;
  acao: (formData: FormData) => void | Promise<void>;
}) {
  const [tipo, setTipo] = useState("");
  const [tamanho, setTamanho] = useState("");
  const [data, setData] = useState(dataInicial);
  const [hora, setHora] = useState("09:00");
  const bloqueio = data ? bloqueioDoDia(data, bloqueios) : null;
  const duracao = duracaoEstimada(tamanho, tipo);
  const fim = horaFinal(hora, duracao);
  const semImovel = !imoveis.some((i) => i.temEndereco);

  return (
    <form action={acao} className="flex flex-col gap-2">
      <div>
        <label className={ROTULO}>Setor</label>
        <input disabled value="Marketing" className="text-xs border border-gray-200 bg-gray-50 text-gray-500 rounded-lg px-3 py-1.5 w-full" />
      </div>
      <div>
        <label className={ROTULO}>Imóvel cadastrado</label>
        <select name="imovel_id" className={CAMPO} defaultValue="" required>
          <option value="">— escolha o imóvel —</option>
          {imoveis.map((im) => (
            <option key={im.id} value={im.id} disabled={!im.temEndereco}>
              {im.rotulo}
              {im.temEndereco ? "" : " (sem endereço: complete o cadastro)"}
            </option>
          ))}
        </select>
        <p className="text-[11px] text-gray-400 mt-1">
          O marketing usa o endereço para calcular a distância. Não achou o imóvel?{" "}
          <Link href="/portal/gestao" className="text-primary underline">
            Cadastre em Gestão dos Imóveis
          </Link>
          .
        </p>
      </div>
      <div className="grid sm:grid-cols-[120px_1fr] gap-2">
        <div>
          <label className={ROTULO}>Tipo</label>
          <select name="tipo" className={CAMPO} value={tipo} onChange={(e) => setTipo(e.target.value)} required>
            <option value="">—</option>
            {tipos.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={ROTULO}>Tamanho do imóvel</label>
          <select name="tamanho" className={CAMPO} value={tamanho} onChange={(e) => setTamanho(e.target.value)} required>
            <option value="">— escolha —</option>
            {TAMANHOS_IMOVEL.map((t) => (
              <option key={t.id} value={t.id}>
                {t.rotulo}
                {tipo ? ` · cerca de ${textoDuracao(duracaoEstimada(t.id, tipo))}` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className={ROTULO}>Título</label>
        <input name="titulo" placeholder="Ex.: Vídeo de captação — Rua das Flores, 123" className={CAMPO} required />
      </div>
      <div>
        <label className={ROTULO}>Descrição (opcional)</label>
        <textarea name="descricao" rows={2} className={CAMPO} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className={ROTULO}>Data sugerida</label>
          <input type="date" name="data_sugerida" min={hoje} value={data} onChange={(e) => setData(e.target.value)} className={CAMPO} required />
        </div>
        <div>
          <label className={ROTULO}>Horário sugerido</label>
          <input type="time" name="horario_sugerido" value={hora} onChange={(e) => setHora(e.target.value)} className={CAMPO} />
        </div>
      </div>
      {duracao && (
        <div className="text-xs rounded-lg px-3 py-2 border bg-gray-50 border-gray-200 text-gray-700">
          ⏱ Tempo estimado das imagens: <strong>cerca de {textoDuracao(duracao)}</strong>
          {fim ? ` (das ${hora} até perto de ${fim})` : ""}. Deixe o imóvel disponível nesse intervalo.
        </div>
      )}
      {bloqueio && <div className="text-xs rounded-lg px-3 py-2 border bg-red-50 border-red-200 text-red-700">🔒 {mensagemDiaBloqueado(data, bloqueio)}</div>}
      {semImovel && <div className="text-xs rounded-lg px-3 py-2 border bg-amber-50 border-amber-200 text-amber-800">Você ainda não tem imóvel com endereço cadastrado em seu nome. Cadastre o imóvel para pedir ao marketing.</div>}
      {bloqueio || semImovel ? (
        <button type="button" disabled className="text-xs bg-gray-300 text-white rounded-lg px-3 py-1.5 font-semibold mt-1">
          Enviar pedido
        </button>
      ) : (
        <BotaoSubmit className="text-xs bg-primary text-white rounded-lg px-3 py-1.5 font-semibold mt-1" carregandoTexto="Enviando...">
          Enviar pedido
        </BotaoSubmit>
      )}
    </form>
  );
}
