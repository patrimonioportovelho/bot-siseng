// Assinatura da ficha, do contrato de gestão, do contrato de associação do corretor e do contrato de administração:
// Clicksign, gov.br, certificado ou papel — inclusive misturado. Na ficha só o(s) proprietário(s) assinam. Nos demais a
// imobiliária (JV) sempre assina.
// Quem chama diz qual é o documento pelo id da gestão (ficha e contrato de gestão) ou pelo id do documento (os outros).
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { baixarDocumentoGerado, baixarDocumentoPortal, criarUrlAssinadaDocumentoGerado, subirDocumentoGerado } from "@/lib/supabase-admin";
import { novoEvento, sha256, type Ator } from "@/lib/contratos/cadeia";
import { ErroClicksign, clicksign, clicksignConfigurado } from "@/lib/clicksign/api";
import { atributosDoSignatario, registrarCancelamento, sincronizar } from "@/lib/contratos/assinatura";
import { incluirImobiliaria, problemasDoEnvio, QUALIFICACOES, type SignatarioForm } from "@/lib/contratos/signatarios";
import { concluirDoDocumento, diaDe, hojePortoVelho } from "@/lib/gestoes/conclusao";
import { FORMAS_FORA, type Baixa, type SignatarioGestao, type SignatarioGestaoForm } from "@/lib/gestoes/assinatura-tipos";
import { NOME_DA_IMOBILIARIA, REPRESENTANTE_DA_IMOBILIARIA } from "@/lib/contratos/jv";

type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };
const falha = (e: unknown) => (e instanceof ErroClicksign ? e.message : "Não foi possível concluir agora. Tente de novo.");

const PESSOA = { nome: true, telefone: true, email: true, cpf: true, data_nascimento: true } as const;
type Pessoa = { nome: string; telefone: string | null; email: string | null; cpf: string | null; data_nascimento: Date | null };

const paraAssinar = (p: Pessoa, papel: string, role: string): SignatarioForm => ({
  nome: p.nome,
  email: p.email ?? "",
  cpf: p.cpf ?? "",
  telefone: p.telefone ?? "",
  nascimento: p.data_nascimento ? p.data_nascimento.toISOString().slice(0, 10) : "",
  papel,
  role,
  canal: p.email?.includes("@") ? "email" : "whatsapp"
});

async function representante(): Promise<SignatarioForm | null> {
  const rep = await prisma.parceiros.findUnique({ where: { id: REPRESENTANTE_DA_IMOBILIARIA }, select: PESSOA });
  return rep ? paraAssinar({ ...rep, nome: NOME_DA_IMOBILIARIA }, "Contratada (JV Imobiliária)", "intermediary") : null;
}

// quem pode assinar pela JV: a pessoa que vem de padrão e as demais da equipe com e-mail e CPF cadastrados
export async function candidatosParaJV(): Promise<SignatarioForm[]> {
  const lista = await prisma.parceiros.findMany({
    where: { status_funcao: "Ativo", funcao: { in: ["Administrativo", "Corretor"] }, email: { contains: "@" }, cpf: { not: null } },
    orderBy: { nome: "asc" },
    select: PESSOA
  });
  return lista.map((p) => paraAssinar(p, "", "intermediary"));
}

export async function sugeridosDaGestao(gestaoId: string): Promise<SignatarioForm[]> {
  const g = await prisma.gestoes.findUnique({
    where: { id: gestaoId },
    select: {
      tipo: true,
      clientes: { select: { id: true, ...PESSOA } },
      parceiros: { select: PESSOA },
      imoveis: { select: { imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: { id: true, ...PESSOA } } } } } }
    }
  });
  if (!g) return [];
  const ficha = g.tipo === "captacao";
  const donos = [g.clientes, ...g.imoveis.imoveis_proprietarios.map((v) => v.clientes).filter((c) => c.id !== g.clientes.id)];
  const lista = donos.map((c) => paraAssinar(c, ficha ? "Proprietário(a)" : "Contratante", "sign"));
  if (ficha) return lista;
  if (g.parceiros) lista.push(paraAssinar(g.parceiros, "Corretor responsável", "broker"));
  const rep = await representante();
  return rep ? incluirImobiliaria(lista, rep) : lista;
}

