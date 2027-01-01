// Backup diário do SisEng: banco (um .jsonl.gz por tabela) e arquivos do Storage, para uma pasta privada do
// Google Drive. Roda no computador do escritório pelo Agendador de Tarefas do Windows.
//
//   node scripts/backup.js ["G:\Meu Drive\Backup SisEng"]
//
// Só LÊ o banco e o Storage. Contém dados pessoais: a pasta de destino não deve ser compartilhada.
const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");

const APP = path.join(__dirname, "..");
process.loadEnvFile(path.join(APP, ".env"));
const { PrismaClient } = require("@prisma/client");
const { createClient } = require("@supabase/supabase-js");

const DESTINO = process.argv[2] || "G:\\Meu Drive\\Backup SisEng";
const DIAS_GUARDADOS = 30; // além destes, fica o primeiro backup de cada mês
const LOG = path.join(os.homedir(), "backup-siseng.log");
const doisDigitos = (n) => String(n).padStart(2, "0");
const agora = new Date();
const HOJE = `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
const semSegredo = (t) => String(t).replace(/postgres(ql)?:\/\/\S+/g, "(conexão)");
const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;

const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL || process.env.DATABASE_URL });

async function estrutura(tx) {
  const consultas = {
    colunas: `SELECT table_schema, table_name, column_name, ordinal_position, data_type, udt_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 2, 4`,
    restricoes: `SELECT conrelid::regclass::text AS tabela, conname AS nome, contype::text AS tipo, pg_get_constraintdef(oid) AS definicao FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2`,
    indices: `SELECT tablename AS tabela, indexname AS nome, indexdef AS definicao FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2`,
    funcoes: `SELECT p.proname AS nome, pg_get_functiondef(p.oid) AS definicao FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') ORDER BY 1`,
    gatilhos: `SELECT c.relname AS tabela, t.tgname AS nome, pg_get_triggerdef(t.oid) AS definicao FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND c.relnamespace = 'public'::regnamespace ORDER BY 1, 2`,
    visoes: `SELECT viewname AS nome, definition AS definicao FROM pg_views WHERE schemaname = 'public'`,
    politicas: `SELECT tablename, policyname, cmd, roles::text AS papeis, qual, with_check FROM pg_policies WHERE schemaname = 'public'`,
    rls: `SELECT relname AS tabela FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity ORDER BY 1`,
    sequencias: `SELECT sequencename AS nome, last_value::text AS valor FROM pg_sequences WHERE schemaname = 'public'`
  };
  const saida = {};
  for (const [nome, sql] of Object.entries(consultas)) saida[nome] = await tx.$queryRawUnsafe(sql);
  return saida;
}

async function backupBanco() {
  const pasta = path.join(DESTINO, "banco", HOJE);
  const temporaria = `${pasta}.incompleto`;
  fs.rmSync(temporaria, { recursive: true, force: true });
  fs.mkdirSync(temporaria, { recursive: true });

  const contagens = {};
  // uma transação só: todas as tabelas saem do mesmo instante
  await prisma.$transaction(
    async (tx) => {
      const tabelas = await tx.$queryRawUnsafe(
        `SELECT table_schema AS esquema, table_name AS tabela FROM information_schema.tables
         WHERE table_type = 'BASE TABLE' AND (table_schema IN ('public', 'supabase_migrations') OR (table_schema = 'storage' AND table_name = 'buckets'))
         ORDER BY 1, 2`
      );
      for (const { esquema, tabela } of tabelas) {
        const alvo = `${ident(esquema)}.${ident(tabela)}`;
        const [{ n }] = await tx.$queryRawUnsafe(`SELECT count(*)::int AS n FROM ${alvo}`);
        const linhas = [];
        for (let pulo = 0; pulo < n; pulo += 2000) {
          // o texto do próprio Postgres: números e datas saem sem perder precisão
          const lote = await tx.$queryRawUnsafe(`SELECT row_to_json(t)::text AS linha FROM ${alvo} t ORDER BY t.ctid LIMIT 2000 OFFSET ${pulo}`);
          for (const r of lote) linhas.push(r.linha.replace(/\r?\n/g, " "));
        }
        const arquivo = path.join(temporaria, `${esquema}.${tabela}.jsonl.gz`);
        fs.writeFileSync(arquivo, zlib.gzipSync(linhas.map((l) => `${l}\n`).join("")));
        // confere relendo o que foi gravado
        const gravadas = zlib.gunzipSync(fs.readFileSync(arquivo)).toString("utf8").split("\n").filter(Boolean).length;
        if (gravadas !== n) throw new Error(`${esquema}.${tabela}: gravou ${gravadas} de ${n} linhas`);
        contagens[`${esquema}.${tabela}`] = n;
      }
      fs.writeFileSync(path.join(temporaria, "estrutura.json"), JSON.stringify(await estrutura(tx), null, 1));
    },
    { isolationLevel: "RepeatableRead", timeout: 10 * 60 * 1000, maxWait: 30000 }
  );

  fs.copyFileSync(path.join(APP, "prisma", "schema.prisma"), path.join(temporaria, "schema.prisma"));
  fs.writeFileSync(path.join(temporaria, "manifesto.json"), JSON.stringify({ geradoEm: agora.toISOString(), linhas: contagens }, null, 1));
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.renameSync(temporaria, pasta);
  return { tabelas: Object.keys(contagens).length, linhas: Object.values(contagens).reduce((a, b) => a + b, 0) };
}

