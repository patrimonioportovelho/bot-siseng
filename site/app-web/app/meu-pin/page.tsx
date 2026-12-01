import { Topbar } from "@/components/topbar";
import { PinForm } from "@/components/pin-form";
import { requireAdminSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

// "Meu PIN": cada pessoa do administrativo cria, troca ou redefine (por e-mail) o seu PIN de 4 dígitos.
export default async function MeuPinPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const sessao = await requireAdminSession();
  const { token } = await searchParams;
  const p = await prisma.parceiros.findUnique({ where: { id: sessao.parceiroId }, select: { pin_hash: true, pin_definido_em: true } });
  const jaTem = !!p?.pin_hash;

  return (
    <div>
      <Topbar />
      <div className="max-w-md">
        <div className="text-lg font-bold text-gray-900 mb-1">Meu PIN</div>
        <p className="text-xs text-gray-500 mb-4">
          {token ? "Escolha o seu novo PIN de 4 números." : jaTem ? `PIN criado em ${p?.pin_definido_em?.toLocaleDateString("pt-BR", { timeZone: "America/Porto_Velho" })}. Você pode trocá-lo aqui.` : "Você ainda não tem PIN. Crie agora: ele é exigido para gerar e enviar contratos."}
        </p>
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <PinForm jaTem={jaTem} token={token} />
        </div>
      </div>
    </div>
  );
}
