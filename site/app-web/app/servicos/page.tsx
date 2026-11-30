import { ServicosHeader } from "@/components/servicos-header";
import { requireServicosSession } from "@/lib/servicos-auth";

export const dynamic = "force-dynamic";

// Endereço do SisEng Serviços que está no ar hoje: o trabalho continua nele até os módulos chegarem aqui.
const SISTEMA_ATUAL = "https://siseng-servicos.vercel.app";

const MODULOS = [
  { nome: "Demandas", descricao: "Quadro das demandas de regularização e licenciamento, com processos por órgão e prazos." },
  { nome: "Clientes e imóveis", descricao: "O mesmo cadastro da imobiliária, sem digitar duas vezes." },
  { nome: "Documentos", descricao: "Procurações, requerimentos, orçamentos e memoriais." },
  { nome: "Financeiro dos serviços", descricao: "Recebimentos e despesas das demandas." },
  { nome: "Mapa e topografia", descricao: "Lotes, georreferenciamento, plantas e DXF." }
];

export default async function ServicosHomePage() {
  const session = await requireServicosSession();

  return (
    <div className="min-h-screen bg-gray-50">
      <ServicosHeader nome={session.nome} />
      <div className="w-full px-4 md:px-6 py-6 flex flex-col gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="text-sm font-bold text-gray-800">O novo portal está sendo montado</div>
            <p className="text-xs text-gray-500 mt-1 max-w-2xl">
              Enquanto os módulos abaixo não chegam aqui, continue trabalhando no sistema atual de Serviços. Ele tem login próprio.
            </p>
          </div>
          <a href={SISTEMA_ATUAL} target="_blank" rel="noopener noreferrer" className="text-xs bg-emerald-600 text-white rounded-lg px-4 py-2 font-semibold hover:bg-emerald-700 whitespace-nowrap">
            Abrir o sistema atual ↗
          </a>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {MODULOS.map((m) => (
            <div key={m.nome} className="bg-white border border-gray-200 rounded-xl p-4">
              <div className="text-sm font-bold text-gray-800">{m.nome}</div>
              <p className="text-xs text-gray-500 mt-1">{m.descricao}</p>
              <span className="inline-block mt-3 text-[10px] font-bold rounded-full border px-2 py-0.5 bg-amber-50 text-amber-700 border-amber-200">Em implantação</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