// Nome do Storage -> caminho no Windows, sem sair da pasta do bucket.
function caminhoLocal(bucket, nome) {
  const partes = nome.split("/").filter((p) => p && p !== "." && p !== "..");
  const limpas = partes.map((p) => p.replace(/[<>:"\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "_"));
  if (limpas.join("/") !== nome) {
    const marca = crypto.createHash("sha1").update(nome).digest("hex").slice(0, 8);
    const ultimo = limpas.pop() || "arquivo";
    const ext = path.extname(ultimo);
    limpas.push(`${ultimo.slice(0, ultimo.length - ext.length)}~${marca}${ext}`);
  }
  return path.join(DESTINO, "arquivos", bucket.replace(/[^\w.-]/g, "_"), ...limpas);
}

async function backupArquivos() {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const objetos = await prisma.$queryRawUnsafe(
    `SELECT bucket_id AS bucket, name AS nome, COALESCE((metadata->>'size')::bigint, 0)::text AS tamanho, updated_at AS em FROM storage.objects ORDER BY 1, 2`
  );
  const arquivoIndice = path.join(DESTINO, "arquivos", "indice.json");
  const indice = fs.existsSync(arquivoIndice) ? JSON.parse(fs.readFileSync(arquivoIndice, "utf8")) : {};
  const falhas = [];
  let baixados = 0;
  let mantidos = 0;
  const salvarIndice = () => {
    fs.mkdirSync(path.dirname(arquivoIndice), { recursive: true });
    fs.writeFileSync(arquivoIndice, JSON.stringify(indice));
  };

  let proximo = 0;
  async function trabalhador() {
    while (proximo < objetos.length) {
      const o = objetos[proximo++];
      const chave = `${o.bucket}/${o.nome}`;
      const versao = `${o.tamanho}|${o.em ? new Date(o.em).toISOString() : ""}`;
      const local = caminhoLocal(o.bucket, o.nome);
      if (indice[chave] === versao && fs.existsSync(local)) {
        mantidos++;
        continue;
      }
      try {
        const { data, error } = await supabase.storage.from(o.bucket).download(o.nome);
        if (error) throw error;
        const conteudo = Buffer.from(await data.arrayBuffer());
        if (String(conteudo.length) !== o.tamanho) throw new Error(`tamanho ${conteudo.length} diferente de ${o.tamanho}`);
        fs.mkdirSync(path.dirname(local), { recursive: true });
        // o arquivo mudou no sistema: a versão anterior fica guardada ao lado
        if (indice[chave] && fs.existsSync(local)) fs.renameSync(local, `${local}.ate-${HOJE}`);
        fs.writeFileSync(local, conteudo);
        indice[chave] = versao;
        baixados++;
        if (baixados % 50 === 0) salvarIndice();
      } catch (erro) {
        falhas.push(`${chave}: ${semSegredo(erro.message || JSON.stringify(erro))}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, trabalhador));
  salvarIndice();
  return { total: objetos.length, baixados, mantidos, falhas };
}

// Apaga só pastas de backup antigas do banco; os arquivos nunca são apagados.
function limparAntigos() {
  const raiz = path.join(DESTINO, "banco");
  const dias = fs.readdirSync(raiz).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const primeiroDoMes = new Set(dias.filter((d, i) => i === 0 || d.slice(0, 7) !== dias[i - 1].slice(0, 7)));
  for (const d of dias.slice(0, Math.max(0, dias.length - DIAS_GUARDADOS))) {
    if (!primeiroDoMes.has(d)) fs.rmSync(path.join(raiz, d), { recursive: true, force: true });
  }
}

function registrar(texto) {
  fs.appendFileSync(LOG, `${new Date().toLocaleString("pt-BR")} ${texto.split("\n")[0]}\n`);
  try {
    fs.writeFileSync(path.join(DESTINO, "ULTIMO_BACKUP.txt"), `${new Date().toLocaleString("pt-BR")}\r\n${texto.replace(/\n/g, "\r\n")}\r\n`);
  } catch {
    // Drive fora do ar: fica só no log local
  }
}

(async () => {
  // sem o Drive montado, não criar uma pasta solta no disco
  if (!fs.existsSync(path.dirname(DESTINO))) throw new Error(`Pasta ${path.dirname(DESTINO)} não encontrada. O Google Drive está aberto?`);
  fs.mkdirSync(DESTINO, { recursive: true });
  fs.writeFileSync(
    path.join(DESTINO, "LEIA-ME.txt"),
    "Backup automático do SisEng (banco e arquivos).\r\nContém dados pessoais de clientes: NÃO compartilhar esta pasta.\r\nULTIMO_BACKUP.txt diz se o último deu certo.\r\n"
  );
  const banco = await backupBanco();
  const arquivos = await backupArquivos();
  limparAntigos();
  const resumo = `banco: ${banco.tabelas} tabelas, ${banco.linhas} linhas | arquivos: ${arquivos.total} (${arquivos.baixados} novos, ${arquivos.mantidos} já guardados, ${arquivos.falhas.length} falhas)`;
  registrar(arquivos.falhas.length ? `COM FALHAS - ${resumo}\n${arquivos.falhas.join("\n")}` : `OK - ${resumo}`);
  console.log(resumo);
  if (arquivos.falhas.length) {
    console.log(arquivos.falhas.slice(0, 10).join("\n"));
    process.exitCode = 1;
  }
})()
  .catch((erro) => {
    registrar(`FALHOU - ${semSegredo(erro.message)}`);
    console.error(semSegredo(erro.message));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
