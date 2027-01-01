// Assinatura eletrônica do contrato definitivo pela Clicksign (16/12/2026, compra e venda e, desde 01/01/2027, locação com administração).
// O envio exige o PIN; depois disso o contrato fica "em_assinatura" e só sai dali assinado ou com o envio cancelado.
import { prisma } from "@/lib/prisma";
import { verificarPin } from "@/lib/pin";
import { baixarDocumentoGerado, criarUrlAssinadaDocumentoGerado, subirDocumentoGerado } from "@/lib/supabase-admin";
import { novoEvento, sha256, type Ator } from "@/lib/contratos/cadeia";
import { cadastroPendente } from "@/lib/contratos/servico";
import { MODELOS_CONTRATO, type ModeloContrato } from "@/lib/contratos/modelos";
import { concluirDoDocumento, diaDe } from "@/lib/gestoes/conclusao";
import { registrarNaTransacao } from "@/lib/transacoes/contrato-assinado";
import type { SignatarioGestao } from "@/lib/gestoes/assinatura-tipos";
import { ErroClicksign, clicksign, clicksignConfigurado, enderecoDeArquivoConfiavel } from "@/lib/clicksign/api";
import { cpfFormatado, problemasDoEnvio, telefoneClicksign, QUALIFICACOES, acharSignatario, type Marca, type Signatario, type SignatarioForm } from "@/lib/contratos/signatarios";

type Resp<T = object> = ({ ok: true } & T) | { ok: false; erro: string };

const falha = (e: unknown) => (e instanceof ErroClicksign ? e.message : "Não foi possível concluir agora. Tente de novo.");
const hojePortoVelho = (quando = new Date()) => new Date(quando.getTime() - 4 * 3600 * 1000).toISOString().slice(0, 10);

async function comPin(ator: Ator, pin: string): Promise<Resp> {
  const r = await verificarPin(ator.parceiroId, pin);
  return r.ok ? { ok: true } : { ok: false, erro: r.erro };
}

export const atributosDoSignatario = (s: SignatarioForm) => {
  const email = s.email.trim();
  const fone = telefoneClicksign(s.telefone);
  return {
    name: s.nome.replace(/\s+/g, " ").trim(),
    ...(email ? { email } : {}),
    ...(fone.length === 10 || fone.length === 11 ? { phone_number: fone } : {}),
    // sem CPF no cadastro, a própria pessoa informa na hora de assinar
    has_documentation: true,
    ...(s.cpf.trim() ? { documentation: cpfFormatado(s.cpf) } : {}),
    ...(s.cpf.trim() && /^\d{4}-\d{2}-\d{2}$/.test(s.nascimento) ? { birthday: s.nascimento } : {}),
    group: 1,
    communicate_events: { signature_request: s.canal, signature_reminder: email ? "email" : "none", document_signed: s.canal }
  };
};

