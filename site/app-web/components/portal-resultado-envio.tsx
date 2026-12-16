// O que o corretor vê depois de tentar enviar: confirmação que substitui o formulário, ou o motivo em destaque.
import Link from "next/link";

export function EnvioConcluido({ titulo, incompleto, voltarHref, voltarRotulo, novoRotulo }: { titulo: string; incompleto?: boolean; voltarHref: string; voltarRotulo: string; novoRotulo: string }) {
  return (
    <div role="status" className="bg-green-50 border-2 border-green-300 rounded-xl p-6 flex flex-col items-center gap-3 text-center">
      <div className="w-12 h-12 rounded-full bg-green-600 text-white text-2xl flex items-center justify-center">✓</div>
      <h2 className="text-lg font-bold text-green-900">{titulo}</h2>
      <p className="text-sm text-gray-700">
        Já está no sistema e o administrativo vai dar sequência. <strong>Não precisa enviar de novo.</strong>
      </p>
      {incompleto && (
        <p className="text-xs rounded-lg p-2.5 border bg-amber-50 border-amber-200 text-amber-900">Parte dos dados não foi gravada. O administrativo vai conferir e completar — não envie de novo.</p>
      )}
      <div className="flex gap-2 flex-wrap justify-center mt-1">
        <Link href={voltarHref} className="bg-primary text-white rounded-lg px-5 py-2 text-sm font-semibold hover:opacity-90">
          {voltarRotulo}
        </Link>
        {/* recarrega a página: o formulário volta vazio */}
        <button type="button" onClick={() => window.location.reload()} className="bg-white border border-gray-300 text-gray-700 rounded-lg px-4 py-2 text-sm font-semibold hover:bg-gray-50">
          {novoRotulo}
        </button>
      </div>
    </div>
  );
}

// incerto: a conexão caiu depois de o pedido sair, então pode ter cadastrado
export function EnvioNaoConcluido({ erro, incerto }: { erro: string; incerto?: boolean }) {
  return (
    <div role="alert" className="bg-red-50 border-2 border-red-300 rounded-xl p-4 flex flex-col gap-1">
      <div className="text-sm font-bold text-red-800">{incerto ? "Não sabemos se a venda foi cadastrada" : "A venda não foi cadastrada"}</div>
      <p className="text-sm text-red-700">{erro}</p>
      <p className="text-xs text-gray-700">
        {incerto
          ? "Antes de enviar de novo, confira em Compra e Venda se ela já aparece. Se não aparecer, envie novamente."
          : "Corrija e envie de novo. O preenchimento fica salvo como rascunho neste navegador, mas os documentos anexados não."}
      </p>
    </div>
  );
}
