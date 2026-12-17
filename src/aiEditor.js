import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROJECT_ROOT = path.resolve(__dirname, "..");
const BACKUP_DIR = path.join(PROJECT_ROOT, ".ai_backups");
const planosPendentes = new Map();

function isAdmin(ctx) {
  const adminIds = (process.env.ADMIN_IDS || process.env.ADMIN_ID || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  const userId = String(ctx.from?.id || "");
  return adminIds.length === 0 || adminIds.includes(userId);
}

function resolverArquivoSeguro(arquivoRelativo) {
  const limpo = (arquivoRelativo || "src/commands.js").replace(/^\/+/, "");
  const caminhoCompleto = path.resolve(PROJECT_ROOT, limpo);

  if (!caminhoCompleto.startsWith(PROJECT_ROOT)) {
    throw new Error("Caminho de arquivo fora do projeto não permitido.");
  }
  return { limpo, caminhoCompleto };
}

function listarArquivosProjeto(dirAtual = PROJECT_ROOT, prefixo = "") {
  const ignorados = new Set(["node_modules", ".git", ".ai_backups"]);
  let resultado = [];

  if (!fs.existsSync(dirAtual)) return resultado;

  for (const item of fs.readdirSync(dirAtual, { withFileTypes: true })) {
    if (ignorados.has(item.name)) continue;
    const rel = prefixo ? `${prefixo}/${item.name}` : item.name;
    const full = path.join(dirAtual, item.name);

    if (item.isDirectory()) {
      resultado = resultado.concat(listarArquivosProjeto(full, rel));
    } else if (/\.(js|json|txt|env\.example|md)$/i.test(item.name)) {
      resultado.push(rel);
    }
  }
  return resultado;
}

async function chamarGemini(promptSistema, promptUsuario) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Variável GEMINI_API_KEY não configurada no ambiente.");
  }

  const modelo = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const resposta = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: promptSistema }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: promptUsuario }],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!resposta.ok) {
    const erroTexto = await resposta.text();
    throw new Error(`Erro na API Gemini (${resposta.status}): ${erroTexto}`);
  }

  const dados = await resposta.json();
  const textoResposta =
    dados?.candidates?.[0]?.content?.parts?.[0]?.text || "";

  if (!textoResposta) {
    throw new Error("A IA retornou uma resposta vazia.");
  }

  return JSON.parse(textoResposta);
}

async function gerarPlanoEdicao({ arquivoAlvo, instrucao, arquivosContexto }) {
  const sistema = `
Você é um assistente de edição de código para bots em Node.js.
O usuário deu permissão para você ler os arquivos necessários e alterar TUDO o que ele pedir dentro do arquivo alvo, sem precisar ficar pedindo permissão de linha por linha.
Regras fundamentais:
1. Altere APENAS o que o usuário pediu. Não modifique trechos, comandos, variáveis ou formatações que não tenham relação com o pedido.
2. Quando for editar um arquivo, forneça edições exatas do tipo { "arquivo": "...", "search": "...", "replace": "..." } onde "search" corresponda exatamente ao texto atual do arquivo.
3. Explique de forma clara e direta o que você conferiu, o que vai mudar e o que vai permanecer intacto.
4. Responda SEMPRE em JSON válido no formato:
{
  "explicacao": "resumo claro do que foi conferido e do que será alterado",
  "edicoes": [
    {
      "arquivo": "src/commands.js",
      "search": "trecho exato atual",
      "replace": "novo trecho exato"
    }
  ]
}
`.trim();

  const contextoFormatado = arquivosContexto
    .map((f) => `=== ARQUIVO: ${f.caminho} ===\n${f.conteudo}`)
    .join("\n\n");

  const usuario = `
Arquivo principal solicitado: ${arquivoAlvo}
Pedido do usuário: ${instrucao}

Arquivos do projeto para conferência:
${contextoFormatado}
`.trim();

  return chamarGemini(sistema, usuario);
}

export function aplicarEdicoesNoDisco(plano) {
  const arquivosAlterados = [];

  for (const ed of plano.edicoes || []) {
    const { limpo, caminhoCompleto } = resolverArquivoSeguro(ed.arquivo || "src/commands.js");
    if (!fs.existsSync(caminhoCompleto)) {
      throw new Error(`Arquivo não encontrado: ${limpo}`);
    }

    const original = fs.readFileSync(caminhoCompleto, "utf8");

    if (!ed.search || !original.includes(ed.search)) {
      throw new Error(`Não foi possível localizar o trecho exato em ${limpo} para aplicar a edição.`);
    }

    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const timestamp = Date.now();
    const nomeSeguro = limpo.replace(/[\/\\]/g, "__");
    fs.writeFileSync(
      path.join(BACKUP_DIR, `${nomeSeguro}.${timestamp}.bak`),
      original,
      "utf8"
    );

    const atualizado = original.replace(ed.search, ed.replace);
    fs.writeFileSync(caminhoCompleto, atualizado, "utf8");
    arquivosAlterados.push(limpo);
  }

  return arquivosAlterados;
}