export async function enviarParaAssinatura(ator: Ator, contratoId: string, lista: SignatarioForm[], pin: string): Promise<Resp<{ aviso?: string }>> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  if (!clicksignConfigurado()) return { ok: false, erro: "A integração com a Clicksign ainda não está configurada (CLICKSIGN_TOKEN na Vercel)." };
  const signatarios = lista.slice(0, 30).map((s) => ({ ...s, role: QUALIFICACOES.some((q) => q.id === s.role) ? s.role : "sign", canal: s.canal === "whatsapp" ? ("whatsapp" as const) : ("email" as const) }));
  const problemas = problemasDoEnvio(signatarios);
  if (problemas.length) return { ok: false, erro: problemas.join(" ") };

  const c = await prisma.contratos_cv.findUnique({ where: { id: contratoId } });
  const m = c && Object.hasOwn(MODELOS_CONTRATO, c.modelo) ? MODELOS_CONTRATO[c.modelo as ModeloContrato] : null;
  if (!c || !m?.clicksign) return { ok: false, erro: "Este contrato ainda não é enviado pela Clicksign. Use “Marcar como assinado”." };
  if (c.status !== "definitivo") return { ok: false, erro: "Só o contrato definitivo pode ser enviado para assinatura." };
  let pendente: string[];
  try {
    pendente = await cadastroPendente({ ...c, transacao_id: c.transacao_id! });
  } catch {
    return { ok: false, erro: "Não consegui conferir o cadastro agora, por isso nada foi enviado. Tente de novo." };
  }
  if (pendente.length) return { ok: false, erro: `Envio travado: o cadastro mudou depois do contrato definitivo (${pendente.join(", ")}). Reabra para edição, atualize o contrato e gere o definitivo de novo.` };
  const versao = await prisma.contratos_cv_versoes.findFirst({ where: { contrato_id: c.id, tipo: "definitivo", numero: c.versao_atual }, select: { numero: true, pdf_caminho: true, pdf_sha256: true, texto: true } });
  // assinatura eletrônica não tem como preencher à mão depois: início e término em branco não podem ir
  if (m.modulo === "locacao" && Array.isArray(versao?.texto) && versao.texto.some((p) => /_{2,}\s*\/\s*_{2,}/.test(String(p)))) {
    return { ok: false, erro: "O contrato está com data em branco (início ou término). Informe a Data de assinatura na transação (é o início da locação), atualize o contrato — ou preencha em “Editar texto” — e gere o definitivo de novo." };
  }
  const pdf = versao?.pdf_caminho ? await baixarDocumentoGerado(versao.pdf_caminho) : null;
  if (!versao || !pdf) return { ok: false, erro: "Não encontrei o PDF do contrato definitivo." };
  if (versao.pdf_sha256 && sha256(pdf) !== versao.pdf_sha256) return { ok: false, erro: "O PDF guardado não confere com o do definitivo. Não envie: avise a diretoria." };

  // reserva o contrato antes de falar com a Clicksign (dois cliques não criam dois envios)
  const reserva = await prisma.contratos_cv.updateMany({ where: { id: c.id, status: "definitivo" }, data: { status: "em_assinatura", updated_at: new Date() } });
  if (reserva.count !== 1) return { ok: false, erro: "Este contrato já está sendo enviado." };

  const t = await prisma.transacoes.findUnique({ where: { id: c.transacao_id! }, select: { id_legado: true } });
  const identificador = t?.id_legado ?? c.transacao_id;
  let envelope: string | null = null;
  let registro: string | null = null;
  let ativado = false;
  try {
    envelope = await clicksign.criarEnvelope({
      name: `Contrato de ${m.nome} ${identificador}`,
      locale: "pt-BR",
      auto_close: true,
      block_after_refusal: true,
      remind_interval: "3",
      // prazo vencido com assinaturas pela metade cancela, nunca finaliza incompleto
      deadline_partial_signature_action: "canceled"
    });
    registro = (await prisma.contratos_cv_assinaturas.create({ data: { contrato_id: c.id, versao_numero: versao.numero, envelope_id: envelope, criado_por: ator.parceiroId, criado_por_nome: ator.nome }, select: { id: true } })).id;
    const documento = await clicksign.enviarDocumento(envelope, `Contrato ${identificador} v${versao.numero}.pdf`.replace(/[\\/]/g, "-"), pdf, { contrato_id: c.id, versao: versao.numero });
    const feitos: Signatario[] = [];
    for (const s of signatarios) {
      const signer = await clicksign.criarSignatario(envelope, atributosDoSignatario(s));
      await clicksign.qualificar(envelope, documento, signer, s.role);
      await clicksign.autenticar(envelope, documento, signer, s.canal);
      feitos.push({ ...s, signer_id: signer, assinado_em: null, recusou: null });
    }
    await prisma.contratos_cv_assinaturas.update({ where: { id: registro }, data: { documento_id: documento, signatarios: feitos as object[], updated_at: new Date() } });
    await clicksign.ativar(envelope);
    ativado = true;
  } catch (e) {
    if (!ativado) {
      if (envelope) await clicksign.apagarRascunho(envelope).catch(() => undefined);
      if (registro) await prisma.contratos_cv_assinaturas.update({ where: { id: registro }, data: { status: "falhou", aviso: falha(e), updated_at: new Date() } }).catch(() => undefined);
      await prisma.contratos_cv.update({ where: { id: c.id }, data: { status: "definitivo" } });
      return { ok: false, erro: `${falha(e)} Nada foi enviado aos signatários.` };
    }
  }

  let aviso: string | undefined;
  try {
    await clicksign.notificar(envelope!);
  } catch (e) {
    aviso = `O documento está na Clicksign, mas os convites não saíram. Use “Reenviar convites”. (${falha(e)})`;
  }
  await prisma.$transaction(async (tx) => {
    await tx.contratos_cv_assinaturas.update({ where: { id: registro! }, data: { status: "enviado", aviso: aviso ?? null, updated_at: new Date() } });
    await novoEvento(tx, c.id, ator, "enviado_assinatura", { versao: versao.numero, signatarios: signatarios.map((s) => `${s.nome.trim()} (${s.papel})`), envelope });
    await registrarNaTransacao(tx, c.transacao_id!, ator, { evento: "enviado" });
  });
  return { ok: true, aviso };
}

