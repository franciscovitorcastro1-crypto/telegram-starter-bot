
import { InlineKeyboard } from "grammy";

export function registerCommands(bot) {
  const imagem = "https://files.catbox.moe/elvg8q.jpg";

  const menu = new InlineKeyboard()
    .text("💳 Comprar CC", "comprar_cc")
    .row()
    .text("👤 Minha conta", "conta")
    .text("💰 Adicionar saldo", "saldo")
    .row()
    .url("👑 Dono", "https://t.me/tropadoportuga171");

  bot.command("start", async (ctx) => {  
    
const descricao =
  "👋 SEJA MUITO BEM-VINDO(A)!\n\n" +
  "🚀 Estamos felizes em receber você!\n\n" +
  "🛍️ Explore nosso catálogo de produtos digitais.\n\n" +
  "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "🏦 CARTEIRA:\n\n" +
  `├ 🆔 ID: ${ctx.from.id}\n` +
  "├ 💰 Saldo: R$ 0,00\n" +
  "└ 💎 Pontos: 0\n\n" +
  "🔒 Resgate disponível a partir de 20 pontos.\n\n" +
  "━━━━━━━━━━━━━━━━━━\n\n" +
  "👇 Escolha uma opção abaixo para começar!";
    
    await ctx.reply(descricao, {
      link_preview_options: {
        url: imagem,
        prefer_large_media: true,
        show_above_text: false
      },
      reply_markup: menu
    });
  });

  bot.callbackQuery("comprar_cc", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "💳 CATÁLOGO DE DEMONSTRAÇÃO\n\nEsta área está em modo de teste. Nenhuma compra ou transação financeira é realizada."
    );
  });
  
bot.callbackQuery("conta", async (ctx) => {
  await ctx.answerCallbackQuery();

  const pontos = 0;
  const minimoResgate = 20;

  await ctx.reply(
    `👤 MINHA CONTA

🆔 ID: ${ctx.from.id}
💳 Carteira: Minha carteira
💰 Saldo: R$ 0,00
💎 Pontos: ${pontos}

${pontos >= minimoResgate
  ? "✅ Você já pode solicitar o resgate dos pontos!"
  : `🔒 Faltam ${minimoResgate - pontos} pontos para liberar o resgate.`}`
  );
});
  
  bot.callbackQuery("saldo", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "💰 ADICIONAR SALDO\n\nÁrea de demonstração. Consulte o responsável pelo projeto."
    );
  });

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Use /start para abrir o menu principal."
    );
  });
}
