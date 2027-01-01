// Quem assina pela Clicksign. Arquivo puro (tela e servidor).

export const QUALIFICACOES = [
  { id: "seller", rotulo: "Parte vendedora" },
  { id: "buyer", rotulo: "Parte compradora" },
  { id: "witness", rotulo: "Testemunha" },
  { id: "lessee", rotulo: "Locatário" },
  { id: "lessor", rotulo: "Locador" },
  { id: "surety", rotulo: "Fiador" },
  { id: "administrator", rotulo: "Administrador" },
  { id: "broker", rotulo: "Corretor(a)" },
  { id: "intervening", rotulo: "Interveniente" },
  { id: "intermediary", rotulo: "Intermediário(a)" },
  { id: "sign", rotulo: "Assinar" }
] as const;

export type Canal = "email" | "whatsapp";
export type SignatarioForm = { nome: string; email: string; cpf: string; telefone: string; nascimento: string; papel: string; role: string; canal: Canal; opcional?: boolean };
export type Signatario = SignatarioForm & { signer_id?: string; assinado_em?: string | null; recusou?: string | null };

export const digitos = (v: string) => v.replace(/\D/g, "");
export const telefoneClicksign = (v: string) => {
  const d = digitos(v);
  return (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
};
export const cpfFormatado = (v: string) => digitos(v).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");

function cpfValido(v: string): boolean {
  const d = digitos(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    return ((s * 10) % 11) % 10;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

// O que impede de enviar esta pessoa (lista vazia = pode).
export function problemasDoSignatario(s: SignatarioForm): string[] {
  const p: string[] = [];
  const nome = s.nome.trim();
  if (nome.split(/\s+/).length < 2 || /\d/.test(nome)) p.push("nome e sobrenome, sem números");
  if (s.email.trim() && !/^\S+@\S+\.\S+$/.test(s.email.trim())) p.push("e-mail inválido");
  if (s.canal === "email" && !s.email.trim()) p.push("falta o e-mail");
  if (s.canal === "whatsapp" && ![10, 11].includes(telefoneClicksign(s.telefone).length)) p.push("falta o WhatsApp com DDD");
  if (s.cpf.trim() && !cpfValido(s.cpf)) p.push("CPF inválido");
  return p;
}

export function problemasDoEnvio(lista: SignatarioForm[], minimo = 2): string[] {
  const p: string[] = [];
  if (lista.length < minimo) p.push(minimo > 1 ? "São necessárias pelo menos duas pessoas para assinar." : "Inclua ao menos uma pessoa para assinar.");
  for (const s of lista) {
    const erros = problemasDoSignatario(s);
    if (erros.length) p.push(`${s.nome.trim() || s.papel}: ${erros.join(", ")}.`);
  }
  const emails = lista.map((s) => (s.canal === "email" ? s.email.trim().toLowerCase() : "")).filter(Boolean);
  const repetido = emails.find((e, i) => emails.indexOf(e) !== i);
  if (repetido) p.push(`O e-mail ${repetido} está em mais de uma pessoa. Cada uma precisa do seu.`);
  return p;
}

// A imobiliária também assina a compra e venda. Se quem assina por ela já está na lista (é o corretor, por exemplo),
// assina uma vez só: duas entradas com o mesmo e-mail travam o envio.
export function incluirImobiliaria(lista: SignatarioForm[], representante: SignatarioForm): SignatarioForm[] {
  const email = representante.email.trim().toLowerCase();
  const i = email ? lista.findIndex((s) => s.email.trim().toLowerCase() === email) : -1;
  if (i < 0) return [...lista, representante];
  return lista.map((s, k) => (k === i ? { ...s, papel: `${s.papel} e ${representante.papel}` } : s));
}

// ---------------------------------------------------------------------------------------------------------
// Reconhecer quem a Clicksign está citando num aviso
// ---------------------------------------------------------------------------------------------------------
export type Marca = { id?: string; email?: string; nome?: string; assinou?: string; recusou?: string };

const chaveNome = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

// Pelo código ou pelo e-mail. Quando o e-mail é trocado no painel da Clicksign (endereço errado que voltou), os dois
// deixam de bater: aí vale o nome, e só se uma única pessoa ainda sem assinar tiver aquele nome.
// Quem assina fora da Clicksign (documentos de gestão) nunca é marcado por um aviso dela.
export function acharSignatario<T extends Signatario & { fora?: boolean }>(lista: T[], m: Marca): T | undefined {
  const naClicksign = lista.filter((s) => !s.fora);
  const email = m.email?.trim().toLowerCase();
  const direto = naClicksign.find((s) => (!!m.id && s.signer_id === m.id) || (!!email && s.email.trim().toLowerCase() === email));
  if (direto) return direto;
  const nome = chaveNome(m.nome ?? "");
  if (!nome) return undefined;
  const pendentes = naClicksign.filter((s) => !s.assinado_em && chaveNome(s.nome) === nome);
  return pendentes.length === 1 ? pendentes[0] : undefined;
}