const ultimaAssinatura = (contratoId: string) => prisma.contratos_cv_assinaturas.findFirst({ where: { contrato_id: contratoId, status: { in: ["enviado", "assinado"] } }, orderBy: { criado_em: "desc" } });

export async function reenviarConvites(ator: Ator, contratoId: string, pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const a = await ultimaAssinatura(contratoId);
  if (!a?.envelope_id || a.status !== "enviado") return { ok: false, erro: "Não há envio em andamento." };
  try {
    await clicksign.notificar(a.envelope_id);
  } catch (e) {
    return { ok: false, erro: falha(e) };
  }
  await prisma.contratos_cv_assinaturas.update({ where: { id: a.id }, data: { aviso: null, updated_at: new Date() } });
  await novoEvento(prisma, contratoId, ator, "convites_reenviados");
  return { ok: true };
}

// Volta o contrato para "definitivo" (de onde dá para reabrir, corrigir e enviar de novo).
export async function registrarCancelamento(assinaturaId: string, contratoId: string, ator: Ator | null, motivo: string) {
  await prisma.$transaction(async (tx) => {
    const r = await tx.contratos_cv_assinaturas.updateMany({ where: { id: assinaturaId, status: "enviado" }, data: { status: "cancelado", aviso: motivo, finalizado_em: new Date(), updated_at: new Date() } });
    if (r.count !== 1) return;
    await tx.contratos_cv.updateMany({ where: { id: contratoId, status: "em_assinatura" }, data: { status: "definitivo", updated_at: new Date() } });
    await novoEvento(tx, contratoId, ator, "envio_cancelado", { motivo });
  });
}

