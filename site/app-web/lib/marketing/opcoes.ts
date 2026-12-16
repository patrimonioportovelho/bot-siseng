// Listas de opções e rótulos do módulo de Marketing — mesmo padrão de
// lib/gestoes/opcoes.ts e lib/manutencao/opcoes.ts (quadro Kanban próprio,
// Calendário/Painel compartilhados com os outros dois módulos via
// components/atividades-tabs.tsx). Baseado no Manual Operacional do
// Marketing — Método IMPACTO v3, enviado pelo usuário em 09/08/2026.

export type ColunaKanban = {
  id: string;
  label: string;
};

// Quadro de DEMANDAS (Central de Marketing, 15/12/2026): quatro etapas de atendimento. A produção e o tráfego terão
// quadros próprios. "recebido" continua sendo o valor default da coluna no banco.
export const COLUNAS_KANBAN: ColunaKanban[] = [
  { id: "recebido", label: "Nova solicitação" },
  { id: "stand_by", label: "Stand by" },
  { id: "em_andamento", label: "Em andamento" },
  { id: "concluida", label: "Concluída" }
];

// Demanda recusada ou desistida: sai do quadro (fica no filtro "Arquivadas"), sem contar como entrega.
export const COLUNA_ARQUIVADA = "arquivada";

// As ordens antigas guardam a etapa do quadro anterior; elas são lidas como as etapas novas e o valor original é
// mantido no banco (só muda quando alguém move o cartão).
const ETAPA_ANTIGA: Record<string, string> = {
  aguardando_briefing: "stand_by",
  validacao: "stand_by",
  aguardando_corretor: "stand_by",
  roteiro: "em_andamento",
  gravacao: "em_andamento",
  triagem: "em_andamento",
  edicao: "em_andamento",
  aprovacao: "em_andamento",
  agendado: "em_andamento",
  publicado: "concluida",
  resultados: "concluida"
};
export const colunaDaOrdem = (coluna: string) => ETAPA_ANTIGA[coluna] ?? coluna;

// Valores gravados que contam como encerrados (para filtros no banco).
export const COLUNAS_ENCERRADAS = ["concluida", "publicado", "resultados", COLUNA_ARQUIVADA];
export const demandaEncerrada = (coluna: string) => COLUNAS_ENCERRADAS.includes(coluna);

export function labelColuna(value: string): string {
  const id = colunaDaOrdem(value);
  if (id === COLUNA_ARQUIVADA) return "Arquivada";
  return COLUNAS_KANBAN.find((c) => c.id === id)?.label ?? value;
}

// Metodologia IMPACTO (versão operacional do Manual IMPACTO da REMAX, que o
// usuário trouxe de um workspace Notion em 09/08/2026 — pedido: "etiquetas
// bem dinâmico, o próprio sistema pode ter um nível de andamentamento da
// metodologia"). É um 2º acrônimo IMPACTO, diferente do usado na Fase 1
// (aquele é o funil de conteúdo da empresa toda; este é o ciclo de vida de
// UMA demanda — Identificar, Mapear, Planejar, Acompanhar, Controlar,
// Transformar, Otimizar) e é o que faz sentido etiquetar por card.
//
// A etiqueta é sempre CALCULADA a partir da coluna do Kanban (nunca um campo
// solto que alguém escolhe à mão) — assim ela nunca fica dessincronizada do
// card: mover a coluna já avança o pilar sozinho, exatamente o "nível de
// andamento" que o usuário pediu.
export type PilarImpacto = {
  id: string;
  letra: string;
  label: string;
};

export const PILARES_IMPACTO: PilarImpacto[] = [
  { id: "identificar", letra: "I", label: "Identificar" },
  { id: "mapear", letra: "M", label: "Mapear" },
  { id: "planejar", letra: "P", label: "Planejar" },
  { id: "acompanhar", letra: "A", label: "Acompanhar" },
  { id: "controlar", letra: "C", label: "Controlar" },
  { id: "transformar", letra: "T", label: "Transformar" },
  { id: "otimizar", letra: "O", label: "Otimizar" }
];

// Cada coluna do quadro pertence a exatamente um pilar — mapeamento fixo,
// não editável pelo usuário (é estrutural, igual às próprias colunas).
const COLUNA_PARA_PILAR: Record<string, string> = {
  recebido: "identificar",
  stand_by: "mapear",
  em_andamento: "acompanhar",
  concluida: "otimizar",
  arquivada: "otimizar"
};

