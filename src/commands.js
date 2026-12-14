
import { InlineKeyboard } from "grammy";

export function registerCommands(bot) {
  const menu = new InlineKeyboard()
    .text("🛍️ Ver produtos", "produtos")
    .text("👤 Minha conta", "conta")
    .row()
    .text("💰 Adicionar saldo", "saldo")
    .row()
    .url("👑 Dono", "https://t.me/tropadoportuga171");

  bot.command("start", async (ctx) => {
    const imagem = "https://files.catbox.moe/elvg8q.jpg";

    const descricao =
      "👋 SEJA MUITO BEM-VINDO(A)!\n\n" +
      "🚀 Estamos felizes em receber você!\n\n" +
      "🛍️ Explore nosso catálogo de produtos digitais.\n\n" +
      "👤 Consulte sua conta e acompanhe seu saldo.\n\n" +
      "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
      "👇 Escolha uma opção abaixo para começar!\n\n" +
      imagem;

    await ctx.reply(descricao, {
      link_preview_options: {
        url: imagem,
        prefer_large_media: true,
        show_above_text: false
      },
      reply_markup: menu
    });
  });

  bot.callbackQuery("produtos", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "🛍️ CATÁLOGO\n\nNenhum produto cadastrado ainda."
    );
  });

  bot.callbackQuery("conta", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      `👤 MINHA CONTA\n\n🆔 ID: ${ctx.from.id}\n💰 Saldo: R$ 0,00\n⭐ Pontos: 0`
    );
  });

  bot.callbackQuery("saldo", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "💰 ADICIONAR SALDO\n\nPara consultar as opções de pagamento, fale com @tropadopor­tuga171."
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Use /start para abrir o menu principal."
    );
  });
}
