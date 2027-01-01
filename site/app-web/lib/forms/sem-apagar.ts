import { useActionState, useCallback, useRef } from "react";

// O React 19 limpa o formulário depois de toda action, mesmo quando ela devolve { erro } — e apagava o que a
// pessoa tinha digitado. Este é o useActionState com uma trava: a limpeza (evento "reset" do navegador) é
// barrada só quando volta erro. Quando dá certo, tudo continua como antes.
// A trava é ligada direto no elemento (ref), porque o onReset do React não dispara: o React desliga os
// próprios eventos no instante em que limpa o formulário.
// Uso: const [resultado, formAction, travaLimpeza] = useFormularioSemApagar(action);
//      <form action={formAction} ref={travaLimpeza}>
export function useFormularioSemApagar<R>(action: (anterior: R, dados: FormData) => Promise<R>) {
  const deuErro = useRef(false);
  const [resultado, formAction] = useActionState<R | undefined, FormData>(async (anterior, dados) => {
    const retorno = await action(anterior as R, dados);
    deuErro.current = Boolean((retorno as { erro?: unknown } | undefined)?.erro);
    return retorno;
  }, undefined as Awaited<R> | undefined);
  const travaLimpeza = useCallback((form: HTMLFormElement | null) => {
    if (!form) return;
    const travar = (e: Event) => {
      if (deuErro.current) e.preventDefault();
    };
    form.addEventListener("reset", travar);
    return () => form.removeEventListener("reset", travar);
  }, []);
  return [resultado, formAction, travaLimpeza] as const;
}
