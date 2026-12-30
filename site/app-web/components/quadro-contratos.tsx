// Desenho do bloco "Contratos de Compra e Venda" do Dashboard (só recebe os números prontos).
import Link from "next/link";
import { duracao, type calcularIndicadores, type calcularPerfil, type Contagem, type Tempo } from "@/lib/contratos/indicadores";

type Indicadores = ReturnType<typeof calcularIndicadores>;
type Perfil = ReturnType<typeof calcularPerfil>;

const decimal = (v: number | null) => (v === null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export function Numero({ rotulo, valor, nota }: { rotulo: string; valor: string; nota: string }) {
  return (
    <div className="bg-gray-50 border border-gray-100 rounded-xl p-3">
      <div className="text-xs text-gray-500">{rotulo}</div>
      <div className="text-lg font-bold mt-1 text-gray-900">{valor}</div>
      <div className="text-[11px] text-gray-400">{nota}</div>
    </div>
  );
}

export const Titulo = ({ children }: { children: React.ReactNode }) => <div className="text-xs font-semibold text-gray-600 mb-2">{children}</div>;
const Vazio = ({ children }: { children: React.ReactNode }) => <p className="text-xs text-gray-400">{children}</p>;

// Barras de uma série só: o número vai escrito ao lado, sem depender de cor.
export function Barras({ itens, total, vazio }: { itens: Contagem[]; total?: number; vazio: string }) {
  const maior = Math.max(...itens.map((i) => i.vezes), 0);
  if (maior === 0) return <Vazio>{vazio}</Vazio>;
  return (
    <ul className="flex flex-col gap-1.5">
      {itens.map((i) => (
        <li key={i.rotulo} className="flex items-center gap-2 text-xs" title={`${i.rotulo}: ${i.vezes}${total ? ` de ${total}` : ""}`}>
          <span className="w-36 shrink-0 text-gray-600 truncate">{i.rotulo}</span>
          <span className="flex-1 h-2.5">
            <span className="block h-2.5 rounded-r bg-primary" style={{ width: `${i.vezes ? Math.max(2, (i.vezes / (total || maior)) * 100) : 0}%` }} />
          </span>
          <span className="w-16 shrink-0 text-right font-semibold text-gray-800 tabular-nums">
            {i.vezes}
            {total ? <span className="font-normal text-gray-400"> ({Math.round((i.vezes / total) * 100)}%)</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TabelaTempos({ linhas, vazio }: { linhas: Tempo[]; vazio: string }) {
  if (!linhas.length) return <Vazio>{vazio}</Vazio>;
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-gray-400">
          <th className="font-medium py-1">Quem</th>
          <th className="font-medium py-1 text-right">Tempo médio</th>
          <th className="font-medium py-1 text-right">Assinaram</th>
          <th className="font-medium py-1 text-right">Faltam</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={l.rotulo} className="border-t border-gray-100 text-gray-700">
            <td className="py-1">{l.rotulo}</td>
            <td className="py-1 text-right font-semibold text-gray-900 tabular-nums">{duracao(l.media)}</td>
            <td className="py-1 text-right tabular-nums">{l.assinaram}</td>
            <td className="py-1 text-right tabular-nums">{l.pendentes}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TabelaPerfil({ perfil }: { perfil: Perfil }) {
  const { compradores: c, vendedores: v } = perfil;
  const linhas: [string, string | number, string | number][] = [
    ["Pessoas", c.pessoas, v.pessoas],
    ["Mulheres", c.mulheres, v.mulheres],
    ["Homens", c.homens, v.homens],
    ["Sexo não informado", c.sexoNaoInformado, v.sexoNaoInformado],
    ["Empresas", c.empresas, v.empresas],
    ["Idade média na venda", c.idadeMedia === null ? "—" : `${c.idadeMedia} anos`, v.idadeMedia === null ? "—" : `${v.idadeMedia} anos`],
    ["Casados", c.casados, v.casados],
    ["Solteiros", c.solteiros, v.solteiros],
    ["Divorciados", c.divorciados, v.divorciados]
  ];
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-gray-400">
          <th className="font-medium py-1" />
          <th className="font-medium py-1 text-right">Compradores</th>
          <th className="font-medium py-1 text-right">Vendedores</th>
        </tr>
      </thead>
      <tbody>
        {linhas.map(([rotulo, a, b]) => (
          <tr key={rotulo} className="border-t border-gray-100 text-gray-700">
            <td className="py-1">{rotulo}</td>
            <td className="py-1 text-right tabular-nums">{a}</td>
            <td className="py-1 text-right tabular-nums">{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function QuadroContratos({ indicadores: i, perfil }: { indicadores: Indicadores; perfil: Perfil }) {
  const s = (chave: string) => i.porStatus[chave] ?? 0;
  const a = i.alteracoes;
  const primeiros = i.assinaturas.primeiroPorParte.reduce((t, x) => t + x.vezes, 0);
  const link = (transacaoId: string) => `/transacoes/${transacaoId}`;

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 mb-5">
      <div className="text-sm font-bold text-gray-800">Contratos de Compra e Venda</div>
      <p className="text-sm text-gray-800 mt-1">
        <strong>{plural(i.assinadas.total, "venda com contrato assinado", "vendas com contrato assinado")}</strong>: {i.assinadas.peloSistema} pelo sistema e {i.assinadas.soClicksign} na Clicksign, fora dele.
      </p>
      <p className="text-[11px] text-gray-400 mb-3">
        {plural(i.total, "contrato feito", "contratos feitos")} pelo sistema: {s("em_edicao")} em edição, {s("definitivo")} definitivo(s), {s("em_assinatura")} em assinatura, {s("assinado")} assinado(s), {s("cancelado")} cancelado(s). Alterações, versões e prazo até o definitivo contam só esses; os quadros de assinatura somam
        os da Clicksign. Histórico todo, não segue o período acima.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <Numero rotulo="Alterações por contrato (média)" valor={decimal(a.media)} nota={`${a.total} no total: ${a.noTexto} no texto, ${a.peloCadastro} pelo cadastro`} />
        <Numero rotulo="Versões por contrato (média)" valor={decimal(a.versoesMedia)} nota={`${plural(a.reaberturas, "reabertura", "reaberturas")} de definitivo`} />
        <Numero rotulo="Da abertura ao definitivo" valor={duracao(i.prazos.ateDefinitivo.media)} nota={`média de ${plural(i.prazos.ateDefinitivo.n, "contrato", "contratos")}`} />
        <Numero rotulo="Do envio à última assinatura" valor={duracao(i.prazos.envioAteTodos.media)} nota={i.prazos.envioAteTodos.n ? `média de ${plural(i.prazos.envioAteTodos.n, "envio", "envios")}` : "nenhum envio concluído ainda"} />
      </div>

      {i.aguardando.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-5">
          <Titulo>Aguardando assinatura</Titulo>
          <ul className="flex flex-col gap-1 text-xs text-gray-700">
            {i.aguardando.map((x) => (
              <li key={x.transacaoId + x.enviadoEm.getTime()}>
                <Link href={link(x.transacaoId)} className="font-semibold text-primary hover:underline">
                  {x.codigo}
                </Link>{" "}
                · enviado há {duracao(Date.now() - x.enviadoEm.getTime())} · {x.assinaram} de {x.total} assinaram
                {x.faltam.length > 0 && <> · falta: {x.faltam.join(", ")}</>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-5 mb-5">
        <div>
          <Titulo>Quem assina primeiro: comprador ou vendedor</Titulo>
          <Barras itens={i.assinaturas.primeiroPorParte} total={primeiros || undefined} vazio="Nenhum cliente assinou ainda." />
          <p className="text-[11px] text-gray-400 mt-1">Só entre os clientes; a assinatura do corretor não conta.</p>
        </div>
        <div>
          <Titulo>Quem assina primeiro: mulher ou homem</Titulo>
          <Barras itens={i.assinaturas.primeiroPorSexo} total={primeiros || undefined} vazio="Nenhum cliente assinou ainda." />
        </div>
        <div>
          <Titulo>Tempo até assinar, por parte</Titulo>
          <TabelaTempos linhas={i.assinaturas.tempoPorParte} vazio="Nenhum envio para assinatura ainda." />
        </div>
        <div>
          <Titulo>Tempo até assinar, clientes por sexo</Titulo>
          <TabelaTempos linhas={i.assinaturas.tempoPorSexo} vazio="Nenhum envio para assinatura ainda." />
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-5 mb-5">
        <div>
          <Titulo>O que mais muda no cadastro</Titulo>
          <Barras itens={i.camposMaisAlterados} vazio="Nenhuma mudança de cadastro depois da primeira minuta." />
        </div>
        <div>
          <Titulo>Contratos com mais alterações</Titulo>
          {i.maisAlterados.length === 0 ? (
            <Vazio>Nenhum contrato alterado ainda.</Vazio>
          ) : (
            <ul className="flex flex-col gap-1 text-xs text-gray-700">
              {i.maisAlterados.map((x) => (
                <li key={x.transacaoId}>
                  <Link href={link(x.transacaoId)} className="font-semibold text-primary hover:underline">
                    {x.codigo}
                  </Link>{" "}
                  · {plural(x.alteracoes, "alteração", "alterações")} · {plural(x.reaberturas, "reabertura", "reaberturas")}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-gray-400 mt-2">
            No editor: {a.trechos.alterados} trecho(s) alterado(s), {a.trechos.incluidos} incluído(s), {a.trechos.removidos} removido(s).
          </p>
        </div>
        <div>
          <Titulo>Motivos das últimas reaberturas</Titulo>
          {i.reaberturasRecentes.length === 0 ? (
            <Vazio>Nenhum definitivo foi reaberto.</Vazio>
          ) : (
            <ul className="flex flex-col gap-1 text-xs text-gray-700">
              {i.reaberturasRecentes.map((x) => (
                <li key={x.transacaoId + x.ts}>
                  <Link href={link(x.transacaoId)} className="font-semibold text-primary hover:underline">
                    {x.codigo}
                  </Link>{" "}
                  · {x.motivo}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        <div>
          <Titulo>Quem compra e quem vende ({plural(perfil.vendas, "venda", "vendas")})</Titulo>
          <TabelaPerfil perfil={perfil} />
        </div>
        <div>
          <Titulo>Forma de pagamento</Titulo>
          <Barras itens={perfil.pagamento.itens} total={perfil.pagamento.comCondicoes || undefined} vazio="Nenhuma venda com condições de pagamento preenchidas." />
          <p className="text-[11px] text-gray-400 mt-2">
            Sobre as {perfil.pagamento.comCondicoes} de {perfil.vendas} vendas com as condições de pagamento preenchidas.
          </p>
        </div>
      </div>
    </div>
  );
}