// quem assina o contrato de associação: o corretor (ou estagiário) e a JV
export async function sugeridosDoParceiro(parceiroId: string): Promise<SignatarioForm[]> {
  const p = await prisma.parceiros.findUnique({ where: { id: parceiroId }, select: { ...PESSOA, funcao: true } });
  if (!p) return [];
  const lista = [paraAssinar(p, p.funcao === "Corretor Estagiário" ? "Corretor(a) em formação" : "Corretor(a) associado(a)", "sign")];
  const rep = await representante();
  return rep ? incluirImobiliaria(lista, { ...rep, papel: "Imobiliária (JV Imobiliária)" }) : lista;
}

// quem assina o contrato de administração: o(s) proprietário(s) do imóvel e a JV (administradora)
export async function sugeridosDaAdministracao(admImovelId: string): Promise<SignatarioForm[]> {
  const a = await prisma.adm_imoveis.findUnique({
    where: { id: admImovelId },
    select: { imoveis: { select: { imoveis_proprietarios: { orderBy: { ordem: "asc" }, select: { clientes: { select: PESSOA } } } } } }
  });
  if (!a) return [];
  const lista = a.imoveis.imoveis_proprietarios.map((v) => paraAssinar(v.clientes, "Proprietário(a)", "sign"));
  const rep = await representante();
  return rep ? incluirImobiliaria(lista, { ...rep, papel: "Administradora (JV Imobiliária)" }) : lista;
}

// A JV sempre assina o contrato de gestão, o de associação e o de administração, mesmo que a tela mande a lista sem ela.
async function comImobiliaria(modelo: string, lista: SignatarioGestaoForm[]): Promise<SignatarioGestaoForm[]> {
  if (modelo === "contrato_associacao_corretor" || modelo === "contrato_associacao_corretor_estagiario" || modelo.startsWith("distrato_associacao")) {
    const rep = await representante();
    if (!rep) return lista;
    // quem assina pela JV pode ter sido trocado na tela: o que vale é o papel, não o e-mail
    if (lista.some((x) => x.papel.includes("JV"))) return lista;
    const igual = (x: SignatarioForm) => (!!rep.email && x.email.trim().toLowerCase() === rep.email.trim().toLowerCase()) || (!!rep.cpf && x.cpf.replace(/\D/g, "") === rep.cpf.replace(/\D/g, ""));
    return lista.some(igual) ? lista : [...lista, { ...rep, papel: "Imobiliária (JV Imobiliária)" }];
  }
  if (modelo !== "contrato_gestao" && modelo !== "contrato_administracao") return lista;
  if (lista.some((x) => x.papel.includes("JV"))) return lista;
  const rep = await representante();
  if (!rep) return lista;
  const igual = (s: SignatarioForm) => (!!rep.email && s.email.trim().toLowerCase() === rep.email.trim().toLowerCase()) || (!!rep.cpf && s.cpf.replace(/\D/g, "") === rep.cpf.replace(/\D/g, ""));
  return lista.some(igual) ? lista : [...lista, rep];
}

const documento = (ref: string) => prisma.contratos_cv.findFirst({ where: { OR: [{ gestao_id: ref }, { id: ref }] } });
export const emAndamento = (contratoId: string) => prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: contratoId, status: "enviado" }, orderBy: { criado_em: "desc" } });