export function pilarImpactoDaColuna(coluna: string): PilarImpacto {
  const id = COLUNA_PARA_PILAR[colunaDaOrdem(coluna)] ?? "identificar";
  return PILARES_IMPACTO.find((p) => p.id === id) ?? PILARES_IMPACTO[0];
}

// Cor da etiqueta por pilar — mesma paleta de "urgência"/"prioridade" já
// usada no resto do sistema (tons discretos, sem novas cores no design).
export const PILAR_IMPACTO_COR: Record<string, string> = {
  identificar: "bg-gray-100 text-gray-600 border-gray-200",
  mapear: "bg-[#33587F]/10 text-[#33587F] border-[#33587F]/30",
  planejar: "bg-[#33587F]/10 text-[#33587F] border-[#33587F]/30",
  acompanhar: "bg-[#A9822E]/10 text-[#A9822E] border-[#A9822E]/30",
  controlar: "bg-[#A9822E]/10 text-[#A9822E] border-[#A9822E]/30",
  transformar: "bg-primary/10 text-primary border-primary/30",
  otimizar: "bg-green-100 text-green-700 border-green-200"
};

// Tipo de material do card (Manual, seção 9.1).
export const TIPOS_MATERIAL = ["Foto", "Vídeo", "Ambos"];

// Prioridade do card — "Normal" é o default no banco.
export const PRIORIDADE_OPCOES = ["Baixa", "Normal", "Alta", "Urgente"];

// Situação da aprovação (aparece quando o card chega em "Aprovação").
export const APROVACAO_STATUS_OPCOES = ["Aguardando", "Aprovado", "Reprovado — ajustar"];

// Tipo de atividade que alimenta o calendário compartilhado
// (marketing_atividades.tipo) — mesmo papel do TIPOS_ATIVIDADE de
// lib/gestoes/opcoes.ts, só que no vocabulário de Marketing.
export const TIPOS_ATIVIDADE = ["captacao", "roteiro", "gravacao", "edicao", "aprovacao", "publicacao", "reuniao", "outro"];

export const TIPO_ATIVIDADE_LABEL: Record<string, string> = {
  captacao: "Captação",
  roteiro: "Roteiro",
  gravacao: "Gravação",
  edicao: "Edição",
  aprovacao: "Aprovação",
  publicacao: "Publicação",
  reuniao: "Reunião",
  outro: "Outro"
};

// Checklist por pilar IMPACTO — itens exatos do Manual IMPACTO (Notion, "Os
// sete pilares" → cada um com seu "Checklist"). Substitui o CHECKLIST_PADRAO
// genérico da Fase 1: agora o botão na ficha do card insere só os itens do
// pilar em que a Ordem está AGORA (derivado da coluna — ver
// pilarImpactoDaColuna), então o checklist muda junto com o andamento real
// em vez de ser uma lista única despejada de uma vez no início.
export const CHECKLIST_POR_PILAR: Record<string, string[]> = {
  identificar: ["Demanda registrada", "Objetivo definido", "Responsável inicial definido"],
  mapear: ["Briefing completo", "Materiais anexados", "Persona definida", "Aprovador identificado"],
  planejar: ["Cronograma criado", "Equipe informada", "Datas confirmadas", "Responsáveis definidos"],
  acompanhar: ["Quadro atualizado", "Bloqueios resolvidos", "Prazos mantidos ou reprogramados"],
  controlar: ["Conteúdo aprovado", "Sem erros", "Dentro do prazo", "Orçamento conferido"],
  transformar: ["Conteúdo publicado", "Comercial acionado", "Campanha ativa", "Leads encaminhados e registrados"],
  otimizar: ["KPIs analisados", "Lições registradas", "Melhorias definidas"]
};

// Os 5 modelos de briefing (Manual, seção 7) — guardados em
// marketing_ordens.briefing_dados (Json), escolhidos por briefing_tipo.
// Campos dinâmicos: cada um vira um input no formulário (Fase 2).
export type CampoBriefing = {
  key: string;
  label: string;
  // "select" = lista fechada genérica (opcoes obrigatório nesse caso).
  // "corretor" = caso especial de select — lista de Parceiros função
  // Corretor, valor gravado é o id (pedido do usuário, 09/08/2026: "corretor
  // responsável preciso de uma lista e se for um corretor quem solicitou lá
  // portal dele já pode puxar automaticamente"); a tela injeta as opções e o
  // valor padrão (ver components/marketing-briefing-form.tsx).
  tipo?: "text" | "textarea" | "date" | "select" | "corretor";
  opcoes?: string[];
};