export function desfazerUltimoBackup(arquivoRelativo = "src/commands.js") {
  const { limpo } = resolverArquivoSeguro(arquivoRelativo);
  if (!fs.existsSync(BACKUP_DIR)) {
    throw new Error("Nenhum backup encontrado.");
  }

  const prefixo = `${limpo.replace(/[\/\\]/g, "__")}.`;
  const backups = fs
    .readdirSync(BACKUP_DIR)
    .filter((nome) => nome.startsWith(prefixo) && nome.endsWith(".bak"))
    .sort()
    .reverse();

  if (backups.length === 0) {
    throw new Error(`Nenhum backup encontrado para ${limpo}.`);
  }

  const ultimoBackup = path.join(BACKUP_DIR, backups[0]);
  const { caminhoCompleto } = resolverArquivoSeguro(limpo);
  const conteudoBackup = fs.readFileSync(ultimoBackup, "utf8");
  fs.writeFileSync(caminhoCompleto, conteudoBackup, "utf8");
  return limpo;
}

export function registrarComandoIA(bot) {
  bot.command("ia", async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.reply("Acesso negado.");
    }

    const textoCompleto = (ctx.message?.text || "").replace(/^\/ia(@\w+)?\s*/i, "").trim();

    if (!textoCompleto) {
      return ctx.reply(
        "Como usar o /ia:\n" +
          "• /ia [arquivo opcional: src/commands.js] <o que você quer fazer>\n" +
          "• /ia confirmar — aplica e salva a edição planejada\n" +
          "• /ia cancelar — descarta o plano pendente\n" +
          "• /ia desfazer [arquivo opcional] — restaura o último backup"
      );
    }

    const userId = String(ctx.from.id);

    if (/^confirmar$/i.test(textoCompleto)) {
      const pendente = planosPendentes.get(userId);
      if (!pendente) {
        return ctx.reply("Não há nenhuma edição pendente para confirmar.");
      }

      try {
        const alterados = aplicarEdicoesNoDisco(pendente.plano);
        planosPendentes.delete(userId);
        return ctx.reply(
          `✅ Edição aplicada e salva com sucesso!\nArquivos alterados: ${alterados.join(", ") || "nenhum"}`
        );
      } catch (err) {
        return ctx.reply(`❌ Erro ao salvar edição: ${err.message}`);
      }
    }

    if (/^cancelar$/i.test(textoCompleto)) {
      planosPendentes.delete(userId);
      return ctx.reply("Plano cancelado. Nada foi alterado.");
    }

    if (/^desfazer\b/i.test(textoCompleto)) {
      const arq = textoCompleto.replace(/^desfazer\s*/i, "").trim() || "src/commands.js";
      try {
        const restaurado = desfazerUltimoBackup(arq);
        return ctx.reply(`↩️ Backup restaurado em: ${restaurado}`);
      } catch (err) {
        return ctx.reply(`❌ Erro ao desfazer: ${err.message}`);
      }
    }

    let arquivoAlvo = "src/commands.js";
    let instrucao = textoCompleto;
    const matchArquivo = textoCompleto.match(/^([a-zA-Z0-9_./-]+\.(?:js|json|txt|md))\s+([\s\S]+)$/);
    if (matchArquivo) {
      arquivoAlvo = matchArquivo[1];
      instrucao = matchArquivo[2].trim();
    }

    await ctx.reply("🔎 Conferindo os arquivos e montando o plano de edição...");

    try {
      const { limpo, caminhoCompleto } = resolverArquivoSeguro(arquivoAlvo);
      if (!fs.existsSync(caminhoCompleto)) {
        return ctx.reply(`❌ Arquivo não encontrado: ${limpo}`);
      }

      const todosArquivos = listarArquivosProjeto();
      const arquivosContexto = [
        {
          caminho: limpo,
          conteudo: fs.readFileSync(caminhoCompleto, "utf8"),
        },
      ];

      for (const rel of todosArquivos) {
        if (rel === limpo) continue;
        const full = path.join(PROJECT_ROOT, rel);
        const stat = fs.statSync(full);
        if (stat.size <= 40000) {
          arquivosContexto.push({
            caminho: rel,
            conteudo: fs.readFileSync(full, "utf8"),
          });
        }
      }

      const plano = await gerarPlanoEdicao({
        arquivoAlvo: limpo,
        instrucao,
        arquivosContexto,
      });

      planosPendentes.set(userId, { plano, criadoEm: Date.now() });

      const qtdEdicoes = Array.isArray(plano.edicoes) ? plano.edicoes.length : 0;
      return ctx.reply(
        `📋 *O que eu conferi e vou alterar:*\n${plano.explicacao || "Sem descrição."}\n\n` +
          `Trechos a editar: ${qtdEdicoes}\n\n` +
          `Digite */ia confirmar* para aplicar e salvar, ou */ia cancelar* para abortar.`,
        { parse_mode: "Markdown" }
      );
    } catch (err) {
      return ctx.reply(`❌ Erro ao gerar o plano: ${err.message}`);
    }
  });
  }
