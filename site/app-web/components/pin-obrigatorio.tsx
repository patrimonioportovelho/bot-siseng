"use client";

import { PinForm } from "@/components/pin-form";
import { logoutAction } from "@/app/login/actions";

// Aviso que cobre a tela de quem entrou no administrativo e ainda não criou o PIN de 4 dígitos.
export function PinObrigatorio() {
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 px-4" role="dialog" aria-modal="true" aria-label="Criar PIN">
      <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
        <div className="text-lg font-bold text-gray-900 mb-1">Crie o seu PIN de 4 dígitos</div>
        <p className="text-xs text-gray-500 mb-4">
          Todo acesso ao administrativo precisa de um PIN. Ele autoriza os passos do contrato (gerar, enviar e fechar) e deixa registrado quem fez cada um. Se esquecer, é possível redefinir por e-mail.
        </p>
        <PinForm jaTem={false} />
        <form action={logoutAction} className="mt-4 text-center">
          <button type="submit" className="text-xs text-gray-400 hover:text-gray-700">
            Sair do sistema
          </button>
        </form>
      </div>
    </div>
  );
}