export type TipoBriefing = {
  id: string;
  label: string;
  campos: CampoBriefing[];
};

export const BRIEFING_TIPOS: TipoBriefing[] = [
  {
    id: "imovel_venda",
    label: "Imóvel para venda",
    campos: [
      { key: "corretor", label: "Corretor responsável", tipo: "corretor" },
      { key: "data_horario", label: "Data e horário da captação" },
      { key: "tipo_material", label: "Tipo de material (foto/vídeo/ambos)", tipo: "select", opcoes: TIPOS_MATERIAL },
      { key: "tipo_imovel", label: "Tipo de imóvel" },
      // endereco/valor viram só-leitura quando a Ordem está vinculada a um
      // imóvel cadastrado (ordem.imovel_id) — puxados automaticamente do
      // cadastro em vez de digitados de novo (pedido do usuário, 09/08/2026:
      // "Endereço e valor pode ser puxado conforme o cadastro do imóvel").
      // Sem vínculo, continuam texto livre normal — ver
      // components/marketing-briefing-form.tsx.
      { key: "endereco", label: "Endereço" },
      { key: "valor", label: "Valor" },
      { key: "publico", label: "Público-alvo" },
      { key: "diferenciais", label: "3 a 5 diferenciais", tipo: "textarea" },
      { key: "objetivo", label: "Objetivo da publicação" },
      { key: "formato", label: "Formato (reels, carrossel, stories...)" },
      { key: "corretor_aparece", label: "Corretor aparece no material?" },
      { key: "cta", label: "Chamada para ação (CTA)" },
      { key: "prazo_publicacao", label: "Prazo de publicação", tipo: "date" },
      { key: "observacoes", label: "Observações", tipo: "textarea" }
    ]
  },
  {
    id: "locacao",
    label: "Locação",
    campos: [
      { key: "finalidade", label: "Finalidade" },
      { key: "valor_taxas", label: "Valor e taxas" },
      { key: "publico", label: "Público-alvo" },
      { key: "diferenciais", label: "Diferenciais", tipo: "textarea" },
      { key: "disponibilidade", label: "Disponibilidade" },
      { key: "restricoes", label: "Restrições" },
      { key: "objetivo", label: "Objetivo da publicação" },
      { key: "formato", label: "Formato (reels, carrossel, stories...)" },
      { key: "cta", label: "Chamada para ação (CTA)" }
    ]
  },
  {
    id: "empreendimento",
    label: "Empreendimento",
    campos: [
      { key: "nome", label: "Nome do empreendimento" },
      { key: "representante", label: "Representante/contato" },
      { key: "fase", label: "Fase da obra" },
      { key: "unidades_prioritarias", label: "Unidades prioritárias" },
      { key: "publico", label: "Público-alvo" },
      { key: "mensagem_principal", label: "Mensagem principal", tipo: "textarea" },
      { key: "materiais_existentes", label: "Materiais existentes/faltantes", tipo: "textarea" },
      { key: "entregas_planejadas", label: "Entregas planejadas" },
      { key: "aprovacao", label: "Fluxo de aprovação" },
      { key: "reutilizacao", label: "Pode reutilizar material anterior?" }
    ]
  },
  {
    id: "autoridade_corretor",
    label: "Autoridade do corretor",
    campos: [
      { key: "tema", label: "Tema" },
      { key: "objetivo", label: "Objetivo" },
      { key: "publico", label: "Público-alvo" },
      { key: "gancho", label: "Gancho" },
      { key: "pontos", label: "Pontos a abordar", tipo: "textarea" },
      { key: "formato", label: "Formato (reels, carrossel, stories...)" },
      { key: "cta", label: "Chamada para ação (CTA)" },
      { key: "referencia", label: "Referência/inspiração" }
    ]
  },
  {
    id: "evento_institucional",
    label: "Evento / ação institucional",
    campos: [
      { key: "evento", label: "Nome do evento" },
      { key: "data_local", label: "Data e local" },
      { key: "objetivo", label: "Objetivo" },
      { key: "publico", label: "Público-alvo" },
      { key: "momentos_obrigatorios", label: "Momentos obrigatórios de registro", tipo: "textarea" },
      { key: "entregas", label: "Entregas esperadas" },
      { key: "aprovacao", label: "Fluxo de aprovação" },
      { key: "prazo", label: "Prazo", tipo: "date" }
    ]
  }
];

