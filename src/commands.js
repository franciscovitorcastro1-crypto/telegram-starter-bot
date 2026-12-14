
import { InlineKeyboard } from "grammy";

export function registerCommands(bot) {
  const menu = new InlineKeyboard()
    .text("🛍️ Ver produtos", "produtos")
    .text("👤 Minha conta", "conta")
    .row()
    .text("💰 Adicionar saldo", "saldo")
    .url("👑 Dono", "https://t.me/tropadoportuga171");

  bot.command("start", async (ctx) => {
    const descricao =
      "💳 BEM-VINDO À BOLT STORE!\n\n" +
      "🚀 Seja bem-vindo à nossa plataforma!\n\n" +
      "🛍️ Explore nosso catálogo de produtos digitais.\n\n" +
      "👤 Consulte sua conta e acompanhe seu saldo.\n\n" +
      "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
      "👇 Escolha uma opção abaixo para começar!";

    await ctx.reply(descricao);

    await ctx.replyWithPhoto(
      "https://placehold.co/800x800/182333/ffffff.png?text=BOLT+STORE",
      {
        caption: "⚡ BOLT STORE BOT — Sua central de produtos digitais.",
        reply_markup: menu
      }
    );
  });

  bot.callbackQuery("produtos", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply("🛍️ CATÁLOGO\n\nNenhum produto cadastrado ainda.");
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
      "💰 ADICIONAR SALDO\n\nPara consultar as opções de pagamento, fale com @tropadoportuga171."
    );
  });

  bot.command("help", (ctx) => {
    return ctx.reply("Use /start para abrir o menu da Bolt Store.");
  });
}
