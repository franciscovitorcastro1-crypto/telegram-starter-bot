
import { InlineKeyboard } from "grammy";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const imagem = "https://files.catbox.moe/elvg8q.jpg";

const MINIMO_RESGATE = 20;
const PONTOS_POR_COMPRA = 1;

const pastaDados = new URL("../data/", import.meta.url);
const arquivoBanco = new URL("../data/usuarios.json", import.meta.url);

async function lerBanco() {
  await mkdir(pastaDados, { recursive: true });

  try {
    return JSON.parse(await readFile(arquivoBanco, "utf8"));
  } catch (erro) {
    if (erro.code === "ENOENT") return {};
    throw erro;
  }
}

let fila = Promise.resolve();

function atualizarUsuario(id, alteracao) {
  fila = fila.catch(() => {}).then(async () => {
    const banco = await lerBanco();

    if (!banco[id]) {
      banco[id] = {
        saldo: 0,
        pontos: 0
      };
    }

    alteracao(banco[id]);

    await writeFile(
      arquivoBanco,
      JSON.stringify(banco, null, 2),
      "utf8"
    );

    return banco[id];
  });

  return fila;
}

async function buscarUsuario(id) {
  const banco = await lerBanco();

  return banco[id] || {
    saldo: 0,
    pontos: 0
  };
}

function menuPrincipal() {
  return new InlineKeyboard()
    .text("💳 Comprar CC", "comprar_cc")
    .row()
    .text("👤 Minha conta", "conta")
    .text("💰 Adicionar saldo", "saldo")
    .row()
    .url("👑 Dono", "https://t.me/tropadoportuga171");
}

export function registerCommands(bot) {
  bot.command("start", async (ctx) => {
    const usuario = await buscarUsuario(ctx.from.id);

    const descricao =
      "👋 SEJA MUITO BEM-VINDO(A)!\n\n" +
      "🚀 Estamos felizes em receber você!\n\n" +
      "🛍️ Explore nosso catálogo de demonstração.\n\n" +
      "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
      "👇 Escolha uma opção abaixo para começar!\n\n" +
      "━━━━━━━━━━━━━━━━━━\n\n" +
      "🏦 CARTEIRA:\n\n" +
      `├ 🆔 ID: ${ctx.from.id}\n` +
      `├ 💰 Saldo: R$ ${usuario.saldo.toFixed(2).replace(".", ",")}\n` +
      `└ 💎 Pontos: ${usuario.pontos}\n\n` +
      `🔒 Resgate disponível a partir de ${MINIMO_RESGATE} pontos.`;

    await ctx.reply(descricao, {
      link_preview_options: {
        url: imagem,
        prefer_large_media: true,
        show_above_text: false
      },
      reply_markup: menuPrincipal()
    });
  });

  bot.callbackQuery("comprar_cc", async (ctx) => {
    await ctx.answerCallbackQuery();

    const teclado = new InlineKeyboard()
      .text("✅ Confirmar compra de teste (+1 ponto)", "registrar_compra_teste");

    await ctx.reply(
      "🛍️ CATÁLOGO DE DEMONSTRAÇÃO\n\n" +
      "Esta área serve apenas para testar o sistema de pontos.\n\n" +
      "Nenhuma compra ou pagamento real será realizado.\n\n" +
      "Clique abaixo para simular uma compra e receber 1 ponto.",
      { reply_markup: teclado }
    );
  });

  bot.callbackQuery("registrar_compra_teste", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await atualizarUsuario(ctx.from.id, (dados) => {
      dados.pontos += PONTOS_POR_COMPRA;
    });

    await ctx.reply(
      "✅ COMPRA DE TESTE REGISTRADA!\n\n" +
      `💎 Pontos recebidos: +${PONTOS_POR_COMPRA}\n` +
      `⭐ Total de pontos: ${usuario.pontos}\n\n` +
      `🔒 Resgate a partir de ${MINIMO_RESGATE} pontos.`
    );
  });

  bot.callbackQuery("conta", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await buscarUsuario(ctx.from.id);

    await ctx.reply(
      "👤 MINHA CONTA\n\n" +
      `🆔 ID: ${ctx.from.id}\n` +
      "💳 Carteira: Minha carteira\n" +
      `💰 Saldo: R$ ${usuario.saldo.toFixed(2).replace(".", ",")}\n` +
      `💎 Pontos: ${usuario.pontos}\n\n` +
      (usuario.pontos >= MINIMO_RESGATE
        ? "✅ Você atingiu o mínimo de pontos para solicitar um resgate de demonstração."
        : `🔒 Faltam ${MINIMO_RESGATE - usuario.pontos} pontos para atingir o mínimo de resgate.`)
    );
  });

  bot.callbackQuery("saldo", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.reply(
      "💰 ADICIONAR SALDO\n\n" +
      "Área de demonstração. Nenhuma movimentação financeira real é realizada."
    );
  });


  const ID_DONO = 5571184130;

  bot.command("adicionarsaldo", async (ctx) => {
    if (ctx.from.id !== ID_DONO) {
      return ctx.reply("⛔ Você não tem autorização para usar este comando.");
    }

    const partes = ctx.match.trim().split(/\s+/);
    const idUsuario = partes[0];
    const valor = Number(partes[1]);

    if (!idUsuario || !Number.isSafeInteger(Number(idUsuario)) ||
        !Number.isFinite(valor) || valor <= 0) {
      return ctx.reply(
        "❌ Formato incorreto.\n\nUse: /adicionarsaldo ID VALOR"
      );
    }

    const usuario = await atualizarUsuario(idUsuario, (dados) => {
      dados.saldo += valor;
    });

    await ctx.reply(
      "✅ SALDO DE DEMONSTRAÇÃO ATUALIZADO!\n\n" +
      `🆔 Usuário: ${idUsuario}\n` +
      `💰 Novo saldo: R$ ${usuario.saldo.toFixed(2).replace(".", ",")}`
    );
  });
  
  bot.command("help", async (ctx) => {
    await ctx.reply("Use /start para abrir o menu principal.");
  });
}