export async function enviarGestaoParaAssinatura(ator: Ator, ref: string, entrada: SignatarioGestaoForm[]): Promise<Resp<{ aviso?: string }>> {
  const c = await documento(ref);
  if (!c) return { ok: false, erro: "Documento não encontrado." };
  if (c.status !== "definitivo") return { ok: false, erro: "Gere o documento para assinatura antes de enviar." };
  const lista = (await comImobiliaria(c.modelo, entrada.slice(0, 30))).map((s) => ({
    ...s,
    role: QUALIFICACOES.some((q) => q.id === s.role) ? s.role : "sign",
    canal: s.canal === "whatsapp" ? ("whatsapp" as const) : ("email" as const),
    fora: !!s.fora
  }));
  const eletronicos = lista.filter((s) => !s.fora);
  if (!lista.length) return { ok: false, erro: "Inclua ao menos uma pessoa para assinar." };
  if (lista.some((s) => s.fora && s.nome.trim().split(/\s+/).length < 2)) return { ok: false, erro: "Informe nome e sobrenome de todos." };
  if (eletronicos.length) {
    if (!clicksignConfigurado()) return { ok: false, erro: "A integração com a Clicksign não está configurada." };
    const problemas = problemasDoEnvio(eletronicos, 1);
    if (problemas.length) return { ok: false, erro: problemas.join(" ") };
  }
  const versao = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, tipo: "definitivo", numero: c.versao_atual }, select: { numero: true, pdf_caminho: true, pdf_sha256: true } });
  const pdf = versao?.pdf_caminho ? await baixarDocumentoGerado(versao.pdf_caminho) : null;
  if (!versao || !pdf) return { ok: false, erro: "Não encontrei o PDF do documento." };
  if (versao.pdf_sha256 && sha256(pdf) !== versao.pdf_sha256) return { ok: false, erro: "O PDF guardado não confere. Não envie: avise o administrativo." };

  // reserva antes de falar com a Clicksign (dois cliques não criam dois envios)
  const reserva = await prisma.contratos_cv.updateMany({ where: { id: c.id, status: "definitivo" }, data: { status: "em_assinatura", updated_at: new Date() } });
  if (reserva.count !== 1) return { ok: false, erro: "Este documento já está sendo enviado." };

  let nome: string;
  if (c.parceiro_id) {
    const p = await prisma.parceiros.findUnique({ where: { id: c.parceiro_id }, select: { nome: true } });
    nome = `${c.modelo.startsWith("distrato_associacao") ? "Distrato de associação" : c.modelo === "contrato_associacao_corretor_estagiario" ? "Contrato de associação (estagiário)" : "Contrato de associação"} ${p?.nome ?? c.parceiro_id.slice(0, 8).toUpperCase()}`;
  } else if (c.adm_imovel_id) {
    const adm = await prisma.adm_imoveis.findUnique({ where: { id: c.adm_imovel_id }, select: { id_legado: true } });
    nome = `Contrato de administração ${adm?.id_legado ?? c.adm_imovel_id.slice(0, 8).toUpperCase()}`;
  } else {
    const g = await prisma.gestoes.findUnique({ where: { id: c.gestao_id ?? "" }, select: { id_legado: true } });
    const identificador = g?.id_legado ?? ref.slice(0, 8).toUpperCase();
    nome = `${c.modelo === "ficha_captacao" ? "Ficha de captação" : "Contrato de gestão"} ${identificador}`;
  }
  let envelope: string | null = null;
  let documentoId: string | null = null;
  const feitos: SignatarioGestao[] = [];
  let aviso: string | undefined;
  try {
    if (eletronicos.length) {
      envelope = await clicksign.criarEnvelope({ name: nome, locale: "pt-BR", auto_close: true, block_after_refusal: true, remind_interval: "3", deadline_partial_signature_action: "canceled" });
      documentoId = await clicksign.enviarDocumento(envelope, `${nome} v${versao.numero}.pdf`.replace(/[\\/]/g, "-"), pdf, { contrato_id: c.id, versao: versao.numero });
    }
    for (const s of lista) {
      if (s.fora) {
        feitos.push({ ...s, assinado_em: null, recusou: null });
        continue;
      }
      const signer = await clicksign.criarSignatario(envelope!, atributosDoSignatario(s));
      await clicksign.qualificar(envelope!, documentoId!, signer, s.role);
      await clicksign.autenticar(envelope!, documentoId!, signer, s.canal);
      feitos.push({ ...s, signer_id: signer, assinado_em: null, recusou: null });
    }
    if (envelope) await clicksign.ativar(envelope);
  } catch (e) {
    if (envelope) await clicksign.apagarRascunho(envelope).catch(() => undefined);
    await prisma.contratos_cv.update({ where: { id: c.id }, data: { status: "definitivo" } });
    return { ok: false, erro: `${falha(e)} Nada foi enviado.` };
  }
  if (envelope) {
    try {
      await clicksign.notificar(envelope);
    } catch (e) {
      aviso = `O documento está na Clicksign, mas os convites não saíram. Use “Reenviar convites”. (${falha(e)})`;
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv_assinaturas.create({
      data: { contrato_id: c.id, versao_numero: versao.numero, status: "enviado", envelope_id: envelope, documento_id: documentoId, signatarios: feitos as object[], aviso: aviso ?? null, criado_por: ator.parceiroId, criado_por_nome: ator.nome }
    });
    await novoEvento(tx, c.id, ator, "enviado_assinatura", {
      versao: versao.numero,
      signatarios: feitos.map((s) => `${s.nome.trim()} (${s.papel}${s.fora ? ", fora da Clicksign" : ""})`),
      ...(envelope ? { envelope } : {})
    });
  });
  return { ok: true, aviso };
}