export async function cancelarEnvio(ator: Ator, contratoId: string, motivo: string, pin: string): Promise<Resp> {
  const p = await comPin(ator, pin);
  if (!p.ok) return p;
  const m = motivo.replace(/\s+/g, " ").trim();
  if (m.length < 10) return { ok: false, erro: "Explique o motivo (pelo menos 10 caracteres)." };
  const a = await ultimaAssinatura(contratoId);
  if (!a?.envelope_id || !a.documento_id || a.status !== "enviado") return { ok: false, erro: "Não há envio em andamento." };
  try {
    await clicksign.cancelarDocumento(a.envelope_id, a.documento_id);
  } catch (e) {
    // já cancelado ou apagado pelo painel da Clicksign: segue; qualquer outra situação para aqui
    const situacao = await clicksign.verDocumento(a.envelope_id, a.documento_id).then((d) => String(d.attributes?.status ?? ""), (x) => (x instanceof ErroClicksign && x.status === 404 ? "canceled" : ""));
    if (situacao !== "canceled") return { ok: false, erro: falha(e) };
  }
  await registrarCancelamento(a.id, contratoId, ator, m);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------
// Situação: o que a Clicksign conta (webhook ou consulta)
// ---------------------------------------------------------------------------------------------------------
// Anota assinatura/recusa de cada pessoa. A linha é travada: dois avisos ao mesmo tempo não se sobrescrevem.
async function anotar(assinaturaId: string, contratoId: string, marcas: Marca[]) {
  if (!marcas.length) return;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`select id from contratos_cv_assinaturas where id = ${assinaturaId}::uuid for update`;
    const a = await tx.contratos_cv_assinaturas.findUnique({ where: { id: assinaturaId }, select: { signatarios: true } });
    const lista = (a?.signatarios ?? []) as unknown as SignatarioGestao[];
    const novos: { tipo: string; nome: string; detalhe: Record<string, unknown> }[] = [];
    for (const m of marcas) {
      const s = acharSignatario(lista, m);
      if (!s) continue;
      if (m.assinou && !s.assinado_em) {
        s.assinado_em = m.assinou;
        // assinou por um endereço diferente do enviado: foi corrigido no painel da Clicksign
        const novoEmail = s.canal === "email" && m.email && m.email.trim().toLowerCase() !== s.email.trim().toLowerCase() ? m.email.trim() : null;
        const corrigido = novoEmail ? { email_anterior: s.email, email_usado: novoEmail } : {};
        if (novoEmail) s.email = novoEmail;
        novos.push({ tipo: "assinou", nome: s.nome, detalhe: { signatario: s.nome, papel: s.papel, ...corrigido } });
      }
      if (m.recusou && !s.recusou) {
        s.recusou = m.recusou;
        novos.push({ tipo: "recusou", nome: s.nome, detalhe: { signatario: s.nome, papel: s.papel, motivo: m.recusou } });
      }
    }
    if (!novos.length) return;
    await tx.contratos_cv_assinaturas.update({ where: { id: assinaturaId }, data: { signatarios: lista as object[], updated_at: new Date() } });
    for (const n of novos) await novoEvento(tx, contratoId, null, n.tipo, n.detalhe);
  });
}

function marcaDoEvento(nome: string, dados: unknown, quando: string): Marca | null {
  if (nome !== "sign" && nome !== "refusal") return null;
  type Quem = { key?: string; email?: string; name?: string };
  const d = (dados ?? {}) as { signer?: Quem; signers?: Quem[]; refusal?: { comment?: string; reasons?: string[] } };
  const s = d.signer ?? d.signers?.[0];
  if (!s) return null;
  const quem = { id: s.key, email: s.email, nome: s.name };
  return nome === "sign" ? { ...quem, assinou: quando } : { ...quem, recusou: d.refusal?.comment || d.refusal?.reasons?.join(", ") || "recusou assinar" };
}

// endereço do PDF assinado, onde quer que venha na resposta
function enderecoAssinado(o: unknown, nivel = 0): string | null {
  if (!o || typeof o !== "object" || nivel > 5) return null;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if ((k === "signed" || k === "signed_file_url") && typeof v === "string" && /^https?:\/\//.test(v)) return v;
    const dentro = enderecoAssinado(v, nivel + 1);
    if (dentro) return dentro;
  }
  return null;
}