export function campoBriefing(tipoId: string): TipoBriefing | undefined {
  return BRIEFING_TIPOS.find((t) => t.id === tipoId);
}

// SLA de prazo por etapa (Fase 4, 09/08/2026) — reconciliação de 2 fontes:
// o Manual PDF original (prazos em HORAS, por etapa: "Briefing sem resposta:
// 48h", "Roteiro sem entrega: 24h após briefing validado", "Edição sem
// entrega: 3 dias úteis após a captação", "Aprovação sem retorno: 24h",
// "Publicação sem sair: 72h após aprovação") e a tabela "SLA sugerido" do
// Notion/Configurações (prazos em DIAS ÚTEIS, por tipo de peça: "Triagem da
// demanda: até 1 dia útil", "Briefing e planejamento: 1 a 3 dias úteis",
// "Arte ou conteúdo simples: 2 a 4 dias úteis", "Vídeo com captação: 5 a 10
// dias úteis", "Aprovação interna: até 1 dia útil"). O sistema não tem
// calendário de dia útil, então tudo abaixo está em HORAS corridas — mais
// preciso que arredondar em dias, e é a unidade que o Manual PDF já usa
// nativamente. Onde as 2 fontes convergem (aprovação: 24h = 1 dia útil), os
// números batem; onde só uma fala (roteiro, aguardando corretor), usei o
// Manual PDF; gravação/edição usam o teto do Notion quando o tipo é
// Vídeo/Ambos (produção mais longa), senão o teto de "conteúdo simples".
const SLA_HORAS_POR_COLUNA: Record<string, number> = {
  recebido: 24 // triagem da demanda até 1 dia útil
};

function limiteHorasSLA(coluna: string): number | null {
  return SLA_HORAS_POR_COLUNA[colunaDaOrdem(coluna)] ?? null;
}

// Demanda aberta com o prazo de entrega vencido.
export function prazoVencido(coluna: string, prazo: Date | string | null): boolean {
  if (!prazo || demandaEncerrada(coluna)) return false;
  return new Date(prazo).toISOString().slice(0, 10) < new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
}

export type SlaOrdem = {
  atrasado: boolean;
  horasNaEtapa: number;
  limiteHoras: number;
};

// Calcula o SLA de UMA Ordem a partir da coluna atual, do tipo de material
// e de quando ela entrou nessa coluna (marketing_ordens.coluna_atualizada_em
// — só muda em moverColunaAction, nunca em edições soltas). Devolve null
// quando a etapa não tem SLA (publicado/resultados) ou quando ainda não há
// coluna_atualizada_em gravado.
export function slaDaOrdem(coluna: string, _tipo: string | null, colunaAtualizadaEm: Date | string | null): SlaOrdem | null {
  const limite = limiteHorasSLA(coluna);
  if (limite === null || !colunaAtualizadaEm) return null;
  const inicio = new Date(colunaAtualizadaEm).getTime();
  if (Number.isNaN(inicio)) return null;
  const horasNaEtapa = (Date.now() - inicio) / (1000 * 60 * 60);
  return { atrasado: horasNaEtapa > limite, horasNaEtapa, limiteHoras: limite };
}

// --- Fase 5 (09/08/2026) — Empreendimentos, Corretores (perfil de
// marketing) e Produção (pipeline peça a peça). Escopo do backlog
// "Plano - Marketing Fase 5", sem a parte de CRM/leads (usuário pediu pra
// deixar de fora por enquanto).

export const STATUS_EMPREENDIMENTO_OPCOES = ["Ativo", "Pausado", "Encerrado"];

// Peças de produção (Notion "Produção") — tipos mais comuns; o campo aceita
// texto livre também (é um <input list=...>, não um <select> fechado), pra
// não travar em algo fora dessa lista.
export const PECA_TIPOS_SUGESTOES = ["Vídeo", "Reels", "Story", "Carrossel", "Foto única", "Post estático", "Outro"];

export const STATUS_PRODUCAO_OPCOES = ["Pendente", "Em produção", "Em revisão", "Aprovado", "Entregue"];
