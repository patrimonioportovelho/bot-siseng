"use client";

// Ficha de uma amostra do estudo de mercado: o que veio do link, do texto colado ou do sistema chega preenchido
// para o corretor conferir antes de salvar.
import { useState } from "react";
import { TIPOS_AMOSTRA, paraCampo } from "@/lib/acm/opcoes";

export type AmostraInicial = {
  id?: string;
  imovel_id?: string;
  tipo_imovel?: string | null;
  titulo?: string | null;
  anunciado_por?: string | null;
  anunciado_em?: string | null;
  endereco?: string | null;
  area_total?: number | null;
  area_construida?: number | null;
  valor?: number | null;
  valor_tipo?: string | null;
  condominio?: number | null;
  iptu?: number | null;
  ano_construcao?: number | null;
  dormitorios?: number | null;
  suites?: number | null;
  banheiros?: number | null;
  vagas?: number | null;
  observacoes?: string | null;
  url?: string | null;
  // foto já salva, ou a do anúncio (que o sistema copia ao salvar)
  fotoUrl?: string | null;
  foto_url?: string | null;
};

export const CAMPO = "w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-primary bg-white";
export const BTN = "text-xs rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40 disabled:cursor-not-allowed";
export const BTN_PRINCIPAL = `${BTN} bg-primary text-white`;
export const BTN_NEUTRO = `${BTN} border border-gray-300 text-gray-700 bg-white hover:bg-gray-50`;

export function Rotulado({ rotulo, children, larga }: { rotulo: string; children: React.ReactNode; larga?: boolean }) {
  return (
    <label className={`block ${larga ? "col-span-full" : ""}`}>
      <span className="block text-[11px] text-gray-500 mb-0.5">{rotulo}</span>
      {children}
    </label>
  );
}

// reduz a foto no próprio aparelho antes de enviar (celular manda imagem grande demais)
export async function reduzirFoto(dados: FormData) {
  const original = dados.get("foto");
  if (!(original instanceof File) || !original.size) return dados;
  const imagem = await createImageBitmap(original);
  const escala = Math.min(1, 1400 / Math.max(imagem.width, imagem.height));
  const tela = document.createElement("canvas");
  tela.width = Math.round(imagem.width * escala);
  tela.height = Math.round(imagem.height * escala);
  tela.getContext("2d")!.drawImage(imagem, 0, 0, tela.width, tela.height);
  const menor = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", 0.8));
  if (menor) dados.set("foto", new File([menor], "foto.jpg", { type: "image/jpeg" }));
  return dados;
}

export function AmostraForm({
  inicial,
  aoSalvar,
  aoCancelar,
  rotuloSalvar = "Salvar e incluir no estudo"
}: {
  inicial: AmostraInicial;
  aoSalvar: (dados: FormData) => Promise<{ ok: true } | { ok: false; erro: string }>;
  aoCancelar: () => void;
  rotuloSalvar?: string;
}) {
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro("");
    setSalvando(true);
    try {
      const r = await aoSalvar(await reduzirFoto(new FormData(e.currentTarget)));
      if (!r.ok) setErro(r.erro);
    } catch {
      setErro("Não foi possível salvar. Se anexou uma foto, tente outra.");
    }
    setSalvando(false);
  }

  const campo = (nome: keyof AmostraInicial, rotulo: string, extra?: React.InputHTMLAttributes<HTMLInputElement>) => {
    const v = inicial[nome];
    return (
      <Rotulado rotulo={rotulo}>
        <input name={nome} defaultValue={typeof v === "number" ? (nome === "ano_construcao" ? String(v) : paraCampo(v)) : (v ?? "")} className={CAMPO} {...extra} />
      </Rotulado>
    );
  };
  const foto = inicial.fotoUrl ?? inicial.foto_url;

  return (
    <form onSubmit={enviar} className="border border-primary/30 rounded-xl p-4 bg-white flex flex-col gap-3">
      <input type="hidden" name="id" value={inicial.id ?? ""} />
      <input type="hidden" name="imovel_id" value={inicial.imovel_id ?? ""} />
      <input type="hidden" name="foto_url" value={inicial.foto_url ?? ""} />
      <div className="text-xs font-bold text-primary">{inicial.id ? "Corrigir amostra" : "Conferir a amostra"}</div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Rotulado rotulo="Endereço *" larga>
          <input name="endereco" required defaultValue={inicial.endereco ?? ""} className={CAMPO} />
        </Rotulado>
        <Rotulado rotulo="Título" larga>
          <input name="titulo" defaultValue={inicial.titulo ?? ""} className={CAMPO} />
        </Rotulado>
        <Rotulado rotulo="Tipo de imóvel">
          <select name="tipo_imovel" defaultValue={inicial.tipo_imovel ?? ""} className={CAMPO}>
            <option value="">—</option>
            {TIPOS_AMOSTRA.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Rotulado>
        {campo("valor", "Valor (R$) *", { required: true, inputMode: "decimal" })}
        <Rotulado rotulo="O valor é">
          <select name="valor_tipo" defaultValue={inicial.valor_tipo ?? "anunciado"} className={CAMPO}>
            <option value="anunciado">Anunciado</option>
            <option value="vendido">Vendido</option>
          </select>
        </Rotulado>
        {campo("area_construida", "Área construída (m²)", { inputMode: "decimal" })}
        {campo("area_total", "Terreno / área total (m²)", { inputMode: "decimal" })}
        {campo("dormitorios", "Dormitórios", { inputMode: "numeric" })}
        {campo("suites", "Suítes", { inputMode: "numeric" })}
        {campo("banheiros", "Banheiros", { inputMode: "numeric" })}
        {campo("vagas", "Vagas", { inputMode: "numeric" })}
        {campo("ano_construcao", "Ano de construção", { inputMode: "numeric" })}
        {campo("condominio", "Condomínio (R$)", { inputMode: "decimal" })}
        {campo("iptu", "IPTU (R$)", { inputMode: "decimal" })}
        {campo("anunciado_por", "Anunciado por")}
        {campo("anunciado_em", "Anunciado em", { type: "date" })}
        <Rotulado rotulo="Link do anúncio" larga>
          <input name="url" type="url" defaultValue={inicial.url ?? ""} className={CAMPO} />
        </Rotulado>
        <Rotulado rotulo="Observações" larga>
          <textarea name="observacoes" rows={2} defaultValue={inicial.observacoes ?? ""} className={CAMPO} />
        </Rotulado>
        <Rotulado rotulo={foto ? "Trocar a foto" : "Foto"} larga>
          <div className="flex items-center gap-3 flex-wrap">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {foto && <img src={foto} alt="" referrerPolicy="no-referrer" className="h-16 w-24 object-cover rounded-lg border border-gray-200" />}
            <input name="foto" type="file" accept="image/*" className="text-xs" />
          </div>
        </Rotulado>
      </div>
      {erro && <p className="text-xs text-red-600">{erro}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={aoCancelar} className={BTN_NEUTRO}>
          Cancelar
        </button>
        <button type="submit" disabled={salvando} className={BTN_PRINCIPAL}>
          {salvando ? "Salvando..." : rotuloSalvar}
        </button>
      </div>
    </form>
  );
}