// Documento assinado anexado pelo navegador: confere o tipo pelo conteúdo e guarda junto do documento.
async function guardarComprovante(contratoId: string, caminho: string): Promise<{ caminho: string; sha: string } | null> {
  const arquivo = /^[0-9a-f-]{36}\.(pdf|jpg|jpeg|png)$/i.test(caminho) ? await baixarDocumentoPortal(caminho) : null;
  if (!arquivo || arquivo.length < 8) return null;
  const tipo = arquivo.subarray(0, 4).toString() === "%PDF" ? "application/pdf" : arquivo[0] === 0xff && arquivo[1] === 0xd8 ? "image/jpeg" : arquivo[0] === 0x89 && arquivo.subarray(1, 4).toString() === "PNG" ? "image/png" : null;
  if (!tipo) return null;
  const destino = `contratos-cv/${contratoId}/comprovante-${randomUUID()}.${tipo === "application/pdf" ? "pdf" : tipo === "image/png" ? "png" : "jpg"}`;
  await subirDocumentoGerado(destino, arquivo, tipo);
  return { caminho: destino, sha: sha256(arquivo) };
}

function problemaDaBaixa(b: Baixa): string | null {
  if (!(b.como in FORMAS_FORA)) return "Informe como foi assinado.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.data) || Number.isNaN(new Date(b.data).getTime())) return "Informe a data em que foi assinado.";
  if (b.data > hojePortoVelho()) return "A data da assinatura não pode ser no futuro.";
  if (!b.caminho) return "Anexe o documento assinado.";
  return null;
}