async function finalizar(assinaturaId: string, contratoId: string, url: string, quando: Date): Promise<boolean> {
  if (!enderecoDeArquivoConfiavel(url)) {
    console.error(`clicksign: endereço de arquivo não reconhecido (${new URL(url).host})`);
    return false;
  }
  const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
  const pdf = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
  if (!pdf || pdf.subarray(0, 4).toString() !== "%PDF") return false;
  const caminho = `contratos-cv/${contratoId}/assinado-${assinaturaId}.pdf`;
  if (!(await baixarDocumentoGerado(caminho))) await subirDocumentoGerado(caminho, pdf, "application/pdf");
  const hash = sha256(pdf);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`select id from contratos_cv_assinaturas where id = ${assinaturaId}::uuid for update`;
    const a = await tx.contratos_cv_assinaturas.findUnique({ where: { id: assinaturaId } });
    if (!a || a.status !== "enviado") return;
    const dono = await tx.contratos_cv.findUnique({ where: { id: contratoId }, select: { gestao_id: true, parceiro_id: true, adm_imovel_id: true, transacao_id: true } });
    if (dono?.gestao_id || dono?.parceiro_id || dono?.adm_imovel_id) {
      // ficha / contrato de gestão: ainda pode faltar a baixa de quem assina por gov, certificado ou papel
      const lista = a.signatarios as unknown as SignatarioGestao[];
      for (const s of lista) if (!s.fora && !s.assinado_em) s.assinado_em = quando.toISOString();
      const faltam = lista.filter((s) => !s.assinado_em).map((s) => s.nome);
      await tx.contratos_cv_assinaturas.update({
        where: { id: a.id },
        data: { signatarios: lista as object[], pdf_assinado_caminho: caminho, pdf_assinado_sha256: hash, aviso: faltam.length ? `Falta dar baixa de: ${faltam.join(", ")}.` : null, updated_at: new Date(), ...(faltam.length ? {} : { status: "assinado", finalizado_em: quando }) }
      });
      if (!faltam.length) {
        const data = lista.map((s) => diaDe(s.assinado_em!)).sort().pop()!;
        await concluirDoDocumento(tx, { contratoId, data, obs: "Assinado pela Clicksign", ator: null, tipo: "assinado_clicksign", detalhe: { versao: a.versao_numero, pdf_sha256: hash } });
      } else if (!a.pdf_assinado_caminho) await novoEvento(tx, contratoId, null, "clicksign_concluido", { faltam, pdf_sha256: hash });
      return;
    }
    const semConfirmacao = (a.signatarios as Signatario[]).filter((s) => !s.assinado_em).map((s) => s.nome);
    const data = hojePortoVelho(quando);
    await tx.contratos_cv_assinaturas.update({ where: { id: a.id }, data: { status: "assinado", finalizado_em: quando, pdf_assinado_caminho: caminho, pdf_assinado_sha256: hash, aviso: semConfirmacao.length ? `Finalizado na Clicksign sem registro de assinatura de: ${semConfirmacao.join(", ")}. Confira o PDF assinado.` : null, updated_at: new Date() } });
    await tx.contratos_cv.update({ where: { id: contratoId }, data: { status: "assinado", assinado_em: new Date(`${data}T00:00:00.000Z`), assinado_obs: "Assinado pela Clicksign", updated_at: new Date() } });
    await novoEvento(tx, contratoId, null, "assinado_clicksign", { data, versao: a.versao_numero, pdf_sha256: hash, ...(semConfirmacao.length ? { sem_confirmacao_individual: semConfirmacao } : {}) });
    if (dono?.transacao_id) await registrarNaTransacao(tx, dono.transacao_id, null, { evento: "assinado", data });
  });
  return true;
}

// Pergunta à Clicksign como está e traz o que mudou.
export async function sincronizar(contratoId: string): Promise<Resp<{ aviso?: string }>> {
  const a = await ultimaAssinatura(contratoId);
  if (!a?.envelope_id || !a.documento_id) return { ok: false, erro: "Não há envio para consultar." };
  if (a.status === "assinado") return { ok: true };
  try {
    const doc = await clicksign.verDocumento(a.envelope_id, a.documento_id);
    const eventos = await clicksign.eventos(a.envelope_id).catch(() => []);
    await anotar(a.id, contratoId, eventos.map((e) => marcaDoEvento(String(e.attributes?.name), e.attributes?.data, String(e.attributes?.created ?? new Date().toISOString()))).filter((x): x is Marca => !!x));
    const situacao = String(doc.attributes?.status ?? "");
    if (situacao === "canceled") {
      await registrarCancelamento(a.id, contratoId, null, "Cancelado na Clicksign (pelo painel ou por prazo vencido).");
      return { ok: true, aviso: "O envio foi cancelado na Clicksign. O contrato voltou para definitivo." };
    }
    if (situacao === "closed") {
      const url = enderecoAssinado(doc);
      const quando = String(doc.attributes?.finished_at ?? doc.attributes?.modified ?? "");
      if (url && (await finalizar(a.id, contratoId, url, quando ? new Date(quando) : new Date()))) return { ok: true };
      return { ok: true, aviso: "Todos assinaram, mas o PDF assinado ainda não está disponível. Tente atualizar em alguns minutos." };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: falha(e) };
  }
}

