"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { definirPinAction, pedirRedefinicaoPinAction, redefinirPinAction } from "@/app/meu-pin/actions";

const CAMPO = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:border-primary";
const LABEL = "text-xs text-gray-600 block mb-1";
const soNumeros = (v: string) => v.replace(/\D/g, "").slice(0, 4);

// Criar, trocar ou redefinir (por e-mail) o PIN de 4 dígitos. Usado na página "Meu PIN" e no aviso obrigatório.
export function PinForm({ jaTem, token, aoConcluir }: { jaTem: boolean; token?: string; aoConcluir?: () => void }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [confirma, setConfirma] = useState("");
  const [senha, setSenha] = useState("");
  const [pinAtual, setPinAtual] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [esqueci, setEsqueci] = useState(false);

  async function salvar() {
    setErro("");
    setAviso("");
    setOcupado(true);
    try {
      const r = token ? await redefinirPinAction({ token, pin, confirma }) : await definirPinAction({ pin, confirma, senha: esqueci || !jaTem ? senha : undefined, pinAtual: jaTem && !esqueci ? pinAtual : undefined });
      if (!r.ok) {
        setErro(r.erro);
        return;
      }
      setPin("");
      setConfirma("");
      setSenha("");
      setPinAtual("");
      setAviso("PIN salvo.");
      aoConcluir?.();
      router.refresh();
    } catch {
      setErro("Não foi possível salvar agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function pedirEmail() {
    setErro("");
    setAviso("");
    setOcupado(true);
    try {
      const r = await pedirRedefinicaoPinAction();
      if (!r.ok) setErro(r.erro);
      else setAviso(r.aviso ?? "Link enviado por e-mail.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {!token && jaTem && !esqueci && (
        <div>
          <label className={LABEL}>PIN atual</label>
          <input className={CAMPO} type="password" inputMode="numeric" autoComplete="off" value={pinAtual} onChange={(e) => setPinAtual(soNumeros(e.target.value))} placeholder="••••" />
        </div>
      )}
      {!token && (!jaTem || esqueci) && (
        <div>
          <label className={LABEL}>Sua senha de login (para confirmar que é você)</label>
          <input className={CAMPO} type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL}>{jaTem || token ? "Novo PIN (4 números)" : "Crie seu PIN (4 números)"}</label>
          <input className={CAMPO} type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(soNumeros(e.target.value))} placeholder="••••" />
        </div>
        <div>
          <label className={LABEL}>Confirme o PIN</label>
          <input className={CAMPO} type="password" inputMode="numeric" autoComplete="off" value={confirma} onChange={(e) => setConfirma(soNumeros(e.target.value))} placeholder="••••" />
        </div>
      </div>
      {erro && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{erro}</div>}
      {aviso && <div className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg p-3">{aviso}</div>}
      <div className="flex items-center gap-3 flex-wrap">
        <button type="button" onClick={() => void salvar()} disabled={ocupado || pin.length !== 4 || confirma.length !== 4} className="text-sm bg-primary text-white rounded-lg px-5 py-2 font-semibold disabled:opacity-50">
          {ocupado ? "Salvando..." : jaTem || token ? "Salvar novo PIN" : "Criar PIN"}
        </button>
        {!token && jaTem && (
          <>
            <button type="button" onClick={() => setEsqueci((v) => !v)} className="text-xs text-gray-500 underline">
              {esqueci ? "Lembrei do PIN atual" : "Esqueci o PIN atual"}
            </button>
            <button type="button" onClick={() => void pedirEmail()} disabled={ocupado} className="text-xs text-primary underline">
              Redefinir por e-mail
            </button>
          </>
        )}
      </div>
      <p className="text-[11px] text-gray-400 leading-relaxed">
        O PIN autoriza os passos do contrato (gerar, enviar e fechar) e fica registrado com o seu nome. Não compartilhe. Três erros seguidos bloqueiam por 15 minutos.
      </p>
    </div>
  );
}