// Tudo já foi assinado fora do sistema (gov.br, certificado ou papel), sem envio pela Clicksign.
export async function baixaTotal(ator: Ator, contratoId: string, b: Baixa): Promise<Resp> {
  const problema = problemaDaBaixa(b);
  if (problema) return { ok: false, erro: problema };
  const c = await prisma.contratos_cv.findUnique({ where: { id: contratoId } });
  if (!c || (!c.gestao_id && !c.parceiro_id && !c.adm_imovel_id)) return { ok: false, erro: "Documento não encontrado." };
  if (c.status === "em_assinatura") return { ok: false, erro: "Há um envio em andamento: dê a baixa de cada pessoa na lista, ou cancele o envio." };
  if (c.status === "assinado") return { ok: false, erro: "Este documento já está assinado." };
  const guardado = await guardarComprovante(c.id, b.caminho);
  if (!guardado) return { ok: false, erro: "Não consegui ler o anexo. Envie o documento assinado em PDF, JPG ou PNG." };
  const sugeridos = c.gestao_id ? await sugeridosDaGestao(c.gestao_id) : c.adm_imovel_id ? await sugeridosDaAdministracao(c.adm_imovel_id) : await sugeridosDoParceiro(c.parceiro_id!);
  const signatarios: SignatarioGestao[] = sugeridos.map((s) => ({ ...s, fora: true, como: b.como, assinado_em: b.data, comprovante: guardado.caminho, baixa_por: ator.nome, recusou: null }));
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv_assinaturas.create({
      data: { contrato_id: c.id, versao_numero: c.versao_atual, status: "assinado", signatarios: signatarios as object[], finalizado_em: new Date(), pdf_assinado_caminho: guardado.caminho, pdf_assinado_sha256: guardado.sha, criado_por: ator.parceiroId, criado_por_nome: ator.nome }
    });
    await concluirDoDocumento(tx, { contratoId: c.id, data: b.data, obs: FORMAS_FORA[b.como], ator, tipo: "assinado_manual", detalhe: { como: FORMAS_FORA[b.como], anexo_sha256: guardado.sha } });
  });
  return { ok: true };
}