// Aviso enviado pela Clicksign (a assinatura HMAC já foi conferida por quem chama).
export async function aplicarWebhook(corpo: unknown): Promise<void> {
  const j = (corpo ?? {}) as { event?: { name?: string; data?: unknown; occurred_at?: string }; document?: { key?: string } | { key?: string }[] };
  const nome = j.event?.name ?? "";
  const documento = (Array.isArray(j.document) ? j.document[0] : j.document)?.key;
  if (!nome || !documento) return;
  const a = await prisma.contratos_cv_assinaturas.findFirst({ where: { documento_id: documento }, select: { id: true, contrato_id: true, status: true } });
  if (!a || a.status !== "enviado") return;
  const marca = marcaDoEvento(nome, j.event?.data, j.event?.occurred_at ?? new Date().toISOString());
  if (marca) await anotar(a.id, a.contrato_id, [marca]);
  else if (nome === "cancel") await registrarCancelamento(a.id, a.contrato_id, null, "Cancelado na Clicksign.");
  else if (["close", "auto_close", "document_closed", "deadline"].includes(nome)) {
    const r = await sincronizar(a.contrato_id);
    if (!r.ok) throw new Error(r.erro); // a Clicksign tenta de novo
  }
}

export async function abrirAssinado(ator: Ator, contratoId: string): Promise<Resp<{ url: string }>> {
  const a = await ultimaAssinatura(contratoId);
  const url = a?.pdf_assinado_caminho ? await criarUrlAssinadaDocumentoGerado(a.pdf_assinado_caminho, 600) : null;
  if (!url) return { ok: false, erro: "Não consegui abrir o PDF assinado agora." };
  await novoEvento(prisma, contratoId, ator, "versao_aberta", { versao: a!.versao_numero, formato: "pdf assinado" });
  return { ok: true, url };
}

// Ensaio: monta um envelope com cada tipo de signatário e apaga em seguida. Não ativa, então ninguém recebe nada.
export async function testarConexao(): Promise<Resp<{ aviso: string }>> {
  if (!clicksignConfigurado()) return { ok: false, erro: "Falta o CLICKSIGN_TOKEN na Vercel (depois de salvar, é preciso publicar de novo)." };
  let envelope: string | null = null;
  try {
    envelope = await clicksign.criarEnvelope({ name: "Teste de conexão SisEng (apagar)", locale: "pt-BR", auto_close: true, block_after_refusal: true, remind_interval: "3", deadline_partial_signature_action: "canceled" });
    const documento = await clicksign.enviarDocumento(envelope, "teste.pdf", pdfDeTeste(), { teste: true });
    for (const [i, q] of QUALIFICACOES.entries()) {
      const signer = await clicksign.criarSignatario(envelope, atributosDoSignatario({ nome: `Teste ${q.rotulo.replace(/[^A-Za-zÀ-ú]+/g, " ").trim()}`, email: `teste${i}@example.com`, cpf: "", telefone: "", nascimento: "", papel: q.rotulo, role: q.id, canal: "email" }));
      await clicksign.qualificar(envelope, documento, signer, q.id);
      await clicksign.autenticar(envelope, documento, signer, "email");
    }
    return { ok: true, aviso: "Conexão funcionando: o sistema montou um envelope de teste completo e apagou em seguida. Ninguém recebeu nada." };
  } catch (e) {
    return { ok: false, erro: falha(e) };
  } finally {
    if (envelope) await clicksign.apagarRascunho(envelope).catch(() => undefined);
  }
}

function pdfDeTeste(): Buffer {
  const objetos = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>"];
  let corpo = "%PDF-1.4\n";
  const posicoes = objetos.map((o, i) => {
    const pos = corpo.length;
    corpo += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return pos;
  });
  const xref = corpo.length;
  corpo += `xref\n0 4\n0000000000 65535 f \n${posicoes.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 4/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(corpo, "latin1");
}
