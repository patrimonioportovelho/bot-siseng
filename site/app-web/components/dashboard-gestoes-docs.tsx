import { prisma } from "@/lib/prisma";
import { calcularGestoesDocs } from "@/lib/gestoes/indicadores";
import type { SignatarioGestao } from "@/lib/gestoes/assinatura-tipos";
import { Barras, Numero, Titulo } from "@/components/quadro-contratos";

// Bloco "Fichas e contratos de gestão" do Dashboard: quanto o texto padrão é alterado e como são assinados.
// Vale o histórico todo (não segue o período do topo).
async function carregar(lojasFiltro: string[]) {
  const gestoes = await prisma.gestoes.findMany({
    // imóvel sem loja definida aparece em qualquer filtro, como no quadro de Gestões
    where: { excluido: false, imoveis: { OR: [{ loja_id: { in: lojasFiltro } }, { loja_id: null }] } },
    select: { id: true, parceiros: { select: { nome: true } } }
  });
  const corretor = new Map(gestoes.map((g) => [g.id, g.parceiros?.nome ?? "Sem corretor"]));
  const contratos = await prisma.contratos_cv.findMany({ where: { gestao_id: { in: [...corretor.keys()] } } });
  const ids = contratos.map((c) => c.id);
  const [eventos, envios] = await Promise.all([
    prisma.contratos_cv_eventos.findMany({ where: { contrato_id: { in: ids } }, select: { contrato_id: true, seq: true, tipo: true, detalhe: true } }),
    prisma.contratos_cv_assinaturas.findMany({ where: { contrato_id: { in: ids }, status: "assinado" }, select: { contrato_id: true, signatarios: true } })
  ]);
  return calcularGestoesDocs(
    // documento apenas aberto (sem texto e sem assinatura) não entra na conta
    contratos
      .filter((c) => c.versao_atual > 0 || c.status === "assinado")
      .map((c) => ({
        modelo: c.modelo,
        status: c.status,
        versaoAtual: c.versao_atual,
        abertoEm: c.aberto_em,
        assinadoEm: c.assinado_em,
        corretor: corretor.get(c.gestao_id!)!,
        eventos: eventos.filter((e) => e.contrato_id === c.id),
        signatarios: envios.filter((e) => e.contrato_id === c.id).flatMap((e) => (e.signatarios ?? []) as unknown as SignatarioGestao[])
      }))
  );
}

export async function DashboardGestoesDocs({ lojasFiltro }: { lojasFiltro: string[] }) {
  // uma falha aqui não pode derrubar o resto do Dashboard
  const d = await carregar(lojasFiltro).catch((e) => {
    console.error("dashboard gestões:", e instanceof Error ? e.message : e);
    return null;
  });
  if (!d) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5 text-xs text-gray-500">
        Fichas e contratos de gestão: não consegui calcular agora. Atualize a página em alguns minutos.
      </div>
    );
  }
  return <QuadroGestoesDocs d={d} />;
}

export function QuadroGestoesDocs({ d }: { d: ReturnType<typeof calcularGestoesDocs> }) {
  const semMudanca = (t: typeof d.ficha) => (t.gerados ? `${Math.round(((t.gerados - t.comAlteracao) / t.gerados) * 100)}%` : "—");
  const situacao = (t: typeof d.ficha) => `${t.emPreparo} em preparo, ${t.aguardando} aguardando, ${t.assinados} assinado(s)`;
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5">
      <div className="text-sm font-bold text-gray-800">Fichas de captação e contratos de gestão</div>
      <p className="text-[11px] text-gray-400 mb-3">Documentos preparados pelo sistema. Histórico todo, não segue o período acima.</p>
      {d.total === 0 ? (
        <p className="text-xs text-gray-400">Os números aparecem a partir do primeiro documento preparado.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
            <Numero rotulo="Fichas de captação" valor={String(d.ficha.total)} nota={situacao(d.ficha)} />
            <Numero rotulo="Contratos de gestão" valor={String(d.contrato.total)} nota={situacao(d.contrato)} />
            <Numero rotulo="Usados no padrão RE/MAX" valor={`${semMudanca(d.ficha)} · ${semMudanca(d.contrato)}`} nota="sem alteração no texto: fichas · contratos" />
            <Numero rotulo="Da abertura à assinatura" valor={d.diasAteAssinar === null ? "—" : `${d.diasAteAssinar.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`} nota={`média de ${d.assinados} assinado(s)`} />
          </div>
          <div className="grid md:grid-cols-3 gap-5 mb-5">
            <div>
              <Titulo>O que mais mudam na ficha</Titulo>
              <Barras itens={d.ficha.trechos} total={d.ficha.gerados} vazio="Nenhuma alteração até agora." />
            </div>
            <div>
              <Titulo>O que mais mudam no contrato</Titulo>
              <Barras itens={d.contrato.trechos} total={d.contrato.gerados} vazio="Nenhuma alteração até agora." />
            </div>
            <div>
              <Titulo>Como assinaram (por pessoa)</Titulo>
              <Barras itens={d.formas} vazio="Nenhuma assinatura ainda." />
            </div>
          </div>
          <Titulo>Por corretor</Titulo>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-gray-400">
                <th className="font-medium py-1">Corretor</th>
                <th className="font-medium py-1 text-right">Documentos</th>
                <th className="font-medium py-1 text-right">Com alteração</th>
                <th className="font-medium py-1 text-right">Assinados</th>
              </tr>
            </thead>
            <tbody>
              {d.corretores.map((c) => (
                <tr key={c.nome} className="border-t border-gray-100 text-gray-700">
                  <td className="py-1">{c.nome}</td>
                  <td className="py-1 text-right tabular-nums">{c.documentos}</td>
                  <td className="py-1 text-right tabular-nums">{c.alterados}</td>
                  <td className="py-1 text-right tabular-nums">{c.assinados}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
