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
    throw new Error("Caminho fora da pasta do projeto não é permitido.");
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
    throw new Error("Faltou configurar a variável GEMINI_API_KEY na FadeHost.");
  }

  const modelo = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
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
        temperature: 0.15,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!resposta.ok) {
    const erroTexto = await resposta.text();
    throw new Error(`Falha ao falar com o Gemini (${resposta.status}): ${erroTexto}`);
  }

  const dados = await resposta.json();
  const textoResposta =
    dados?.candidates?.[0]?.content?.parts?.[0]?.text || "";

  if (!textoResposta) {
    throw new Error("A resposta veio vazia.");
  }

  return JSON.parse(textoResposta);
}

async function gerarPlanoEdicao({ arquivoAlvo, instrucao, arquivosContexto }) {
  const sistema = `
Você é um parceiro de desenvolvimento de bot em Node.js, falando de forma natural, direta e humana (sem tom robótico ou formal demais).
O dono do bot te deu permissão para conferir os arquivos necessários e alterar TUDO o que ele pedir dentro do arquivo alvo, de uma vez só, sem ficar pedindo licença a cada linha.
Regras importantes:
1. Faça exatamente tudo o que o usuário pediu dentro do escopo solicitado, sem deixar nada pela metade.
2. Não mexa em trechos, variáveis, comandos ou formatações que não tenham relação com o pedido.
3. Forneça edições exatas do tipo { "arquivo": "...", "search": "...", "replace": "..." } onde "search" seja idêntico ao trecho atual no arquivo.
4. No campo "explicacao", fale de forma simples e natural o que você conferiu, o que vai mudar e o que vai continuar igual.
5. Responda SEMPRE em JSON válido neste formato:
{
  "explicacao": "explicação natural e direta do que foi conferido e alterado",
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
Arquivo principal: ${arquivoAlvo}
O que o usuário pediu: ${instrucao}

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
      throw new Error(`Não achei o arquivo ${limpo}.`);
    }

    const original = fs.readFileSync(caminhoCompleto, "utf8");

    if (!ed.search || !original.includes(ed.search)) {
      throw new Error(`Não consegui achar o trecho exato em ${limpo} para encaixar a mudança.`);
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
    throw new Error("Ainda não tem backup salvo para voltar.");
  }

  const prefixo = `${limpo.replace(/[\/\\]/g, "__")}.`;
  const backups = fs
    .readdirSync(BACKUP_DIR)
    .filter((nome) => nome.startsWith(prefixo) && nome.endsWith(".bak"))
    .sort()
    .reverse();

  if (backups.length === 0) {
    throw new Error(`Não achei backup anterior de ${limpo}.`);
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
      return ctx.reply("Opa, esse comando é só para o admin do bot.");
    }

    const textoCompleto = (ctx.message?.text || "").replace(/^\/ia(@\w+)?\s*/i, "").trim();

    if (!textoCompleto) {
      return ctx.reply(
        "Fala aí, bicho! Manda o que você quer mexer no código.\n\n" +
          "Exemplos:\n" +
          "• /ia na compra simples, tira recibo antigo, nível, bandeira, pontos, preço e novo saldo, deixa só os dados do cartão e uma linha em branco antes do tempo de troca\n" +
          "• /ia confirmar — salva a alteração que eu mostrei\n" +
          "• /ia cancelar — deixa quieto e não muda nada\n" +
          "• /ia desfazer — volta o último backup"
      );
    }

    const userId = String(ctx.from.id);

    if (/^(?:\/ia\s+)?confirmar$/i.test(textoCompleto)) {
      const pendente = planosPendentes.get(userId);
      if (!pendente) {
        return ctx.reply("Não tem nenhuma alteração esperando confirmação agora.");
      }

      try {
        const alterados = aplicarEdicoesNoDisco(pendente.plano);
        planosPendentes.delete(userId);
        return ctx.reply(
          `Prontinho, já gravei tudo no arquivo! (${alterados.join(", ") || "nenhum"})`
        );
      } catch (err) {
        return ctx.reply(`Deu ruim na hora de salvar: ${err.message}`);
      }
    }

    if (/^(?:\/ia\s+)?cancelar$/i.test(textoCompleto)) {
      planosPendentes.delete(userId);
      return ctx.reply("Beleza, cancelei aqui e não mexi em nada.");
    }

    if (/^(?:\/ia\s+)?desfazer\b/i.test(textoCompleto)) {
      const arq = textoCompleto.replace(/^(?:\/ia\s+)?desfazer\s*/i, "").trim() || "src/commands.js";
      try {
        const restaurado = desfazerUltimoBackup(arq);
        return ctx.reply(`Voltei o backup anterior de ${restaurado} direitinho.`);
      } catch (err) {
        return ctx.reply(`Não deu para desfazer: ${err.message}`);
      }
    }

    let arquivoAlvo = "src/commands.js";
    let instrucao = textoCompleto;
    const matchArquivo = textoCompleto.match(/^([a-zA-Z0-9_./-]+\.(?:js|json|txt|md))\s+([\s\S]+)$/);
    if (matchArquivo) {
      arquivoAlvo = matchArquivo[1];
      instrucao = matchArquivo[2].trim();
    }

    await ctx.reply("Deixa eu dar uma olhada nos arquivos aqui e já te falo como vou fazer...");

    try {
      const { limpo, caminhoCompleto } = resolverArquivoSeguro(arquivoAlvo);
      if (!fs.existsSync(caminhoCompleto)) {
        return ctx.reply(`Não encontrei o arquivo ${limpo} por aqui.`);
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
        `${plano.explicacao || "Vou fazer essa alteração para você."}\n\n` +
          `Ajustes prontos no plano: ${qtdEdicoes}\n\n` +
          `Se estiver do jeito que você quer, manda */ia confirmar* (ou */ia cancelar* para deixar quieto).`,
        { parse_mode: "Markdown" }
      );
    } catch (err) {
      return ctx.reply(`Opa, deu um erro aqui: ${err.message}`);
    }
  });
}
