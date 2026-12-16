import type { AcessoEfetivo } from "@/lib/acessos";

// Quem aprova material, pede correção e reabre produção: o papel "Gerente de marketing" ou o Diretor.
export const ehGerenteMarketing = (acessos: readonly AcessoEfetivo[]) => acessos.includes("marketing_gerente") || acessos.includes("diretor");