// Baixa de uma pessoa do envio em andamento. Se ela estava na Clicksign, é retirada de lá (só enquanto não assinou).
export async function baixaDaPessoa(ator: Ator, ref: string, indice: number, b: Baixa): Promise<Resp> {
  const problema = problemaDaBaixa(b);
  if (problema) return { ok: false, erro: problema };
  const c = await documento(ref);
  const a = c?.status === "em_assinatura" ? await emAndamento(c.id) : null;
  const pessoa = (a?.signatarios as unknown as SignatarioGestao[] | undefined)?.[indice];
  if (!c || !a || !pessoa) return { ok: false, erro: "Não há envio em andamento. Atualize a página." };
  if (pessoa.assinado_em) return { ok: false, erro: `${pessoa.nome} já consta como assinado.` };
  const guardado = await guardarComprovante(c.id, b.caminho);
  if (!guardado) return { ok: false, erro: "Não consegui ler o anexo. Envie o documento assinado em PDF, JPG ou PNG." };
  if (pessoa.signer_id && a.envelope_id) {
    try {
      await clicksign.excluirSignatario(a.envelope_id, pessoa.signer_id);
    } catch (e) {
      await sincronizar(c.id).catch(() => undefined);
      return { ok: false, erro: `${falha(e)} A pessoa continua no envio. Se precisar, cancele o envio e mande de novo marcando que ela assina fora.` };
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`select id from contratos_cv_assinaturas where id = ${a.id}::uuid for update`;
    const linha = await tx.contratos_cv_assinaturas.findUnique({ where: { id: a.id }, select: { signatarios: true } });
    const lista = (linha?.signatarios ?? []) as unknown as SignatarioGestao[];
    const s = lista[indice];
    if (!s || s.nome !== pessoa.nome) return;
    delete s.signer_id;
    Object.assign(s, { fora: true, como: b.como, assinado_em: b.data, comprovante: guardado.caminho, baixa_por: ator.nome });
    await tx.contratos_cv_assinaturas.update({ where: { id: a.id }, data: { signatarios: lista as object[], updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "baixa_manual", { signatario: s.nome, papel: s.papel, como: FORMAS_FORA[b.como], data: b.data, anexo_sha256: guardado.sha });
  });
  await fecharSeCompleto(ator, c.id);
  return { ok: true };
}

// Depois de uma baixa: encerra o que sobrou na Clicksign e conclui se não falta ninguém.
async function fecharSeCompleto(ator: Ator, contratoId: string) {
  let a = await emAndamento(contratoId);
  if (!a) return;
  const naClicksign = (a.signatarios as unknown as SignatarioGestao[]).filter((s) => s.signer_id);
  if (a.envelope_id && a.documento_id && !a.pdf_assinado_caminho) {
    if (!naClicksign.length) {
      // ninguém mais assina por lá: solta o envio antes de cancelar, para o aviso de cancelamento não desfazer a baixa
      const { envelope_id, documento_id } = a;
      await prisma.contratos_cv_assinaturas.update({ where: { id: a.id }, data: { envelope_id: null, documento_id: null, updated_at: new Date() } });
      await clicksign.cancelarDocumento(envelope_id, documento_id).catch(() => undefined);
    } else if (naClicksign.every((s) => s.assinado_em)) {
      await clicksign.finalizarDocumento(a.envelope_id, a.documento_id).catch(() => undefined);
      await sincronizar(contratoId).catch(() => undefined);
    }
  }
  a = await emAndamento(contratoId);
  if (!a) return;
  const lista = a.signatarios as unknown as SignatarioGestao[];
  if (lista.some((s) => !s.assinado_em) || (a.envelope_id && !a.pdf_assinado_caminho)) return;
  const data = lista.map((s) => diaDe(s.assinado_em!)).sort().pop()!;
  const { id, versao_numero } = a;
  await prisma.$transaction(async (tx) => {
    const r = await tx.contratos_cv_assinaturas.updateMany({ where: { id, status: "enviado" }, data: { status: "assinado", aviso: null, finalizado_em: new Date(), updated_at: new Date() } });
    if (r.count !== 1) return;
    await concluirDoDocumento(tx, { contratoId, data, obs: "Assinaturas conferidas pela baixa manual", ator, tipo: "assinaturas_completas", detalhe: { versao: versao_numero } });
  });
}

export async function cancelarEnvioGestao(ator: Ator, ref: string): Promise<Resp> {
  const c = await documento(ref);
  const a = c ? await emAndamento(c.id) : null;
  if (!c || !a) return { ok: false, erro: "Não há envio em andamento." };
  if (a.envelope_id && a.documento_id && !a.pdf_assinado_caminho) {
    try {
      await clicksign.cancelarDocumento(a.envelope_id, a.documento_id);
    } catch (e) {
      const situacao = await clicksign.verDocumento(a.envelope_id, a.documento_id).then((d) => String(d.attributes?.status ?? ""), (x) => (x instanceof ErroClicksign && x.status === 404 ? "canceled" : ""));
      if (situacao !== "canceled") return { ok: false, erro: falha(e) };
    }
  }
  await registrarCancelamento(a.id, c.id, ator, "Envio cancelado para corrigir ou reenviar.");
  return { ok: true };
}

export async function reenviarConvitesGestao(ator: Ator, ref: string): Promise<Resp> {
  const c = await documento(ref);
  const a = c ? await emAndamento(c.id) : null;
  if (!c || !a?.envelope_id) return { ok: false, erro: "Não há envio pela Clicksign em andamento." };
  try {
    await clicksign.notificar(a.envelope_id);
  } catch (e) {
    return { ok: false, erro: falha(e) };
  }
  await prisma.contratos_cv_assinaturas.update({ where: { id: a.id }, data: { aviso: null, updated_at: new Date() } });
  await novoEvento(prisma, c.id, ator, "convites_reenviados");
  return { ok: true };
}

// indice null = o documento assinado (PDF da Clicksign ou o anexo da baixa total); número = o anexo daquela pessoa
export async function abrirAssinadoGestao(ator: Ator, ref: string, indice: number | null): Promise<Resp<{ url: string }>> {
  const c = await documento(ref);
  const a = c ? await prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: c.id, status: { in: ["enviado", "assinado"] } }, orderBy: { criado_em: "desc" } }) : null;
  const caminho = indice === null ? a?.pdf_assinado_caminho : (a?.signatarios as unknown as SignatarioGestao[] | undefined)?.[indice]?.comprovante;
  const url = caminho ? await criarUrlAssinadaDocumentoGerado(caminho, 600) : null;
  if (!c || !a || !url) return { ok: false, erro: "Não consegui abrir o arquivo agora." };
  await novoEvento(prisma, c.id, ator, "versao_aberta", { versao: a.versao_numero, formato: "assinado" });
  return { ok: true, url };
}
