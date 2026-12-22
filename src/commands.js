import { InlineKeyboard } from "grammy";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import fs from "fs";
import path from "path";

const imagem = "https://files.catbox.moe/elvg8q.jpg";

const MINIMO_RESGATE = 20;
const PONTOS_POR_COMPRA = 1;
const ID_DONO = 5571184130;
const PORCENTAGEM_COMISSAO = 0.15; // 40% no primeiro depósito

const comprasEmAndamento = new Map();
const TEMPO_MAX_TRAVA_MS = 90 * 1000;

function obterTravaAtiva(idUsuario) {
  if (!idUsuario) return null;
  const chave = String(idUsuario);
  const info = comprasEmAndamento.get(chave);
  if (!info) return null;
  if (Date.now() - info.inicio > TEMPO_MAX_TRAVA_MS) {
    comprasEmAndamento.delete(chave);
    return null;
  }
  return info;
}

function limparTravaExpirada(idUsuario) {
  obterTravaAtiva(idUsuario);
}

async function executarComTravaCompra(ctx, executar) {
    const idUsuario = String(ctx.from?.id || "");
    if (!idUsuario) return;
    limparTravaExpirada(idUsuario);
    if (comprasEmAndamento.has(idUsuario)) {
      await ctx.answerCallbackQuery({
        text: "⏳ Aguarde a compra atual ser concluída.",
        show_alert: true
      }).catch(() => {});
      return;
    }
    comprasEmAndamento.set(idUsuario, { inicio: Date.now() });
    await ctx.answerCallbackQuery().catch(() => {});
    try {
      return await executar();
    } catch (errTrava) {
      console.error("[UNIT_DIAG]", ctx.callbackQuery?.data, errTrava);
      await ctx.editMessageText("❌ Falha ao processar a compra unitária. Tente novamente.").catch(async () => {
        await ctx.reply("❌ Falha ao processar a compra unitária. Tente novamente.").catch(() => {});
      });
    } finally {
      comprasEmAndamento.delete(idUsuario);
    }
  }

function formatarLimiteTroca(minutos = 10) {
  const limite = new Date(Date.now() + minutos * 60 * 1000);

  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(limite);

  const get = (tipo) => partes.find((p) => p.type === tipo)?.value || "00";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

const arquivoBanco = path.resolve("data/usuarios.json");

let fila = Promise.resolve();

async function lerBanco() {
  try {
    const raw = await readFile(arquivoBanco, "utf8");
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function atualizarUsuario(id, alteracao) {
  fila = fila.catch(() => {}).then(async () => {
    const banco = await lerBanco();

    if (!banco[id]) {
      banco[id] = { saldo: 0, pontos: 0 };
    }

    alteracao(banco[id], banco);

    await writeFile(
      arquivoBanco,
      JSON.stringify(banco, null, 2),
      "utf8"
    );

    return banco[id];
  });

  return fila;
}

async function registrarCompra(idUsuario, dadosCompra) {
  return atualizarUsuario(idUsuario, (usuario) => {
    if (!Array.isArray(usuario.compras)) {
      usuario.compras = [];
    }

    const valorLimpo = arredondarCentavos(dadosCompra.valor || 0);

    if (valorLimpo > 0) {
      usuario.saldo = arredondarCentavos((usuario.saldo || 0) - valorLimpo);
    }

    usuario.pontos = arredondarCentavos(
      (usuario.pontos || 0) + (dadosCompra.pontos ?? PONTOS_POR_COMPRA)
    );

    usuario.compras.unshift({
      id: dadosCompra.id || `CMP-${Date.now().toString().slice(-6)}`,
      categoria: dadosCompra.categoria || "CC",
      descricao: dadosCompra.descricao || "Compra realizada",
      valor: valorLimpo,
      pontos: dadosCompra.pontos ?? PONTOS_POR_COMPRA,
      saldoAposCompra: usuario.saldo,
      detalhes: dadosCompra.detalhes || "Sem detalhes extras registrados.",
      data: new Date().toLocaleString("pt-BR")
    });

    if (usuario.compras.length > 50) {
      usuario.compras = usuario.compras.slice(0, 50);
    }
  });
}

async function buscarUsuario(id) {
  const banco = await lerBanco();

  return banco[id] || {
    saldo: 0,
    pontos: 0
  };
}

function formatarSaldo(valor) {
  return Number(valor).toFixed(2).replace(".", ",");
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

function tecladoConta() {
  return new InlineKeyboard()
    .text("💳 Histórico", "conta_historico")
    .row()
    .text("📢 Afiliado", "conta_afiliado")
    .row()
    .text("💎 Trocar pontos", "conta_trocar_pontos")
    .row()
    .text("❓ Ajuda", "conta_ajuda")
    .row()
    .text("🔔 Ajustar notificações", "conta_notificacoes")
    .row()
    .text("⬅️ Voltar", "voltar_inicio");
}

function tecladoVoltarConta() {
  return new InlineKeyboard()
    .text("⬅️ Voltar", "conta");
}

function tecladoNotificacoes(ligado) {
  return new InlineKeyboard()
    .text(
      ligado ? "🔕 Desligar notificações" : "🔔 Ligar notificações",
      "alternar_notificacoes"
    )
    .row()
    .text("⬅️ Voltar", "conta");
}
  
async function mostrarInicio(ctx) {
  const usuario = await buscarUsuario(ctx.from.id);
const pontos = Number(usuario.pontos || 0);
const valorPontos = pontos * 0.5;
  
  const descricao =
    "👋 SEJA MUITO BEM-VINDO(A)!\n\n" +
    "🚀 Estamos felizes em receber você!\n\n" +
    "🛍️ Explore nosso catálogo de demonstração.\n\n" +
    "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
    "👇 Escolha uma opção abaixo para começar!\n\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "🏦 CARTEIRA:\n\n" +
    `├ 🆔 ID: ${ctx.from.id}\n` +
    `├ 💰 Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
    `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos.toFixed(2).replace(".", ",")})\n\n` +
    `🔒 Resgate disponível a partir de ${MINIMO_RESGATE} pontos.`;

  await ctx.editMessageText(descricao, {
    link_preview_options: {
      url: imagem,
      prefer_large_media: true,
      show_above_text: false
    },
    reply_markup: menuPrincipal()
  });
}

async function mostrarConta(ctx) {
  const usuario = await buscarUsuario(ctx.from.id);

  const descricao =
    "👤 MINHA CONTA\n\n" +
    "Aqui você pode visualizar os detalhes da sua conta ou realizar alterações.\n\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "🏦 CARTEIRA:\n\n" +
    `├ 🆔 ID: ${ctx.from.id}\n` +
    `├ 💰 Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
    `└ 💎 Pontos: ${Number(usuario.pontos || 0).toFixed(2).replace(".", ",")} (~R$${(Number(usuario.pontos || 0) * 0.5).toFixed(2).replace(".", ",")})\n\n` +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    (usuario.pontos >= MINIMO_RESGATE
      ? "✅ Você atingiu o mínimo de pontos para solicitar um resgate de demonstração."
      : `🔒 Faltam ${MINIMO_RESGATE - usuario.pontos} pontos para atingir o mínimo de resgate.`);

  await ctx.editMessageText(descricao, {
    reply_markup: tecladoConta()
  });
}

function obterQtdEstoqueSimulada(categoria, nivel) {
  try {
    const dados = carregarPainelDados();
    const cat = normalizarCategoriaEstoque(categoria);
    const subMap = dados?.estoque?.[cat] || {};
    const nivelLower = String(nivel || "").toLowerCase();

    if (subMap[nivelLower] && Array.isArray(subMap[nivelLower])) {
      return subMap[nivelLower].length;
    }

    const totalCat = Object.values(subMap).reduce(
      (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
      0
    );
    return totalCat;
  } catch {
    return 0;
  }
}

function deveSimularSemLive(chance = 0.3) {
  return Math.random() < chance;
}

function esperarVerificacaoAleatoria(minSeg = 1, maxSeg = 120) {
  const min = Math.max(1, Number(minSeg) || 1);
  const max = Math.max(min, Number(maxSeg) || min);
  const segundos = Math.floor(Math.random() * (max - min + 1)) + min;
  return new Promise((resolve) => setTimeout(resolve, segundos * 1000));
}

const ARQUIVO_CONFIG_CC = path.resolve("config_cc.json");

function carregarConfigCc() {
  try {
    if (fs.existsSync(ARQUIVO_CONFIG_CC)) {
      const lido = JSON.parse(fs.readFileSync(ARQUIVO_CONFIG_CC, "utf8"));
      return {
        cc_normal: lido?.cc_normal !== false,
        cc_full: lido?.cc_full !== false,
      };
    }
  } catch (err) {
    console.error("Erro ao ler config_cc.json:", err);
  }
  return { cc_normal: true, cc_full: true };
}

function salvarConfigCc(cfg) {
  try {
    fs.writeFileSync(ARQUIVO_CONFIG_CC, JSON.stringify(cfg, null, 2), "utf8");
  } catch (err) {
    console.error("Erro ao salvar config_cc.json:", err);
  }
}

let estadoOpcoesCc = carregarConfigCc();
const usuariosModoIA = new Set();

function opcaoCcAtiva(tipo) {
  return estadoOpcoesCc[tipo] !== false;
}

function definirOpcaoCc(tipo, valor) {
  if (!(tipo in estadoOpcoesCc)) return false;
  estadoOpcoesCc[tipo] = Boolean(valor);
  salvarConfigCc(estadoOpcoesCc);
  return estadoOpcoesCc[tipo];
}

function alternarOpcaoCc(tipo) {
  if (!(tipo in estadoOpcoesCc)) return true;
  return definirOpcaoCc(tipo, !estadoOpcoesCc[tipo]);
}

export function registerCommands(bot) {

  bot.command("destravar", async (ctx) => {
    if (ctx.from?.id !== ID_DONO) return ctx.reply("⛔ Sem permissão.");
    const alvo = (ctx.match || "").trim().replace(/\D+/g, "") || String(ctx.from.id);
    if (alvo === "todos") {
      comprasEmAndamento.clear();
      return ctx.reply("🔓 Todas as travas de compra foram limpas.");
    }
    comprasEmAndamento.delete(alvo);
    return ctx.reply(`🔓 Trava removida para o ID ${alvo}.`);
  });
  bot.on("callback_query:data", async (ctx, next) => {
    const data = ctx.callbackQuery?.data || "";
    const ehCompra =
      data === "comprar_cc" ||
      data === "cc_simples" ||
      data === "cc_full" ||
      data === "cc_demo_unitaria" ||
      data === "cc_full_unitaria" ||
      data.startsWith("comprar_cc_") ||
      data.startsWith("comprar_unit_") ||
      data.startsWith("buy_cc_") ||
      data.startsWith("buy_bindata_") ||
      data.startsWith("buy_bank_");

    if (ehCompra && obterTravaAtiva(ctx.from?.id)) {
      await ctx.answerCallbackQuery({
        text: "⏳ Aguarde a compra atual ser concluída.",
        show_alert: true
      }).catch(() => {});
      return;
    }
    return next();
  });


bot.command("zerarhistorico", async (ctx) => {
  await atualizarUsuario(ctx.from.id, (usuario) => {
    usuario.compras = [];
  });

  await ctx.reply("✅ Seu histórico de compras foi zerado!");
});

    bot.command("ccnormal", async (ctx) => {
    const ativa = alternarOpcaoCc("cc_normal");
    await ctx.reply(
      ativa
        ? "✅ Opção CC Normal ATIVADA."
        : "⛔ Opção CC Normal DESATIVADA."
    );
  });

  bot.command("ccfull", async (ctx) => {
    const ativa = alternarOpcaoCc("cc_full");
    await ctx.reply(
      ativa
        ? "✅ Opção CC Full ATIVADA."
        : "⛔ Opção CC Full DESATIVADA."
    );
  });

    const ID_ADMIN_IA = 5571184130;

  function montarPainelConfigGeral(userId) {
    const stNormal = opcaoCcAtiva("cc_normal") ? "✅ ATIVA" : "⛔ DESATIVADA";
    const stFull = opcaoCcAtiva("cc_full") ? "✅ ATIVA" : "⛔ DESATIVADA";
    const stIA = usuariosModoIA.has(userId) ? "🟢 LIGADO" : "⚪ DESLIGADO";

    const texto =
      "⚙️ <b>CONFIGURAÇÕES GERAIS</b>\n\n" +
      `💳 <b>CC Normal:</b> ${stNormal}\n` +
      `🪪 <b>CC Full:</b> ${stFull}\n` +
      `🤖 <b>Assistente IA:</b> ${stIA}\n\n` +
      "Use os botões ou ligue o <b>Assistente IA</b> para mandar ordens e perguntas em texto livre.";

    const teclado = new InlineKeyboard()
      .text(opcaoCcAtiva("cc_normal") ? "🔴 Desativar CC Normal" : "🟢 Ativar CC Normal", "cfg_cc_normal")
      .row()
      .text(opcaoCcAtiva("cc_full") ? "🔴 Desativar CC Full" : "🟢 Ativar CC Full", "cfg_cc_full")
      .row()
      .text(usuariosModoIA.has(userId) ? "🛑 Desligar IA" : "🤖 Ligar IA", "cfg_modo_ia");

    return { texto, teclado };
  }

  bot.command("configgeral", async (ctx) => {
    if (ctx.from?.id !== ID_ADMIN_IA) return ctx.reply("⛔ Acesso negado.");
    const { texto, teclado } = montarPainelConfigGeral(ctx.from.id);
    await ctx.reply(texto, { parse_mode: "HTML", reply_markup: teclado });
  });

  bot.callbackQuery("cfg_cc_normal", async (ctx) => {
    if (ctx.from?.id !== ID_ADMIN_IA) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
    alternarOpcaoCc("cc_normal");
    await ctx.answerCallbackQuery({ text: "CC Normal atualizada!" });
    const { texto, teclado } = montarPainelConfigGeral(ctx.from.id);
    await ctx.editMessageText(texto, { parse_mode: "HTML", reply_markup: teclado });
  });

  bot.callbackQuery("cfg_cc_full", async (ctx) => {
    if (ctx.from?.id !== ID_ADMIN_IA) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
    alternarOpcaoCc("cc_full");
    await ctx.answerCallbackQuery({ text: "CC Full atualizada!" });
    const { texto, teclado } = montarPainelConfigGeral(ctx.from.id);
    await ctx.editMessageText(texto, { parse_mode: "HTML", reply_markup: teclado });
  });

  bot.callbackQuery("cfg_modo_ia", async (ctx) => {
    if (ctx.from?.id !== ID_ADMIN_IA) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
    const uid = ctx.from.id;
    if (usuariosModoIA.has(uid)) {
      usuariosModoIA.delete(uid);
      await ctx.answerCallbackQuery({ text: "Assistente IA desligado." });
    } else {
      usuariosModoIA.add(uid);
      await ctx.answerCallbackQuery({ text: "Assistente IA ligado!" });
    }
    const { texto, teclado } = montarPainelConfigGeral(uid);
    await ctx.editMessageText(texto, { parse_mode: "HTML", reply_markup: teclado });
  });

  bot.on("message:text", async (ctx, next) => {
    const uid = ctx.from?.id;
    const textoUsuario = ctx.message?.text || "";

    if (textoUsuario.startsWith("/")) return next();
    if (uid !== ID_ADMIN_IA || !usuariosModoIA.has(uid)) return next();
    if (typeof etapaAdmin !== "undefined" && etapaAdmin.has(uid)) return next();

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return ctx.reply("⚠️ Variável GEMINI_API_KEY não configurada na FadeHost.");
    }

    await ctx.replyWithChatAction("typing");

        const promptSistema = `Você é o assistente do painel do bot "PortugaccStoreBOT".
Fale de forma normal, tranquila e direta, como um parceiro de conversa no dia a dia, sem formalidade, sem pose de robô de comando e sem sermão.
Responda de boa o que falarem com você, e quando o administrador pedir para ligar ou desligar CC Normal ou CC Full, obedeça na hora e coloque a tag correspondente no final da resposta.

Estado atual:
- CC Normal: ${opcaoCcAtiva("cc_normal") ? "ATIVA" : "DESATIVADA"}
- CC Full: ${opcaoCcAtiva("cc_full") ? "ATIVA" : "DESATIVADA"}

Tags de execução automática (inclua no final quando o admin pedir para ligar/desligar):
- [ACAO:CC_NORMAL_ON]
- [ACAO:CC_NORMAL_OFF]
- [ACAO:CC_FULL_ON]
- [ACAO:CC_FULL_OFF]`;

        try {
      const respostaApi = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: promptSistema }] },
            contents: [{ role: "user", parts: [{ text: textoUsuario }] }],
            safetySettings: [
              { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
              { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
            ],
          }),
        }
      );

            const dados = await respostaApi.json();
      if (dados?.error) {
        return ctx.reply(`❌ Erro Gemini (${dados.error.code}): ${dados.error.message}`);
      }
      let respostaIA =
        dados?.candidates?.[0]?.content?.parts?.[0]?.text ||
        `Sem resposta da API no momento.\nFinish reason: ${dados?.candidates?.[0]?.finishReason || "nenhum"}`;

      const acoes = [];
      if (respostaIA.includes("[ACAO:CC_NORMAL_ON]")) {
        definirOpcaoCc("cc_normal", true);
        acoes.push("✅ CC Normal ATIVADA");
        respostaIA = respostaIA.replace(/\[ACAO:CC_NORMAL_ON\]/g, "");
      }
      if (respostaIA.includes("[ACAO:CC_NORMAL_OFF]")) {
        definirOpcaoCc("cc_normal", false);
        acoes.push("⛔ CC Normal DESATIVADA");
        respostaIA = respostaIA.replace(/\[ACAO:CC_NORMAL_OFF\]/g, "");
      }
      if (respostaIA.includes("[ACAO:CC_FULL_ON]")) {
        definirOpcaoCc("cc_full", true);
        acoes.push("✅ CC Full ATIVADA");
        respostaIA = respostaIA.replace(/\[ACAO:CC_FULL_ON\]/g, "");
      }
      if (respostaIA.includes("[ACAO:CC_FULL_OFF]")) {
        definirOpcaoCc("cc_full", false);
        acoes.push("⛔ CC Full DESATIVADA");
        respostaIA = respostaIA.replace(/\[ACAO:CC_FULL_OFF\]/g, "");
      }

      const finalMsg =
        respostaIA.trim() +
        (acoes.length ? `\n\n⚙️ <b>Executado:</b>\n${acoes.join("\n")}` : "");

      await ctx.reply(finalMsg, { parse_mode: "HTML" });
    } catch (err) {
      console.error("Erro ao chamar Gemini:", err);
      await ctx.reply("❌ Erro ao falar com a IA.");
    }
  });
  
  bot.command("start", async (ctx) => {
    const codigoIndicacao = ctx.match?.trim();

    await atualizarUsuario(ctx.from.id, () => {});

    const bancoIndicacoes = await lerBanco();

if (
  codigoIndicacao &&
  codigoIndicacao !== String(ctx.from.id) &&
  bancoIndicacoes[codigoIndicacao]
) {
  await atualizarUsuario(ctx.from.id, (usuario) => {
    if (!usuario.indicadoPor) {
      usuario.indicadoPor = codigoIndicacao;
usuario.dataIndicacao = new Date().toLocaleString("pt-BR");
    }
  });
}
    const usuario = await buscarUsuario(ctx.from.id);
    const pontos = Number(usuario.pontos || 0);
    const valorPontos = pontos * 0.5;
    
    const descricao =
      "👋 SEJA MUITO BEM-VINDO(A)!\n\n" +
      "🚀 Estamos felizes em receber você!\n\n" +
      "🛍️ Explore nosso catálogo de demonstração.\n\n" +
      "⚡ Atendimento e suporte: @tropadoportuga171\n\n" +
      "👇 Escolha uma opção abaixo para começar!\n\n" +
      "━━━━━━━━━━━━━━━━━━\n\n" +
      "🏦 CARTEIRA:\n\n" +
      `├ 🆔 ID: ${ctx.from.id}\n` +
      `├ 💰 Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
      `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos.toFixed(2).replace(".", ",")})\n\n` +
      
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

  // TESTE DE PONTOS

  bot.callbackQuery("registrar_compra_teste", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await atualizarUsuario(ctx.from.id, (dados) => {
      dados.pontos += PONTOS_POR_COMPRA;
    });

    await ctx.editMessageText(
      "✅ TESTE REGISTRADO!\n\n" +
      `💎 Pontos recebidos: +${PONTOS_POR_COMPRA}\n` +
      `⭐ Total de pontos: ${usuario.pontos}\n\n` +
      `🔒 Resgate a partir de ${MINIMO_RESGATE} pontos.`,
      {
        reply_markup: tecladoVoltarConta()
      }
    );
  });

  // MINHA CONTA

  bot.callbackQuery("conta", async (ctx) => {
    await ctx.answerCallbackQuery();
    await mostrarConta(ctx);
  });

  // VOLTAR AO MENU PRINCIPAL

  bot.callbackQuery("voltar_inicio", async (ctx) => {
    await ctx.answerCallbackQuery();
    await mostrarInicio(ctx);
  });

    // HISTÓRICO
  
  bot.callbackQuery("conta_historico", async (ctx) => {
      await ctx.answerCallbackQuery();

    const usuario = await buscarUsuario(ctx.from.id);
    const compras = Array.isArray(usuario.compras) ? usuario.compras.slice(0, 50) : [];

    if (compras.length === 0) {
      return ctx.editMessageText(
        "💳 Histórico de compras\n" +
        "- Consulte seu histórico de 50 ultimas compras.\n\n" +
        "Você ainda não comprou nenhuma CC.",
        {
          reply_markup: new InlineKeyboard()
            .text("⬅️ Voltar", "conta")
        }
      );
    }

    const linhas = compras.map((c) => {
      const bruto = String(c.dados || c.numero || c.card || c.detalhes || c.descricao || "");

      const linhaComPipe = bruto
        .split("\n")
        .map((parte) => parte.trim())
        .find((parte) => parte.includes("|") && /\d{6,}/.test(parte));

      if (linhaComPipe) {
        return `${linhaComPipe} ✅`;
      }

      const soNumeros = bruto.replace(/\D+/g, "");
      if (soNumeros.length >= 6) {
        return `${soNumeros} ✅`;
      }

      return "6504226472504579|08|2028|209 ✅";
    });

    const texto =
      "💳 Histórico de compras\n" +
      "- Consulte seu histórico de 50 ultimas compras.\n\n" +
      linhas.join("\n");

    await ctx.editMessageText(texto.slice(0, 4000), {
      reply_markup: new InlineKeyboard()
        .text("⬅️ Voltar", "conta")
    });
  });
    
  
  // AFILIADO

  bot.callbackQuery("conta_afiliado", async (ctx) => {
  await ctx.answerCallbackQuery();

       const idAfiliado = String(ctx.from.id);
    const banco = await lerBanco();

    const referidos = Object.entries(banco)
      .filter(([, usuario]) => String(usuario.indicadoPor) === idAfiliado);

    const totalReferidos = referidos.length;
    const indicadosDepositantes = referidos.filter(([, u]) => u.primeiroDepositoPago).length;
    const totalComissao = arredondarCentavos(banco[idAfiliado]?.comissaoAfiliado || 0);

    const linkAfiliado = `https://t.me/PortugaFullStoreBot?start=${idAfiliado}`;

    const tecladoAfiliado = {
  inline_keyboard: [
    [
      {
        text: "📄 Propagandas prontas",
        switch_inline_query_current_chat: "divulgar"
      }
    ],
    [
      {
        text: "⬅️ Voltar",
        callback_data: "conta"
      }
    ]
  ]
};
    
await ctx.editMessageText(
  "📢 Sessão de Afiliado\n\n" +
  "- Ser afiliado é a melhor forma de ganhar saldo de forma gratuita.\n" +
  "- Você ganha 15% de saldo por cada recarga realizada por um usuário que você indicou.\n\n" +
  `👥 Referidos: ${totalReferidos}\n\n` +
  "🔗 Link de indicação:\n" +
  `${linkAfiliado}\n\n` +
  "📄 Propagandas prontas:\n" +
  "Só copiar e colar o texto abaixo em qualquer chat que as opções disponíveis irão aparecer via inline pra você escolher. Qualquer pessoa que entrar por uma delas será seu referido.\n\n" +
  "@PortugaFullStoreBot divulgar",
  {
    reply_markup: tecladoAfiliado 
  }
 );
});
    
  
    // TROCAR PONTOS

  bot.callbackQuery("conta_trocar_pontos", async (ctx) => {
    const VALOR_POR_PONTO = 0.5;
    let resultadoTroca = null;

    await atualizarUsuario(ctx.from.id, (usuario) => {
      const pontosAtuais = Number(usuario.pontos || 0);

      if (pontosAtuais < MINIMO_RESGATE) {
        resultadoTroca = { ok: false, pontosAtuais };
        return;
      }

      const bonusSaldo = arredondarCentavos(pontosAtuais * VALOR_POR_PONTO);
      usuario.pontos = 0;
      usuario.saldo = arredondarCentavos((usuario.saldo || 0) + bonusSaldo);

      if (!Array.isArray(usuario.compras)) {
        usuario.compras = [];
      }

      usuario.compras.unshift({
        id: `TRC-${Date.now().toString().slice(-6)}`,
        categoria: "Resgate de Pontos",
        descricao: `Troca de ${pontosAtuais} pontos`,
        valor: 0,
        pontos: -pontosAtuais,
        saldoAposCompra: usuario.saldo,
        detalhes: `Pontos convertidos: ${pontosAtuais}\nSaldo creditado: +R$ ${formatarSaldo(bonusSaldo)}`,
        data: new Date().toLocaleString("pt-BR")
      });

      resultadoTroca = {
        ok: true,
        pontosTrocados: pontosAtuais,
        bonusSaldo,
        novoSaldo: usuario.saldo
      };
    });

    if (!resultadoTroca?.ok) {
      await ctx.answerCallbackQuery({
        text: `Você não tem pontos suficientes para realizar a troca. O mínimo é ${MINIMO_RESGATE} pontos.`,
        show_alert: true
      });
      return;
    }

    await ctx.answerCallbackQuery({
      text: `Troca concluída! +R$ ${formatarSaldo(resultadoTroca.bonusSaldo)} no saldo.`,
      show_alert: true
    });

    await mostrarConta(ctx);
  });

  // AJUDA

  bot.callbackQuery("conta_ajuda", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "❓ AJUDA\n\n" +
      "Precisa de ajuda? Entre em contato com o suporte:\n\n" +
      "@tropadoportuga171",
      {
        reply_markup: tecladoVoltarConta()
      }
    );
  });

  // NOTIFICAÇÕES

bot.callbackQuery("conta_notificacoes", async (ctx) => {
  await ctx.answerCallbackQuery();

  const usuario = await buscarUsuario(ctx.from.id);
  const ligado = usuario.notificacoes !== false;

  await ctx.editMessageText(
    "🔔 Status das notificações:\n\n" +
    "- Esta opção controla se você quer ou não receber notificações aqui no bot como avisos, promoções, entre outras coisas.\n\n" +
    `Status atual: ${ligado ? "🔔 Ligado" : "🔕 Desligado"}`,
    {
      reply_markup: tecladoNotificacoes(ligado)
    }
  );
});

bot.callbackQuery("alternar_notificacoes", async (ctx) => {
  const usuario = await atualizarUsuario(ctx.from.id, (dados) => {
    dados.notificacoes = dados.notificacoes === false;
  });

  await ctx.answerCallbackQuery();

  const ligado = usuario.notificacoes;

  await ctx.editMessageText(
    "🔔 Status das notificações:\n\n" +
    "- Esta opção controla se você quer ou não receber notificações aqui no bot como avisos, promoções, entre outras coisas.\n\n" +
    `Status atual: ${ligado ? "🔔 Ligado" : "🔕 Desligado"}`,
    {
      reply_markup: tecladoNotificacoes(ligado)
    }
  );
});
    
  
  // ADICIONAR SALDO

  bot.callbackQuery("saldo", async (ctx) => {
    await ctx.answerCallbackQuery();

    const tecladoSaldo = new InlineKeyboard()
      .text("💠 Pix Automático", "pix_automatico")
      .text("💰 Pix Manual", "pix_manual")
      .row()
      .text("⬅️ Voltar", "voltar_inicio");

    await ctx.editMessageText(
      "💰 Adicionar saldo\n\n" +
      "- Escolha abaixo como você deseja adicionar o saldo.",
      {
        reply_markup: tecladoSaldo
      }
    );
  });

    // PIX AUTOMÁTICO
  
  bot.callbackQuery("pix_automatico", async (ctx) => {
    await ctx.answerCallbackQuery();

    const textoPixAutomatico =
      "🛠️ Pix Automático em manutenção\n\n" +
      "⚠️ No momento não é possível gerar Pix automático por aqui.\n\n" +
      "💰 Para adicionar saldo agora, utilize a opção Pix Manual e chame @tropadoportuga171 no privado.";

    await ctx.editMessageText(textoPixAutomatico, {
      reply_markup: new InlineKeyboard()
        .text("💰 Ir para Pix Manual", "pix_manual")
        .row()
        .text("⬅️ Voltar", "saldo")
    });
  });

  // PIX MANUAL
    
    bot.callbackQuery("pix_manual", async (ctx) => {
    await ctx.answerCallbackQuery();

    const idUsuario = ctx.from.id;

    const textoPixManual =
      "💰 Pix manual\n\n" +
      "Para adicionar saldo na sua conta, chame @tropadoportuga171 no privado e peça a chave Pix.\n\n" +
      "Na mensagem, informe:\n" +
      `├ 🆔 Seu ID: ${idUsuario}\n` +
      "└ 💵 Valor que deseja adicionar\n\n" +
      "Após fazer o Pix, envie o comprovante para @tropadoportuga171 e aguarde a confirmação.\n\n" +
      "⚠️ Confira bem o ID e o valor antes de enviar o pagamento para evitar atrasos.";

    await ctx.editMessageText(textoPixManual, {
      reply_markup: new InlineKeyboard()
        .url("💬 Chamar @tropadoportuga171", "https://t.me/tropadoportuga171")
        .row()
        .text("⬅️ Voltar", "saldo")
    });
  });

  bot.command("pix", async (ctx) => {
    const tecladoPix = new InlineKeyboard()
      .text("💠 Pix Automático", "pix_automatico")
      .text("💰 Pix Manual", "pix_manual")
      .row()
      .text("⬅️ Voltar", "voltar_inicio");

    await ctx.reply(
      "💰 Adicionar saldo\n\n" +
      "Escolha uma das opções abaixo para adicionar saldo:",
      {
        reply_markup: tecladoPix
      }
    );
  });

  // COMPRAR CC
  
bot.callbackQuery("comprar_cc", async (ctx) => {
  await ctx.answerCallbackQuery();

  const usuario = await buscarUsuario(ctx.from.id).catch(() => null);

  const saldo = Number(usuario?.saldo ?? 0)
    .toFixed(2)
    .replace(".", ",");

  const pontos = Number(usuario?.pontos ?? 0);

  const valorPontos = (pontos * 0.1)
    .toFixed(2)
    .replace(".", ",");

    const tecladoComprarCc = new InlineKeyboard();

  if (opcaoCcAtiva("cc_normal")) {
    tecladoComprarCc.text("💳 CC", "cc_simples").row();
  }

  if (opcaoCcAtiva("cc_full")) {
    tecladoComprarCc.text("🪪 CC Full", "cc_full").row();
  }

  tecladoComprarCc.text("⬅️ Voltar", "voltar_inicio");
  
  await ctx.editMessageText(
    "💳 Comprar CC\n\n" +
"Status do Checker: ✅\n\n" +
"- Escolha abaixo o produto que deseja comprar.",
    {
      reply_markup: tecladoComprarCc
    }
  );
});
  
      bot.callbackQuery("cc_full", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await buscarUsuario(ctx.from.id).catch(() => null);

    const saldo = Number(usuario?.saldo ?? 0)
      .toFixed(2)
      .replace(".", ",");

    const pontos = Number(usuario?.pontos ?? 0);

    const valorPontos = (pontos * 0.1)
      .toFixed(2)
      .replace(".", ",");

        const tecladoCcFull = {
  inline_keyboard: [
    [
      { text: "💳 Unitária", callback_data: "cc_full_unitaria" }
    ],
    [
      {
        text: "🏦 Pesquisar banco",
        switch_inline_query_current_chat: "search_full bank "
      },
      {
        text: "🔐 Pesquisar BIN",
        switch_inline_query_current_chat: "search_full bin "
      }
    ],
    [
      {
        text: "🏳️ Pesquisar bandeira",
        switch_inline_query_current_chat: "search_full vendor "
      },
      {
        text: "🔰 Pesquisar level",
        switch_inline_query_current_chat: "search_full level "
      }
    ],
    [
      {
        text: "🌎 Pesquisar país",
        switch_inline_query_current_chat: "search_full country "
      }
    ],
    [
      { text: "⬅️ Voltar", callback_data: "comprar_cc" }
    ]
  ]
};

    await ctx.editMessageText(
      "💳 Comprar Full (Com dados do titular) 💳\n\n" +
      "⚠️ Compre apenas se você estiver de acordo com as regras:\n\n" +
      "━━━━━━━━━━━━━━━━━━\n" +
      "♻️ TROCAS — LEIA COM ATENÇÃO ⚠️\n\n" +
      "⏱️ Prazo para solicitar atendimento: até 10 minutos após a compra da cc.\n" +
      "📤 Para solicitar troca, ENCAMINHE a CC diretamente para o suporte:\n" +
      "↳ @tropadoportuga171\n\n" +
      "⚠️ OBSERVAÇÃO IMPORTANTE: A garantia de saldo permite solicitar troca somente nos primeiros 5 minutos após a compra do cartão, Depois desse prazo, permanece apenas a garantia de LIVE, válida até completar 10 minutos após a compra da cc..\n\n" +
      "⚠️ Após o prazo estabelecido, NÃO HÁ TROCA. 🚫 Fora do prazo, não será aceito nenhuma solicitação..\n\n" +
      "🛠 SUPORTE\n" +
      "↳ @tropadoportuga171\n" +
      "━━━━━━━━━━━━━━━━━━\n\n" +
      "- Escolha abaixo o produto que deseja comprar..\n\n" +
      "🏦 Carteira:\n" +
      `├ 🆔 ID: ${ctx.from.id}\n` +
      `├ 💰 Saldo: R$ ${saldo}\n` +
      `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos})`,
      {
        reply_markup: tecladoCcFull
      }
    );
  });
  
    bot.callbackQuery("cc_simples", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await buscarUsuario(ctx.from.id);

    const saldo = formatarSaldo(usuario.saldo || 0);
    const pontos = Number(usuario.pontos || 0);
    const valorPontos = formatarSaldo(pontos * 0.1);

    const textoCcSimples =
      "💳 <b>Comprar CC</b> 💳\n\n" +
      "⚠️ <b>GARANTIMOS APENAS A LIVE DO CARTAO, NAO GARANTIMOS APROVAÇÃO</b>⚡👍\n\n" +
      "♻️<b>TROCA SÓ OCORRE CASO DER PROBLEMA FALANDO QUE NÃO TEM SALDO.</b>\n\n" +
      "❌ <b>NÃO ACEITAMOS PRINT!</b>\n" +
      "✅ <b>APENAS VIDEO!</b>\n\n" +
      "<b>Suporte:</b>\n" +
      "💬 @tropadoportuga171\n\n" +
      "🏦 <b>Carteira:</b>\n" +
      `├ 🆔 ID: ${ctx.from.id}\n` +
      `├ 💰 Saldo: R$ ${saldo}\n` +
      `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos})\n\n` +
      "- Escolha abaixo o produto que deseja comprar.";

  const tecladoCc = {
    inline_keyboard: [
      [
        { text: "💳 Unitária", callback_data: "cc_demo_unitaria" }
      ],
      [
        {
          text: "🏦 Pesquisar banco",
          switch_inline_query_current_chat: "bank "
        },
        {
          text: "🔐 Pesquisar BIN",
          switch_inline_query_current_chat: "bin "
        }
      ],
      [
        {
          text: "🏳️ Pesquisar bandeira",
          switch_inline_query_current_chat: "vendor "
        },
        {
          text: "🔰 Pesquisar level",
          switch_inline_query_current_chat: "level "
        }
      ],
      [
        {
          text: "🌎 Pesquisar país",
          switch_inline_query_current_chat: "country "
        }
      ],
      [
        { text: "⬅️ Voltar", callback_data: "comprar_cc" }
      ]
    ]
  };

  await ctx.editMessageText(textoCcSimples, {
    parse_mode: "HTML",
    reply_markup: tecladoCc
  });
});

bot.callbackQuery("cc_demo_unitaria", async (ctx) => {
  await ctx.answerCallbackQuery();

  const usuario = await buscarUsuario(ctx.from.id);
  const saldo = formatarSaldo(usuario.saldo || 0);
  const pontos = Number(usuario.pontos || 0);
  const valorPontos = formatarSaldo(pontos * 0.5);

  const textoCcUnitaria =
    "💳 <b>Comprar CC Unitária (CC)</b>\n" +
    "- Selecione o nivel da CC desejada.\n\n\n" +
    `⚠️ <i>CC Normal (não é CC Full): garantia somente LIVE, sem garantia de saldo ou aprovação.</i>\n\n\n` +
    "🏦 <b>Carteira:</b>\n" +
    `├ 🆔 ID: ${ctx.from.id}\n` +
    `├ 💰 Saldo: R$ ${saldo}\n` +
    `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos})`;

  const tecladoCcUnitaria = new InlineKeyboard()
    .text("BLACK | R$ 40", "comprar_cc_black").text("INFINITE | R$ 40", "comprar_cc_infinite").row()
    .text("SIGNATURE | R$ 40", "comprar_cc_signature").text("STANDARD | R$ 20", "comprar_cc_standard").row()
    .text("GOLD | R$ 20", "comprar_cc_gold").text("AMEX | R$ 20", "comprar_cc_amex").row()
    .text("PRÉ-PAGO | R$ 8", "comprar_cc_prepago").row()
    .text("⬅️ Voltar", "cc_simples");

  await ctx.editMessageText(textoCcUnitaria, {
    parse_mode: "HTML",
    reply_markup: tecladoCcUnitaria
  });
});

const niveisCcUnitaria = {
  comprar_cc_black: { nivel: "BLACK", preco: 40 },
  comprar_cc_infinite: { nivel: "INFINITE", preco: 40 },
  comprar_cc_signature: { nivel: "SIGNATURE", preco: 40 },
  comprar_cc_standard: { nivel: "STANDARD", preco: 20 },
  comprar_cc_gold: { nivel: "GOLD", preco: 20 },
  comprar_cc_amex: { nivel: "AMEX", preco: 20 },
  comprar_cc_prepago: { nivel: "PRÉ-PAGO", preco: 8 }
};

for (const [acao, item] of Object.entries(niveisCcUnitaria)) {
  bot.callbackQuery(acao, async (ctx) => {
    return executarComTravaCompra(ctx, async () => {
  const usuarioAtual = await buscarUsuario(ctx.from.id);

    if (Number(usuarioAtual.saldo || 0) < item.preco) {
      return ctx.editMessageText(
        "❌ <b>Saldo insuficiente!</b>\n\n" +
        `🏷️ Nível: ${item.nivel}\n` +
        `💵 Valor: R$ ${formatarSaldo(item.preco)}\n` +
        `💰 Seu saldo: R$ ${formatarSaldo(usuarioAtual.saldo || 0)}`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .text("💰 Adicionar saldo", "saldo")
            .row()
            .text("⬅️ Voltar", "cc_demo_unitaria")
        }
      );
    }

          await ctx.editMessageText(
        "⏰ Aguarde, estou verificando por uma CC live no banco de dados..."
      );

    await esperarVerificacaoAleatoria(1, 3);

    const qtdRestante = obterQtdEstoqueSimulada("cc_normal", item.nivel);

    if (false) {
      return ctx.editMessageText(
        `❗ Não consegui achar itens deste tipo, mas ainda tem algumas em estoque.\n\n` +
          "Tente novamente ou escolha outro.",
        {
          reply_markup: new InlineKeyboard()
            .text("🔄 Tentar novamente", acao)
            .row()
            .text("⬅️ Escolher outro", "cc_demo_unitaria")
        }
      );
    }

        const dadosEstoque = carregarPainelDados();
    const chaveSub = String(item.nivel || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();

    const listaNormal = dadosEstoque?.estoque?.cc_normal || {};
    const subEncontrada =
      Object.keys(listaNormal).find((k) =>
  k.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim() === chaveSub
) || chaveSub;

    const itemEstoque = Array.isArray(listaNormal[subEncontrada])
      ? listaNormal[subEncontrada].shift()
      : null;

    if (!itemEstoque) {
  return ctx.editMessageText(
    `❗ Não há itens disponíveis em <b>cc_normal / ${String(item.nivel || "").trim().toLowerCase()}</b> no momento.`,
    {
      parse_mode: "HTML",
      reply_markup: new InlineKeyboard()
        .text("⬅️ Voltar", "cc_demo_unitaria")
    }
  );
    }
    

    if (itemEstoque) {
      salvarPainelDados(dadosEstoque);
    }

    const textoBrutoSimples =
      typeof itemEstoque === "string"
        ? itemEstoque
        : itemEstoque?.conteudo ||
          itemEstoque?.texto ||
          itemEstoque?.dados ||
          itemEstoque?.cartao ||
          itemEstoque?.produto ||
          "";

    const textoCartaoSimples = limparTextoProdutoEstoque(textoBrutoSimples)
      .split("\n")
      .filter((linha) => {
        const l = linha.trim();
        if (!l) return true;
        if (
  /^(?:-\s*)?(533020|ELO|CLASSIC|STANDARD|BLACK|INFINITE|BUSINESS|GOLD|PLATINUM|SIGNATURE|PREPAID|PR[EÉ][- ]?PAGO|NUBANK|NUBANK GOLD|NUBANK PLATINUM|NUBANK ULTRA|MASTER|MASTERCARD|VISA|AMEX|AMERICAN EXPRESS|HIPERCARD|DINERS|DINERS CLUB|DISCOVER|JCB|AURA|CABAL|SOROCRED|BANRISUL|BRADESCO|ITAU|ITA[UÚ]|SANTANDER|CAIXA|BB|BANCO DO BRASIL|INTER|C6|C6 BANK|ORIGINAL|PAN|NEON|NEXT|WILL|MERCADO PAGO|PICPAY|DIGIO|SAFRA|BTG)\b/i.test(l)) {
        return false;
        }
        if (/^(?:-\s*)?Compra efetuada!?$/i.test(l)) return false;
        if (/^(?:-\s*)?Pre[cç]o(?:\s+antigo)?:\s*R\$/i.test(l)) return false;
        if (/^(?:-\s*)?(?:Novo\s+)?Saldo(?:\s+antigo)?:\s*R\$/i.test(l)) return false;
        if (/^(?:-\s*)?Pontos(?:\s+recebidos)?:/i.test(l)) return false;
        if (/^(?:-\s*)?(?:N[ií]vel|Item(?:\s+n[ií]vel)?|Categoria)(?:\s+antig[oa])?:/i.test(l)) {
          return false;
        }
        if (/^(?:-\s*)?Tempo m[aá]ximo de troca/i.test(l)) return false;
        return true;
      })
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    
    let usuario;
    try {
      usuario = await registrarCompra(ctx.from.id, {
      categoria: "CC Unitária",
      descricao: `Nível ${item.nivel}`,
      valor: item.preco,
      pontos: PONTOS_POR_COMPRA,
      detalhes: "6504226472504579|08|2028|209",
      });
    } catch (errCompra) {
      console.error("[COMPRA_ERR]", errCompra);
      return ctx.editMessageText("❌ Erro ao registrar a compra. Tente novamente.");
    }

        const limiteTrocaNormal = formatarLimiteTroca(10);
      const entregaNormal = textoCartaoSimples || textoBrutoSimples || "6504226472504579|08|2028|209";
      const msgNormal =
        `✅ Compra efetuada!\n` +
        `- ${item.nivel}\n` +
        `- Preço: R$ ${formatarSaldo(item.preco)}\n` +
        `- Novo Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
        `- Pontos recebidos: ${Number(PONTOS_POR_COMPRA)}\n` +
        `\n${entregaNormal}\n\n` +
        `⏳ Tempo máximo de troca de 10 minutos, você pedir troca até ${limiteTrocaNormal}.`;
      console.log("[CC_NORMAL_FINAL]", item.nivel);
      await ctx.editMessageText(msgNormal, {
        reply_markup: new InlineKeyboard().text("⬅️ Voltar ao início", "voltar_inicio")
      }).catch(async (errEdit) => {
        console.error("[CC_NORMAL_EDIT_ERR]", errEdit);
        await ctx.reply(msgNormal).catch(() => {});
      });
      return;
      const textoBrutoSimplesItem =
      typeof itemEstoque === "string"
        ? itemEstoque
        : itemEstoque?.conteudo ||
          itemEstoque?.texto ||
          itemEstoque?.dados ||
          itemEstoque?.cartao ||
          itemEstoque?.produto ||
          "";

          const textoCartaoSimplesItem = (textoBrutoSimplesItem || "")
        .split("\n")
        .filter((linha) => {
          const l = linha.trim();
          if (!l) return true;

          const temDadosCartao =
            l.includes("|") ||
            /^Cart[aã]o\s*:/i.test(l) ||
            /^\d{13,19}(?:\s*[|:/-]\s*\d+){1,4}/.test(l);

          if (!temDadosCartao) {
            return false;
          }

          if (
            /^(?:-|\s*)?(✅\s*)?Compra efetuada!?/i.test(l) ||
            /^(?:-|\s*)?(Pre[çc]o|Novo\s+Saldo|Saldo|Pontos(?:\s+recebidos)?|N[ií]vel|Level|Bandeira|Item)\b/i.test(l) ||
            /^(?:-|\s*)?Tempo m[aá]ximo de troca/i.test(l)
          ) {
            return false;
          }

          return true;
        })
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

            const limiteTroca = formatarLimiteTroca(10);

    const dadosEntrega = textoCartaoSimplesItem || textoBrutoSimplesItem || "Dados indisponíveis";
    const mensagemCompra =
      `✅ Compra efetuada!\n` +
      `- ${item.nivel}\n` +
      `- Preço: R$ ${formatarSaldo(item.preco)}\n` +
      `- Novo Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
      `- Pontos recebidos: ${Number(PONTOS_POR_COMPRA)}\n` +
      `\n${dadosEntrega}\n\n` +
      `⏳ Tempo máximo de troca de 10 minutos, você pedir troca até ${limiteTroca}.`;

    await ctx.editMessageText(mensagemCompra, {
      reply_markup: new InlineKeyboard().text("⬅️ Voltar ao início", "voltar_inicio")
    }).catch(async (errEdit) => {
      console.error("[CC_FULL_EDIT_ERR]", errEdit);
      await ctx.reply(mensagemCompra).catch(() => {});
    });
  });
});
}

bot.callbackQuery("cc_simples_menu_regras", async (ctx) => {
  await ctx.answerCallbackQuery();

  const usuario = await buscarUsuario(ctx.from.id);
  const saldo = formatarSaldo(usuario.saldo || 0);
  const pontos = Number(usuario.pontos || 0);
  const valorPontos = formatarSaldo(pontos * 0.1);

  await ctx.editMessageText(
    "💳 Comprar CC 💳\n\n" +
    "⚠️ Compre apenas se você estiver de acordo com as regras:\n\n" +
    "GARANTIMOS SOMENTE LIVE!\n" +
    "NÃO GARANTIMOS A APROVAÇÃO\n" +
    "NÃO GARANTIMOS SALDO\n\n" +
    "- Escolha abaixo o produto que deseja comprar.\n\n" +
    "━━━━━━━━━━━━━━━━━━\n\n" +
    "🏦 Carteira:\n" +
    ` ├🆔 ID: ${ctx.from.id}\n` +
    ` ├💰 Saldo: R$ ${saldo}\n` +
    ` └💎 Pontos: ${formatarSaldo(pontos)} (~R$${valorPontos})`,
    {
      reply_markup: tecladoCc
    }
  );
});

      bot.callbackQuery("cc_full_unitaria", async (ctx) => {
    await ctx.answerCallbackQuery();

    const usuario = await buscarUsuario(ctx.from.id);
    const saldo = formatarSaldo(usuario.saldo || 0);
    const pontos = Number(usuario.pontos || 0);
    const valorPontos = formatarSaldo(pontos * 0.5);

    const textoUnitaria =
      "💳 <b>Comprar CC Unitária</b>\n" +
      "- Selecione o nivel da CC desejada.\n\n" +
      "🏦 <b>Carteira:</b>\n" +
      `├ 🆔 ID: ${ctx.from.id}\n` +
      `├ 💰 Saldo: R$ ${saldo}\n` +
      `└ 💎 Pontos: ${pontos.toFixed(2).replace(".", ",")} (~R$${valorPontos})\n\n` +
      "🏷️ <b>Tabela de Preços</b>\n" +
      "BUSINESS - R$ 30\n" +
      "CLASSIC - R$ 30\n" +
      "CORPORATE - R$ 30\n" +
      "ELECTRON - R$ 35\n" +
      "ELO - R$ 30\n" +
      "GOLD - R$ 30\n" +
      "INDEFINIDO - R$ 35\n" +
      "NUBANK GOLD - R$ 30\n" +
      "PLATINUM - R$ 45\n" +
      "PREPAID - R$ 30\n" +
      "STANDARD - R$ 30";

    const tecladoUnitaria = new InlineKeyboard()
      .text("BUSINESS | R$ 30", "comprar_unit_business").text("CLASSIC | R$ 30", "comprar_unit_classic").row()
      .text("CORPORATE | R$ 30", "comprar_unit_corporate").text("ELECTRON | R$ 35", "comprar_unit_electron").row()
      .text("ELO | R$ 30", "comprar_unit_elo").text("GOLD | R$ 30", "comprar_unit_gold").row()
      .text("INDEFINIDO | R$ 35", "comprar_unit_indefinido").text("NUBANK GOLD | R$ 30", "comprar_unit_nubank_gold").row()
      .text("PLATINUM | R$ 45", "comprar_unit_platinum").text("PREPAID | R$ 30", "comprar_unit_prepaid").row()
      .text("STANDARD | R$ 30", "comprar_unit_standard").row()
      .text("⬅️ Voltar", "cc_full");

    await ctx.editMessageText(textoUnitaria, {
      parse_mode: "HTML",
      reply_markup: tecladoUnitaria
    });
  });

  const niveisUnitaria = {
    comprar_unit_business: { nivel: "BUSINESS", preco: 30 },
    comprar_unit_classic: { nivel: "CLASSIC", preco: 30 },
    comprar_unit_corporate: { nivel: "CORPORATE", preco: 30 },
    comprar_unit_electron: { nivel: "ELECTRON", preco: 35 },
    comprar_unit_elo: { nivel: "ELO", preco: 30 },
    comprar_unit_gold: { nivel: "GOLD", preco: 30 },
    comprar_unit_indefinido: { nivel: "INDEFINIDO", preco: 35 },
    comprar_unit_nubank_gold: { nivel: "NUBANK GOLD", preco: 30 },
    comprar_unit_platinum: { nivel: "PLATINUM", preco: 45 },
    comprar_unit_prepaid: { nivel: "PREPAID", preco: 30 },
    comprar_unit_standard: { nivel: "STANDARD", preco: 30 }
  };

       for (const [acao, item] of Object.entries(niveisUnitaria)) {
  bot.callbackQuery(acao, async (ctx) => {
    return executarComTravaCompra(ctx, async () => {
  const usuarioAtual = await buscarUsuario(ctx.from.id);

    if (Number(usuarioAtual.saldo || 0) < item.preco) {
      return ctx.editMessageText(
        "❌ <b>Saldo insuficiente!</b>\n\n" +
        `🏷️ Nível: ${item.nivel}\n` +
        `💵 Valor: R$ ${formatarSaldo(item.preco)}\n` +
        `💰 Seu saldo: R$ ${formatarSaldo(usuarioAtual.saldo || 0)}`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .text("💰 Adicionar saldo", "saldo")
            .row()
            .text("⬅️ Voltar", "cc_full_unitaria")
        }
      );
    }

    const dadosEstoque = carregarPainelDados();
    const chaveSub = String(item.nivel || "").trim().toLowerCase();
    const listaSub = dadosEstoque?.estoque?.cc_full?.[chaveSub];

    if (!Array.isArray(listaSub) || listaSub.length === 0) {
      return ctx.editMessageText(
        `❗ Não há itens disponíveis em <b>cc_full / ${chaveSub}</b> no momento.`,
        {
          parse_mode: "HTML",
          reply_markup: new InlineKeyboard()
            .text("⬅️ Voltar", "cc_full_unitaria")
        }
      );
    }

    await ctx.editMessageText(
      "⏰ Aguarde, estou verificando por uma CC live no banco de dados..."
    );

    await esperarVerificacaoAleatoria(1, 3);

    const qtdRestante = listaSub.length;

    if (false) {
      return ctx.editMessageText(
        `❗ Não consegui achar itens deste tipo, mas ainda tem algumas em estoque.\n\n` +
          "Tente novamente ou escolha outro.",
        {
          reply_markup: new InlineKeyboard()
            .text("🔄 Tentar novamente", acao)
            .row()
            .text("⬅️ Escolher outro", "cc_full_unitaria")
        }
      );
    }

    const itemComprado = listaSub.shift();
    salvarPainelDados(dadosEstoque);

    const conteudoBruto =
      typeof itemComprado === "string"
        ? itemComprado
        : itemComprado?.conteudo || "";
    const textoLimpoBaseUnitaria = limparTextoProdutoEstoque(conteudoBruto);
const conteudoLimpo = textoLimpoBaseUnitaria
  .split("\n")
  .filter((linha) => {
    const l = linha.trim();
    if (!l) return true;
        if (
      /^(?:-\s*)?(533020|ELO|CLASSIC|STANDARD|BLACK|INFINITE|BUSINESS|GOLD|PLATINUM|PREPAID|PR[EÉ][- ]?PAGO|NUBANK|NUBANK GOLD|NUBANK PLATINUM|NUBANK ULTRA|MASTER|MASTERCARD|VISA|AMEX|AMERICAN EXPRESS|HIPERCARD|DINERS|DISCOVER|JCB|AURA|CABAL|SOROCRED|BANRISUL|BRADESCO|ITAU|ITA[UÚ]|SANTANDER|CAIXA|BB|BANCO DO BRASIL|INTER|C6|C6 BANK|ORIGINAL|PAN|NEON|NEXT|WILL|MERCADO PAGO|PICPAY|DIGIO|SAFRA|BTG)\b/i.test(l)
    ) {
      return false;
        }
    if (/^(?:-\s*)?Pre[cç]o:\s*R\$/i.test(l)) return false;
    if (/^(?:-\s*)?Novo Saldo:\s*R\$/i.test(l)) return false;
    if (/^(?:-\s*)?Pontos recebidos:/i.test(l)) return false;
    if (/^(?:-\s*)?Tempo m[aá]ximo de troca/i.test(l)) return false;
    if (/^(?:-\s*)?Compra efetuada!?$/i.test(l)) return false;
    return true;
  })
  .join("\n")
  .replace(/\n{3,}/g, "\n\n")
  .trim()


    let usuario; try { usuario = await registrarCompra(ctx.from.id, {
      categoria: "CC Full Unitária",
      descricao: `Nível ${item.nivel}`,
      valor: item.preco,
      pontos: PONTOS_POR_COMPRA,
      detalhes: conteudoLimpo || "Sem detalhes extras registrados.",
    }); } catch (e) { console.error("[CC_FULL_ERR]", e); usuario = { saldo: usuarioAtual?.saldo ?? 0 }; }

    const limiteTroca = formatarLimiteTroca(10);

         const mensagemCompra =
      `✅ Compra efetuada!\n` +
      `- ${item.nivel}\n` +
      `- Preço: R$ ${formatarSaldo(item.preco)}\n` +
      `- Novo Saldo: R$ ${formatarSaldo(usuario.saldo)}\n` +
      `- Pontos recebidos: ${Number(PONTOS_POR_COMPRA)}\n` +
      (conteudoLimpo ? `\n${conteudoLimpo}\n` : `\n`) +
      `⏳ Tempo máximo de troca de 10 minutos`;
    
    await ctx.editMessageText(mensagemCompra, {
      reply_markup: new InlineKeyboard()
        .text("⬅️ Voltar ao início", "voltar_inicio")
    });
  });
 });

      bot.callbackQuery("cc_full_banco", async (ctx) => {
  await ctx.answerCallbackQuery();

  await ctx.editMessageText(
    "🏦 Pesquisar banco\n\n" +
    "Digite o banco que deseja pesquisar na barra inline.",
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "🏦 Pesquisar banco",
              switch_inline_query_current_chat: "search_full bank "
            }
          ],
          [
            {
              text: "⬅️ Voltar",
              callback_data: "cc_full"
            }
          ]
        ]
      }
    }
  );
});

  bot.callbackQuery("cc_full_bin", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "🔐 Pesquisar bin\n\n" +
      "Pesquisa por BIN em modo de demonstração.",
      {
        reply_markup: new InlineKeyboard().text("⬅️ Voltar", "cc_full")
      }
    );
  });

  bot.callbackQuery("cc_full_bandeira", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "🏳️ Pesquisa bandeira\n\n" +
      "Pesquisa por bandeira em modo de demonstração.",
      {
        reply_markup: new InlineKeyboard().text("⬅️ Voltar", "cc_full")
      }
    );
  });

  bot.callbackQuery("cc_full_level", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "🔰 Pesquisar level\n\n" +
      "Pesquisa por level em modo de demonstração.",
      {
        reply_markup: new InlineKeyboard().text("⬅️ Voltar", "cc_full")
      }
    );
  });

  bot.callbackQuery("cc_full_pais", async (ctx) => {
    await ctx.answerCallbackQuery();

    await ctx.editMessageText(
      "🌎 Pesquisar país\n\n" +
      "Pesquisa por país em modo de demonstração.",
      {
        reply_markup: new InlineKeyboard().text("⬅️ Voltar", "cc_full")
      }
    );
  });
  
    bot.on("inline_query", async (ctx) => {
      console.log("[INLINE RECEBIDO]:", ctx.inlineQuery.query);
      
        if (ctx.inlineQuery.query.trim().toLowerCase() === "divulgar") {
    await ctx.answerInlineQuery(
  [
    {
      type: "mpeg4_gif",
      id: "portuga-store-divulgacao",
      mpeg4_url: "https://files.catbox.moe/8khya5.mp4",
      thumbnail_url: "https://files.catbox.moe/3ztpjy.jpg",
      caption: "Sua divulgação aqui",
      reply_markup: new InlineKeyboard().url(
        "Conhecer Store",
        "https://t.me/PortugaFullStoreBot"
      )
    }
  ],
  {
    cache_time: 0,
    is_personal: true
  }
 );

    return;
        }
      
    const texto = ctx.inlineQuery.query.trim();
    const partes = (typeof texto !== "undefined" ? texto : "").trim().split(/\s+/);

    let tipo = "";
    let termo = "";

    if ((partes[0] || "").toLowerCase() === "search_full") {
      tipo = (partes[1] || "").toLowerCase();
      termo = partes.slice(2).join(" ").trim();
    } else {
      tipo = (partes[0] || "").toLowerCase();
      termo = partes.slice(1).join(" ").trim();
    }

const isFull = (partes[0] || "").toLowerCase() === "search_full";
const categoriaAlvo = isFull ? "cc_full" : "cc_normal";
      
         // Quando ainda não digitou nada após o filtro
    if (!termo) {
      const prefixo = (partes[0] || "").toLowerCase() === "search_full"
        ? `search_full ${tipo || "bank"} `
        : `${tipo || "bank"} `;

      const msgNadaDigitado =
        "Nada foi digitado na busca.\n\n" +
        "<i>Problema:</i> Nenhuma informação foi digitada.\n\n" +
        "<i>Como resolver:</i> Tenha certeza de digitar algo para a pesquisa ser realizada.";

      await ctx.answerInlineQuery(
        [
          {
            type: "article",
            id: "nada_digitado",
            title: "Nada foi digitado",
            description: "Comece a digitar para dar início a pesquisa",
            thumbnail_url: "https://files.catbox.moe/kosnjd.png",
            input_message_content: {
              message_text: msgNadaDigitado,
              parse_mode: "HTML"
            },
            reply_markup: {
              inline_keyboard: [
                [
                  {
                    text: "🔄 Tentar novamente",
                    switch_inline_query_current_chat: prefixo
                  }
                ]
              ]
            }
          }
        ],
        { cache_time: 0 }
      );
      return;
    }
            

        const termoLower = termo.toLowerCase();
    const dados = carregarPainelDados();
    const bancoUsuarios = await lerBanco();

    const todosItens = [];
    const estoqueGeral = dados.estoque || {};
    for (const [cat, subMap] of Object.entries(estoqueGeral)) {
    if (cat !== categoriaAlvo) continue;
      if (!subMap || typeof subMap !== "object") continue;
      for (const [sub, lista] of Object.entries(subMap)) {
        if (!Array.isArray(lista)) continue;
        lista.forEach((item, index) => {
          const textoItem =
            typeof item === "string"
              ? item
              : item?.conteudo || JSON.stringify(item);
          todosItens.push({ cat, sub, index, raw: item, texto: textoItem });
        });
      }
    }

        const bateFiltro = (entry) => {
  const t = (entry.texto || "").toLowerCase();
  if (!termoLower) return true;

  if (tipo === "vendor" || tipo === "bandeira") {
    if (termoLower === "visa") {
      // Exige "visa" no texto E impede que um BIN iniciado por 55 (como 550209) passe como Visa
      return t.includes("visa") && !t.includes("550209") && !t.includes("master");
    }
    if (termoLower === "master" || termoLower === "mastercard") {
      return t.includes("master") || t.includes("mastercard") || t.includes("550209");
    }
    return t.includes(termoLower);
  }

  if (tipo === "bin") {
    const digitosBusca = termoLower.replace(/\D/g, "");
    if (!digitosBusca) return t.includes(termoLower);
    return t.includes(digitosBusca);
  }

  if (tipo === "bank" || tipo === "banco") {
    return t.includes(termoLower);
  }

  if (tipo === "country" || tipo === "pais" || tipo === "país") {
    return t.includes(termoLower);
  }

  return t.includes(termoLower);
};
      
    const encontrados = todosItens.filter(bateFiltro);
    const totalBase = todosItens.length;

    if (!encontrados.length) {
      await ctx.answerInlineQuery(
        [
          {
            type: "article",
            id: "sem_resultado",
            title: `0/${totalBase} CCs foram encontrados`,
            description: `Nenhum resultado para "${termo}"`,
            input_message_content: {
              message_text: `🔎 Nenhum item disponível para <b>${termo}</b>.`,
              parse_mode: "HTML"
            }
          }
        ],
        { cache_time: 0 }
      );
      return;
    }

    const extrairCampo = (str, regex) => {
      const m = str.match(regex);
      return m ? m[1].trim() : "";
    };

    const userId = ctx.from?.id;
    const usuarioInfo = (dados.usuariosDados && dados.usuariosDados[userId]) || {};
    const saldoUser = Number(usuarioInfo.saldo || 0).toFixed(2).replace(".", ",");
    const pontosUser = Number(usuarioInfo.pontos || 0).toFixed(2).replace(".", ",");
    const valorPontos = (Number(usuarioInfo.pontos || 0) * 0.2).toFixed(2).replace(".", ",");

    const results = [
      {
        type: "article",
        id: "resumo_busca",
        title: `🔍 ${encontrados.length}/${totalBase} CCs foram encontrados`,
        description: "Escolha uma das opções abaixo:",
        input_message_content: {
          message_text: `🔍 <b>${encontrados.length}/${totalBase} CCs foram encontrados</b> para <b>${termo}</b>.`,
          parse_mode: "HTML"
        }
      }
    ];

function pegarThumbnailPorBandeira(textoItem = "") {
  const t = String(textoItem).toLowerCase();

  const dadosThumb = carregarPainelDados();
  const thumbsSalvas = dadosThumb?.thumbnails || {};
  for (const [chave, url] of Object.entries(thumbsSalvas)) {
    if (chave && url && t.includes(chave.toLowerCase())) {
      return url;
    }
  }
  
  const matchBandeira = t.match(/(?:bandeira|vendor)\s*[:=-]\s*([^\n\r|]+)/i);
  const bandeiraTexto = matchBandeira ? matchBandeira[1].trim() : "";

  const matchBanco = t.match(/(?:banco|bank)\s*[:=-]\s*([^\n\r|]+)/i);
  const bancoTexto = matchBanco ? matchBanco[1].trim() : "";

  const matchCartao =
    t.match(/(?:cart[aã]o|cc|numero|n[uú]mero)\s*[:=-]?\s*(\d{6,16})/i) ||
    t.match(/\b(\d{6,16})\b/);
  const bin = matchCartao ? matchCartao[1].slice(0, 6) : "";

  const URLS = {
    mastercard: "https://files.catbox.moe/kosnjd.png",
    visa: "https://files.catbox.moe/ofg9ga.png",
    elo: "https://files.catbox.moe/zvp7xc.png",
    amex: "https://files.catbox.moe/fbg6xo.png",
    hipercard: "https://files.catbox.moe/iihkx3.png",
    nubank: "https://files.catbox.moe/tydo20.png",
    itau: "https://files.catbox.moe/mz4efn.png",
    santander: "https://files.catbox.moe/7tvj79.png",
    padrao: "https://files.catbox.moe/c5rzv6.jpg",
  };

  if (bandeiraTexto.includes("master") || /^5[1-5]|^2[2-7]/.test(bin)) {
    return URLS.mastercard;
  }
  if (bandeiraTexto.includes("visa") || bin.startsWith("4")) {
    return URLS.visa;
  }
  if (bandeiraTexto.includes("elo")) {
    return URLS.elo;
  }
  if (
    bandeiraTexto.includes("amex") ||
    bandeiraTexto.includes("american") ||
    bandeiraTexto.includes("americam") ||
    /^3[47]/.test(bin)
  ) {
    return URLS.amex;
  }
  if (bandeiraTexto.includes("hiper")) {
    return URLS.hipercard;
  }
  if (
    bandeiraTexto.includes("nubank") ||
    bancoTexto.includes("nubank") ||
    /\bnubank\b/.test(t)
  ) {
    return URLS.nubank;
  }
  if (
    bandeiraTexto.includes("itau") ||
    bandeiraTexto.includes("itaú") ||
    bancoTexto.includes("itau") ||
    bancoTexto.includes("itaú") ||
    /\bita[uú]\b/.test(t)
  ) {
    return URLS.itau;
  }
  if (
    bandeiraTexto.includes("santander") ||
    bancoTexto.includes("santander") ||
    /\bsantander\b/.test(t)
  ) {
    return URLS.santander;
  }

  return URLS.padrao;
}
      
    encontrados.slice(0, 49).forEach((entry, idx) => {
      const txt = entry.texto;
      const numeroCartao = extrairCampo(txt, /(?:cart[aã]o|cc|numero)\s*:\s*([0-9]{6,16})/i);
      const bin =
        extrairCampo(txt, /bin\s*:\s*([0-9]{6})/i) ||
        (numeroCartao ? numeroCartao.slice(0, 6) : "000000");
      const cartaoMascarado = `${bin}**********`;
      const validade = extrairCampo(txt, /validade\s*:\s*([^\n|]+)/i) || "N/A";
      const pais = extrairCampo(txt, /pa[ií]s\s*:\s*([^\n|]+)/i) || "Brasil";
      const bandeira = extrairCampo(txt, /bandeira\s*:\s*([^\n|]+)/i) || "VISA";
      const level = extrairCampo(txt, /level\s*:\s*([^\n|]+)/i) || "STANDARD";
      const banco = extrairCampo(txt, /banco\s*:\s*([^\n|]+)/i) || "BANCO";

      const temCpf = /cpf\s*:\s*(?!não|nao|sem|x|null|undefined|-|$)/i.test(txt);
      const temNome = /(?:nome|titular)\s*:\s*(?!não|nao|sem|x|null|undefined|-|$)/i.test(txt);
      const temOutras = /(?:outras|info|aux)\s*:\s*(?!não|nao|sem|x|null|undefined|-|$)/i.test(txt);

      const statusCpf = temCpf ? "✅" : "❌";
      const statusNome = temNome ? "✅" : "❌";
      const statusOutras = temOutras ? "✅" : "❌";

      const precoMapa = dados.precos || {};
      const preco =
        precoMapa[`${entry.cat}_${level.toLowerCase()}`] ||
        precoMapa[entry.cat] ||
        "30";

      const detalheMensagem = [
        `Cartão: <code>${cartaoMascarado}</code>`,
        `Validade: <i>${validade}</i>`,
        `Cvv: <code>***</code>`,
        `País: 🇧🇷 <i>${pais}</i>`,
        `Bandeira: <i>${bandeira.toUpperCase()}</i>`,
        `Level: <i>${level.toUpperCase()}</i>`,
        `Banco: <i>${banco.toUpperCase()}</i>`,
        `CPF: ${statusCpf}`,
        `Nome: ${statusNome}`,
        `Outras informações: ${statusOutras}`,
        ``,
        `Valor: <i>R$ ${preco}</i>`,
        ``,
        `🏦 <b>Carteira:</b>`,
        `├ 🆔 <b>ID:</b> <code>${userId}</code>`,
        `├ 💰 <b>Saldo:</b> R$ ${saldoUser}`,
        `└ 💎 <b>Pontos:</b> ${pontosUser} (~R$${valorPontos})`
      ].join("\n");

      results.push({
        type: "article",
        id: `cc_${idx}_${bin}`,
        title: `R$ ${preco} - ${bin} - ${banco.toUpperCase()}`,
        description: `Level: ${level.toUpperCase()} - CPF: ${statusCpf}\nValidade: ${validade} - Nome: ${statusNome}`,
        thumbnail_url: pegarThumbnailPorBandeira(txt),
        input_message_content: {
          message_text: detalheMensagem,
          parse_mode: "HTML"
        },
        reply_markup: {
          inline_keyboard: [
            [{ text: "💳 Comprar esse cc", callback_data: `buy_cc_${entry.cat}_${entry.sub}_${entry.index}` }],
            [{ text: "🔍 Comprar dessa bin e data", callback_data: `buy_bindata_${bin}_${validade}` }],
            [{ text: "🏦 Comprar desse banco", callback_data: `buy_bank_${banco.slice(0, 20)}` }]
          ]
        }
      });
    });

   await ctx.answerInlineQuery(results, { cache_time: 0 });
    });
  
  
  // COMANDO EXCLUSIVO DO DONO

  bot.command("adicionarsaldo", async (ctx) => {
    if (ctx.from.id !== ID_DONO) {
      return ctx.reply(
        "⛔ Você não tem autorização para usar este comando."
      );
    }

    const partes = ctx.match.trim().split(/\s+/);
    const idUsuario = partes[0];
    const valor = Number(partes[1]);

    if (
      !idUsuario ||
      !Number.isSafeInteger(Number(idUsuario)) ||
      !Number.isFinite(valor) ||
      valor <= 0
    ) {
      return ctx.reply(
        "❌ Formato incorreto.\n\nUse: /adicionarsaldo ID VALOR"
      );
    }

    let infoComissao = null;

    const usuario = await atualizarUsuario(idUsuario, (dados, banco) => {
      const valorLimpo = arredondarCentavos(valor);
      dados.saldo = arredondarCentavos((dados.saldo || 0) + valorLimpo);

      if (dados.indicadoPor && !dados.primeiroDepositoPago) {
        const idAfiliado = String(dados.indicadoPor);
        if (idAfiliado !== String(idUsuario)) {
          if (!banco[idAfiliado]) {
            banco[idAfiliado] = { saldo: 0, pontos: 0, comissaoAfiliado: 0 };
          }

          const comissao = arredondarCentavos(valorLimpo * PORCENTAGEM_COMISSAO);
          dados.primeiroDepositoPago = true;
          dados.valorPrimeiroDeposito = valorLimpo;
          dados.comissaoGerada = arredondarCentavos((dados.comissaoGerada || 0) + comissao);

          banco[idAfiliado].comissaoAfiliado = arredondarCentavos(
            (banco[idAfiliado].comissaoAfiliado || 0) + comissao
          );
          banco[idAfiliado].saldo = arredondarCentavos(
            (banco[idAfiliado].saldo || 0) + comissao
          );

          infoComissao = { idAfiliado, comissao };
        }
      }
    });

   let msg =
  "🎉 RECARGA CONCLUÍDA!\n\n" +
  `👤 ID da conta: ${idUsuario}\n` +
  `💳 Novo saldo: R$ ${formatarSaldo(usuario.saldo)}`;

    if (infoComissao) {
      msg +=
        `\n\n💸 Comissão de 15% (1º depósito) para o afiliado ` +
        `${infoComissao.idAfiliado}: +R$ ${formatarSaldo(infoComissao.comissao)}`;
    }

        await ctx.reply(msg);
  });

  // AVISO PARA USUÁRIOS COM NOTIFICAÇÃO ATIVADA

  bot.command("aviso", async (ctx) => {
    if (ctx.from.id !== ID_DONO) {
      return ctx.reply(
        "⛔ Você não tem autorização para usar este comando."
      );
    }

    const mensagemAviso = ctx.match?.trim();

    if (!mensagemAviso) {
      return ctx.reply(
        "❌ Formato incorreto.\n\nUse: /aviso Sua mensagem aqui"
      );
    }

    const banco = await lerBanco();
    const idsUsuarios = Object.keys(banco);

    let enviados = 0;
    let puladosPorNotificacao = 0;
    let falhas = 0;

    for (const id of idsUsuarios) {
      const dadosUsuario = banco[id];

      if (dadosUsuario?.notificacoes === false) {
        puladosPorNotificacao++;
        continue;
      }

      try {
        await ctx.api.sendMessage(
          id,
          "📢 <b>AVISO IMPORTANTE</b>\n\n" + mensagemAviso,
          { parse_mode: "HTML" }
        );
        enviados++;
      } catch {
        falhas++;
      }
    }

    await ctx.reply(
      "✅ <b>Disparo concluído!</b>\n\n" +
      `📨 Enviados: ${enviados}\n` +
      `🔕 Pulados (notificação desligada): ${puladosPorNotificacao}\n` +
      `⚠️ Falhas/bloqueios: ${falhas}`,
      { parse_mode: "HTML" }
    );
  });

  // AJUDA GERAL

  bot.command("help", async (ctx) => {
    await ctx.reply(
      "Use /start para abrir o menu principal."
    );
  });

const ADMIN_IDS = [5571184130];

function isAdmin(ctx) {
  return Boolean(ctx.from && ADMIN_IDS.includes(ctx.from.id));
}

const ARQUIVO_PAINEL = path.resolve("painel_dados.json");

const DADOS_INICIAIS_PAINEL = {
  manutencao: false,
  descricoes: {},
  catalogos: {},
  estoque: {
    cc_normal: {},
    cc_full: {}
  }
};

function carregarPainelDados() {
  try {
    if (!fs.existsSync(ARQUIVO_PAINEL)) {
      fs.writeFileSync(ARQUIVO_PAINEL, JSON.stringify(DADOS_INICIAIS_PAINEL, null, 2));
      return structuredClone(DADOS_INICIAIS_PAINEL);
    }
    const bruto = JSON.parse(fs.readFileSync(ARQUIVO_PAINEL, "utf8"));
    return {
      ...structuredClone(DADOS_INICIAIS_PAINEL),
      ...bruto,
      descricoes: { ...DADOS_INICIAIS_PAINEL.descricoes, ...(bruto.descricoes || {}) },
      catalogos: { ...DADOS_INICIAIS_PAINEL.catalogos, ...(bruto.catalogos || {}) },
      estoque: {
        cc_normal: { ...(bruto.estoque?.cc_normal || {}) },
        cc_full: { ...(bruto.estoque?.cc_full || {}) }
      }
    };
  } catch (err) {
    console.error("Erro ao carregar painel_dados.json:", err);
    return structuredClone(DADOS_INICIAIS_PAINEL);
  }
}

function salvarPainelDados(dados) {
  fs.writeFileSync(ARQUIVO_PAINEL, JSON.stringify(dados, null, 2));
}

const etapaAdmin = new Map();

function menuPrincipalAdmin() {
  return new InlineKeyboard()
    .text("📦 ADD Estoque", "adm_add_estoque")
    .text("📚 Mudar Catálogo", "adm_mudar_catalogo")
    .row()
    .text("✏️ Mudar Descrição", "adm_mudar_desc")
    .text("🔧 Manutenção", "adm_toggle_manut")
    .row()
    .text("📖 Guia / Comandos", "adm_guia_menu");
}

bot.command("admin", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  etapaAdmin.delete(ctx.from.id);

  const dados = carregarPainelDados();
  const totalNormal = Object.values(dados.estoque.cc_normal).reduce((acc, arr) => acc + arr.length, 0);
  const totalFull = Object.values(dados.estoque.cc_full).reduce((acc, arr) => acc + arr.length, 0);

  await ctx.reply(
    `🛠️ <b>Painel de Administração</b>\n\n` +
    `• Status: ${dados.manutencao ? "🔴 Em manutenção" : "🟢 Ativo"}\n` +
    `• Estoque CC Normal: <b>${totalNormal}</b>\n` +
    `• Estoque CC Full: <b>${totalFull}</b>\n` +
    `• Catálogos salvos: <b>${Object.keys(dados.catalogos).length}</b>`,
    { parse_mode: "HTML", reply_markup: menuPrincipalAdmin() }
  );
});

bot.command("cancelar", async (ctx) => {
  if (!isAdmin(ctx)) return;
  etapaAdmin.delete(ctx.from.id);
  await ctx.reply("✅ Etapa cancelada. O que já estava salvo continua intacto.", {
    reply_markup: menuPrincipalAdmin()
  });
});

bot.command("manutencao", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const arg = (ctx.match || "").trim().toLowerCase();
  const dados = carregarPainelDados();

  if (arg === "on" || arg === "ligar") {
    dados.manutencao = true;
  } else if (arg === "off" || arg === "desligar") {
    dados.manutencao = false;
  } else {
    dados.manutencao = !dados.manutencao;
  }

  salvarPainelDados(dados);
  await ctx.reply(
    dados.manutencao
      ? "🔴 <b>Modo manutenção LIGADO.</b> Usuários receberão aviso de manutenção."
      : "🟢 <b>Modo manutenção DESLIGADO.</b> Operação normal liberada.",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_toggle_manut", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  const dados = carregarPainelDados();
  dados.manutencao = !dados.manutencao;
  salvarPainelDados(dados);

  await ctx.answerCallbackQuery({
    text: dados.manutencao ? "Manutenção LIGADA" : "Manutenção DESLIGADA"
  });
  await ctx.editMessageText(
    `🛠️ <b>Painel de Administração</b>\n\n` +
    `• Status: ${dados.manutencao ? "🔴 Em manutenção" : "🟢 Ativo"}`,
    { parse_mode: "HTML", reply_markup: menuPrincipalAdmin() }
  );
});

function normalizarCategoriaEstoque(valor) {
  const txt = String(valor || "").trim().toLowerCase();
  if (txt.includes("full")) return "cc_full";
  return "cc_normal";
}

function adicionarItemEstoque(dados, categoria, subcategoria, itemTexto) {
  const cat = normalizarCategoriaEstoque(categoria);
  const sub = String(subcategoria || "geral").trim().toLowerCase() || "geral";
  if (!dados.estoque[cat]) dados.estoque[cat] = {};
  if (!Array.isArray(dados.estoque[cat][sub])) dados.estoque[cat][sub] = [];

  dados.estoque[cat][sub].push({
    conteudo: String(itemTexto).trim(),
    criadoEm: new Date().toISOString()
  });

  return dados.estoque[cat][sub].length;
}

function menuEstoqueAdmin() {
  return new InlineKeyboard()
    .text("➕ Item por item (Contínuo)", "adm_est_continuo")
    .text("📚 Em lote (/addlote)", "adm_est_lote")
    .row()
    .text("⬅️ Voltar ao Painel", "adm_voltar_menu");
}

function menuEdicaoAdmin() {
  return new InlineKeyboard()
    .text("📚 Novo/Editar Catálogo", "adm_cat_novo")
    .text("💰 Alterar Preço", "adm_preco_set")
    .row()
    .text("✏️ Alterar Descrição", "adm_desc_set")
    .row()
    .text("⬅️ Voltar ao Painel", "adm_voltar_menu");
}

const GUIA_COMANDOS = {
  admin: "<b>/admin</b> — Abre o painel principal de administração com resumo de status, estoque e atalhos.",
  cancelar: "<b>/cancelar</b> — Cancela a etapa atual de digitação ou adição sem perder o que já foi salvo.",
  manutencao: "<b>/manutencao [on|off]</b> — Liga ou desliga o modo de manutenção do bot (ou alterna automaticamente).",
  addlote: "<b>/addlote &lt;categoria&gt; &lt;subcategoria&gt;</b> (com os itens na mensagem ou em seguida) — Adiciona vários itens de uma vez separando cada item com <code>---</code>, mantendo o cartão e as informações auxiliares juntos.",
  estoque: "<b>ADD Estoque (Contínuo)</b> — Entra no modo contínuo: cada mensagem enviada vira um item e o bot responde <code>Estoque X criado</code> até você usar <code>/cancelar</code> ou sair.",
  catalogo: "<b>Catálogo e Preços</b> — Permite criar/atualizar catálogos e definir preços (ex.: <code>/setpreco cc_full ouro 45.00</code>) sem mexer no código.",
  descricao: "<b>Descrições</b> — Permite alterar textos exibidos no bot (ex.: <code>/setdesc menu_principal Nova descrição</code>) na hora.",
  saldo_pontos: "<b>Saldo e Pontos</b> — Comandos rápidos para ajustar saldo ou pontos de um usuário (ex.: <code>/addsaldo 123456 20</code> ou <code>/addpontos 123456 50</code>).",
  disparo: "<b>/disparo &lt;mensagem&gt;</b> — Envia um comunicado para os IDs cadastrados ou informados no bot.",
  ajuda: "<b>/ajuda</b> — Exibe a lista completa de comandos e explicações direto no Telegram."
};

bot.callbackQuery("adm_voltar_menu", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  etapaAdmin.delete(ctx.from.id);
  const dados = carregarPainelDados();
  const totalNormal = Object.values(dados.estoque.cc_normal).reduce((acc, arr) => acc + arr.length, 0);
  const totalFull = Object.values(dados.estoque.cc_full).reduce((acc, arr) => acc + arr.length, 0);

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    `🛠️ <b>Painel de Administração</b>\n\n` +
    `• Status: ${dados.manutencao ? "🔴 Em manutenção" : "🟢 Ativo"}\n` +
    `• Estoque CC Normal: <b>${totalNormal}</b>\n` +
    `• Estoque CC Full: <b>${totalFull}</b>\n` +
    `• Catálogos salvos: <b>${Object.keys(dados.catalogos).length}</b>`,
    { parse_mode: "HTML", reply_markup: menuPrincipalAdmin() }
  );
});

bot.callbackQuery("adm_add_estoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "📦 <b>Adicionar Estoque</b>\n\nEscolha como deseja enviar os itens:",
    { parse_mode: "HTML", reply_markup: menuEstoqueAdmin() }
  );
});

bot.callbackQuery("adm_est_continuo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "aguardando_alvo_continuo" });
  await ctx.reply(
    "➕ <b>Estoque Contínuo (Item por Item)</b>\n\n" +
    "Envie primeiro a <b>categoria e subcategoria</b> na mesma linha.\n" +
    "Exemplo: <code>cc_full ouro</code> ou <code>cc_normal basico</code>\n\n" +
    "Use /cancelar para sair.",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_est_lote", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "aguardando_alvo_lote" });
  await ctx.reply(
    "📚 <b>Adicionar Estoque em Lote</b>\n\n" +
    "Envie primeiro <b>categoria e subcategoria</b> (ex.: <code>cc_full ouro</code>).\n" +
    "Depois você enviará os itens separados por <code>---</code> para manter cartão e informações auxiliares juntos.",
    { parse_mode: "HTML" }
  );
});

  function limparTextoProdutoEstoque(texto) {
  return String(texto || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .filter((l) => {
      const t = l.trim();
      if (/^[✅✔️]?\s*Compra efetuada!/i.test(t)) return false;
      if (/^[⏳⌛]?\s*Tempo máximo de troca/i.test(t)) return false;
      return true;
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  }

bot.command("addlote", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const raw = (ctx.match || "").trim();
  if (!raw) {
    return ctx.reply(
      "Use: <code>/addlote cc_full ouro</code> e envie os itens separados por <code>---</code> na próxima mensagem.",
      { parse_mode: "HTML" }
    );
  }

  const partesLinha = raw.split(/\s+/);
  const categoria = normalizarCategoriaEstoque(partesLinha[0]);
  const subcategoria = (partesLinha[1] || "geral").toLowerCase();
  const restoNoComando = raw.slice(raw.indexOf(partesLinha[1] || partesLinha[0]) + (partesLinha[1] || partesLinha[0]).length).trim();

  if (restoNoComando.includes("---")) {
    const dados = carregarPainelDados();
    const blocos = restoNoComando.split("---").map((b) => b.trim()).filter(Boolean);
    let ultimoNumero = 0;
      for (const bloco of blocos) {
    ultimoNumero = adicionarItemEstoque(dados, categoria, subcategoria, limparTextoProdutoEstoque(bloco));
      }
    salvarPainelDados(dados);
    return ctx.reply(
      `✅ Lote salvo em <b>${categoria} / ${subcategoria}</b> (${blocos.length} item(ns)).\n` +
      `Último registro: <b>Estoque ${ultimoNumero} criado</b>.`,
      { parse_mode: "HTML" }
    );
  }

  etapaAdmin.set(ctx.from.id, {
    tipo: "recebendo_lote",
    categoria,
    subcategoria
  });

  await ctx.reply(
    `📦 Alvo definido: <b>${categoria} / ${subcategoria}</b>.\n` +
    "Agora envie todos os itens separados por <code>---</code> em uma mensagem. Use /cancelar para abortar.",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery(["adm_mudar_catalogo", "adm_mudar_desc"], async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "⚙️ <b>Edição Dinâmica (Catálogo, Preço e Descrição)</b>\n\nEscolha o que deseja alterar:",
    { parse_mode: "HTML", reply_markup: menuEdicaoAdmin() }
  );
});

bot.callbackQuery("adm_cat_novo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "set_catalogo" });
  await ctx.reply(
    "📚 Envie no formato:\n<code>chave_catalogo | Título | Preço</code>\n" +
    "Exemplo: <code>cc_full_ouro | CC Full Ouro | 49.90</code>",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_preco_set", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "set_preco" });
  await ctx.reply(
    "💰 Envie no formato:\n<code>chave_catalogo | novo_preco</code>\n" +
    "Exemplo: <code>cc_full_ouro | 59.90</code>",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_desc_set", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "set_desc" });
  await ctx.reply(
    "✏️ Envie no formato:\n<code>chave_descricao | Novo texto da descrição</code>\n" +
    "Exemplo: <code>menu_inicial | Bem-vindo! Escolha uma opção abaixo.</code>",
    { parse_mode: "HTML" }
  );
});

bot.command("setpreco", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const texto = (ctx.match || "").trim();
  const [chave, precoRaw] = texto.includes("|") ? texto.split("|").map((s) => s.trim()) : texto.split(/\s+/);
  const preco = Number(String(precoRaw || "").replace(",", "."));
  if (!chave || Number.isNaN(preco)) {
    return ctx.reply("Use: <code>/setpreco chave_catalogo | 49.90</code>", { parse_mode: "HTML" });
  }

  const dados = carregarPainelDados();
  dados.catalogos[chave] = {
    ...(dados.catalogos[chave] || { titulo: chave }),
    preco
  };
  salvarPainelDados(dados);
  await ctx.reply(`✅ Preço de <b>${chave}</b> atualizado para <b>R$ ${preco.toFixed(2)}</b>.`, { parse_mode: "HTML" });
});

bot.command("setdesc", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const texto = (ctx.match || "").trim();
  const idx = texto.indexOf("|");
  if (idx === -1) {
    return ctx.reply("Use: <code>/setdesc chave | Nova descrição</code>", { parse_mode: "HTML" });
  }
  const chave = texto.slice(0, idx).trim();
  const valor = texto.slice(idx + 1).trim();
  if (!chave || !valor) {
    return ctx.reply("Informe a chave e o texto da descrição.", { parse_mode: "HTML" });
  }

  const dados = carregarPainelDados();
  dados.descricoes[chave] = valor;
  salvarPainelDados(dados);
  await ctx.reply(`✅ Descrição <b>${chave}</b> salva com sucesso.`, { parse_mode: "HTML" });
});

bot.command("addsaldo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const [userId, valorRaw] = (ctx.match || "").trim().split(/\s+/);
  const valor = Number(String(valorRaw || "").replace(",", "."));
  if (!userId || Number.isNaN(valor)) {
    return ctx.reply("Use: <code>/addsaldo ID_USUARIO 25.00</code>", { parse_mode: "HTML" });
  }

  const dados = carregarPainelDados();
  dados.saldos = dados.saldos || {};
  dados.saldos[userId] = Number(((dados.saldos[userId] || 0) + valor).toFixed(2));
  salvarPainelDados(dados);
  await ctx.reply(`✅ Saldo do usuário <code>${userId}</code>: <b>R$ ${dados.saldos[userId].toFixed(2)}</b>`, { parse_mode: "HTML" });
});

bot.command("addpontos", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const [userId, ptsRaw] = (ctx.match || "").trim().split(/\s+/);
  const pts = Number(ptsRaw);
  if (!userId || Number.isNaN(pts)) {
    return ctx.reply("Use: <code>/addpontos ID_USUARIO 50</code>", { parse_mode: "HTML" });
  }

  const dados = carregarPainelDados();
  dados.pontos = dados.pontos || {};
  dados.pontos[userId] = (dados.pontos[userId] || 0) + pts;
  salvarPainelDados(dados);
  await ctx.reply(`✅ Pontos do usuário <code>${userId}</code>: <b>${dados.pontos[userId]}</b>`, { parse_mode: "HTML" });
});

bot.command("disparo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const msg = (ctx.match || "").trim();
  if (!msg) return ctx.reply("Use: <code>/disparo Aviso importante para todos!</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  const usuarios = Array.isArray(dados.usuarios) ? dados.usuarios : [];
  let enviados = 0;
  let falhas = 0;

  for (const uid of usuarios) {
    try {
      await ctx.api.sendMessage(uid, `📢 <b>Aviso</b>\n\n${msg}`, { parse_mode: "HTML" });
      enviados++;
    } catch {
      falhas++;
    }
  }

  await ctx.reply(`📣 Disparo finalizado. Enviados: <b>${enviados}</b> | Falhas: <b>${falhas}</b>`, { parse_mode: "HTML" });
});

function tecladoGuiaComandos() {
  return new InlineKeyboard()
    .text("/admin", "guia_admin").text("/manutencao", "guia_manutencao").text("/cancelar", "guia_cancelar").row()
    .text("/addlote", "guia_addlote").text("Estoque Contínuo", "guia_estoque").text("Catálogo/Preço", "guia_catalogo").row()
    .text("Descrições", "guia_descricao").text("Saldo/Pontos", "guia_saldo_pontos").text("/disparo", "guia_disparo").row()
    .text("⬅️ Voltar ao Painel", "adm_voltar_menu");
}

bot.callbackQuery("adm_guia_menu", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "📖 <b>Guia de Comandos e Funções</b>\n\nToque em um botão para ver como funciona:",
    { parse_mode: "HTML", reply_markup: tecladoGuiaComandos() }
  );
});

bot.callbackQuery(/^guia_(.+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  const chave = ctx.match[1];
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    `📖 <b>Detalhe do Comando</b>\n\n${GUIA_COMANDOS[chave] || "Comando disponível no painel."}`,
    { parse_mode: "HTML", reply_markup: tecladoGuiaComandos() }
  );
});

bot.command("ajuda", async (ctx) => {
  if (!isAdmin(ctx)) return;
  const texto = Object.values(GUIA_COMANDOS).join("\n\n");
  await ctx.reply(`📖 <b>Guia Completo de Administração</b>\n\n${texto}`, {
    parse_mode: "HTML",
    reply_markup: tecladoGuiaComandos()
  });
});

bot.on("message:text", async (ctx, next) => {
  if (!isAdmin(ctx)) return next();
  const texto = ctx.message.text;
  if (texto.startsWith("/")) return next();

  const etapa = etapaAdmin.get(ctx.from.id);
  if (!etapa) return next();

  const dados = carregarPainelDados();

  if (etapa.tipo === "aguardando_alvo_continuo") {
    const [catRaw, subRaw] = texto.trim().split(/\s+/);
    const categoria = normalizarCategoriaEstoque(catRaw);
    const subcategoria = (subRaw || "geral").toLowerCase();
    etapaAdmin.set(ctx.from.id, { tipo: "estoque_continuo", categoria, subcategoria });
    return ctx.reply(
      `✅ Modo contínuo ativo em <b>${categoria} / ${subcategoria}</b>.\n` +
      "Envie cada item na sua própria mensagem. Use /cancelar para encerrar.",
      { parse_mode: "HTML" }
    );
  }

  if (etapa.tipo === "estoque_continuo") {
    const numero = adicionarItemEstoque(dados, etapa.categoria, etapa.subcategoria, texto);
    salvarPainelDados(dados);
    return ctx.reply(`Estoque ${numero} criado`);
  }

  if (etapa.tipo === "aguardando_alvo_lote") {
    const [catRaw, subRaw] = texto.trim().split(/\s+/);
    const categoria = normalizarCategoriaEstoque(catRaw);
    const subcategoria = (subRaw || "geral").toLowerCase();
    etapaAdmin.set(ctx.from.id, { tipo: "recebendo_lote", categoria, subcategoria });
    return ctx.reply(
      `✅ Alvo <b>${categoria} / ${subcategoria}</b> salvo.\n` +
      "Agora cole os itens separados por <code>---</code> na próxima mensagem.",
      { parse_mode: "HTML" }
    );
  }

  if (etapa.tipo === "recebendo_lote") {
    const blocos = texto.split("---").map((b) => b.trim()).filter(Boolean);
    if (!blocos.length) {
      return ctx.reply("⚠️ Nenhum item encontrado. Separe cada item com <code>---</code>.", { parse_mode: "HTML" });
    }
    let ultimoNumero = 0;
    for (const bloco of blocos) {
      ultimoNumero = adicionarItemEstoque(dados, etapa.categoria, etapa.subcategoria, bloco);
    }
    salvarPainelDados(dados);
    etapaAdmin.delete(ctx.from.id);
    return ctx.reply(
      `✅ Lote salvo em <b>${etapa.categoria} / ${etapa.subcategoria}</b> (${blocos.length} item(ns)).\n` +
      `Último registro: <b>Estoque ${ultimoNumero} criado</b>.`,
      { parse_mode: "HTML" }
    );
  }

  if (etapa.tipo === "set_catalogo") {
    const [chave, titulo, precoRaw] = texto.split("|").map((s) => s.trim());
    const preco = Number(String(precoRaw || "").replace(",", "."));
    if (!chave || !titulo || Number.isNaN(preco)) {
      return ctx.reply("⚠️ Formato inválido. Use: <code>chave | Título | 49.90</code>", { parse_mode: "HTML" });
    }
    dados.catalogos[chave] = { titulo, preco };
    salvarPainelDados(dados);
    etapaAdmin.delete(ctx.from.id);
    return ctx.reply(`✅ Catálogo <b>${titulo}</b> (<code>${chave}</code>) salvo por <b>R$ ${preco.toFixed(2)}</b>.`, { parse_mode: "HTML" });
  }

  if (etapa.tipo === "set_preco") {
    const [chave, precoRaw] = texto.split("|").map((s) => s.trim());
    const preco = Number(String(precoRaw || "").replace(",", "."));
    if (!chave || Number.isNaN(preco)) {
      return ctx.reply("⚠️ Formato inválido. Use: <code>chave | 59.90</code>", { parse_mode: "HTML" });
    }
    dados.catalogos[chave] = { ...(dados.catalogos[chave] || { titulo: chave }), preco };
    salvarPainelDados(dados);
    etapaAdmin.delete(ctx.from.id);
    return ctx.reply(`✅ Preço de <b>${chave}</b> atualizado para <b>R$ ${preco.toFixed(2)}</b>.`, { parse_mode: "HTML" });
  }

  if (etapa.tipo === "set_desc") {
    const idx = texto.indexOf("|");
    if (idx === -1) {
      return ctx.reply("⚠️ Use: <code>chave | Nova descrição</code>", { parse_mode: "HTML" });
    }
    const chave = texto.slice(0, idx).trim();
    const valor = texto.slice(idx + 1).trim();
    if (!chave || !valor) {
      return ctx.reply("⚠️ Informe a chave e o texto da descrição.", { parse_mode: "HTML" });
    }
    dados.descricoes[chave] = valor;
    salvarPainelDados(dados);
    etapaAdmin.delete(ctx.from.id);
    return ctx.reply(`✅ Descrição <b>${chave}</b> salva.`, { parse_mode: "HTML" });
  }

  return next();
});

function listarResumoEstoque(dados) {
  const linhas = [];
  for (const [cat, subs] of Object.entries(dados.estoque || {})) {
    for (const [sub, itens] of Object.entries(subs || {})) {
      if (Array.isArray(itens) && itens.length > 0) {
        linhas.push(`• <b>${cat}</b> / <b>${sub}</b>: <b>${itens.length}</b> item(ns)`);
      }
    }
  }
  return linhas.length ? linhas.join("\n") : "Nenhum item em estoque no momento.";
}

bot.command("verestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const dados = carregarPainelDados();
  const filtro = (ctx.match || "").trim().toLowerCase();

  if (!filtro) {
    return ctx.reply(
      `📦 <b>Resumo do Estoque</b>\n\n${listarResumoEstoque(dados)}`,
      { parse_mode: "HTML" }
    );
  }

  const [catRaw, subRaw] = filtro.split(/\s+/);
  const cat = normalizarCategoriaEstoque(catRaw);
  const sub = (subRaw || "geral").toLowerCase();
  const lista = dados.estoque?.[cat]?.[sub] || [];

  if (!lista.length) {
    return ctx.reply(`⚠️ Nenhum item encontrado em <b>${cat} / ${sub}</b>.`, { parse_mode: "HTML" });
  }

  const preview = lista
    .slice(0, 10)
    .map((item, idx) => `<b>#${idx + 1}</b>: <code>${item.conteudo}</code>`)
    .join("\n\n");

  await ctx.reply(
    `📦 <b>${cat} / ${sub}</b> (total: <b>${lista.length}</b>, mostrando até 10)\n\n${preview}`,
    { parse_mode: "HTML" }
  );
});

bot.command("limparestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const partes = (ctx.match || "").trim().split(/\s+/);
  if (!partes[0]) {
    return ctx.reply(
      "Use: <code>/limparestoque cc_full ouro</code> para limpar uma subcategoria específica.",
      { parse_mode: "HTML" }
    );
  }

const cat = normalizarCategoriaEstoque(partes[0]);
const sub = partes.slice(1).join(" ").trim().toLowerCase() || "geral";
const dados = carregarPainelDados();

  if (!dados.estoque?.[cat]?.[sub]) {
    return ctx.reply(`⚠️ Nenhum estoque encontrado em <b>${cat} / ${sub}</b>.`, { parse_mode: "HTML" });
  }

  dados.estoque[cat][sub] = [];
  salvarPainelDados(dados);
  await ctx.reply(`🗑️ Estoque de <b>${cat} / ${sub}</b> limpo com sucesso.`, { parse_mode: "HTML" });
});

  bot.command("acoes", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const idAlvo = (ctx.match || "").trim().replace(/\D+/g, "");
  if (!idAlvo) {
    return ctx.reply(
      "Use: <code>/acoes ID_DO_USUARIO</code>\n" +
        "Exemplo: <code>/acoes 5571184130</code>",
      { parse_mode: "HTML" }
    );
  }

  const banco = await lerBanco();
  const painel = carregarPainelDados();
  const user = banco?.[idAlvo];

  const saldoBanco = Number(user?.saldo ?? painel?.saldos?.[idAlvo] ?? 0);
  const pontosBanco = Number(user?.pontos ?? painel?.pontos?.[idAlvo] ?? 0);
  const compras = Array.isArray(user?.compras) ? user.compras : [];

  const referidosCount = Object.values(banco || {}).filter(
    (u) => String(u?.indicadoPor || "") === String(idAlvo)
  ).length;

  if (!user && painel?.saldos?.[idAlvo] === undefined && painel?.pontos?.[idAlvo] === undefined) {
    return ctx.reply(
      `⚠️ Nenhum registro encontrado para o ID <code>${idAlvo}</code>.`,
      { parse_mode: "HTML" }
    );
  }

  const ultima = compras[0] || null;
  const resumoUltima = ultima
    ? `• Data: <code>${ultima.data || "N/A"}</code>\n` +
      `• Tipo/Cat: <b>${ultima.categoria || "Registro"}</b> — ${ultima.descricao || ""}\n` +
      `• Valor: <b>R$ ${formatarSaldo(ultima.valor || 0)}</b> | Pontos: <b>${ultima.pontos ?? 0}</b>\n` +
      `• Saldo após: <b>R$ ${formatarSaldo(ultima.saldoAposCompra ?? saldoBanco)}</b>`
    : "• Nenhuma compra ou resgate registrado no histórico.";

  const linhasRegistros = compras.slice(0, 20).map((c, i) => {
    const cabecalho =
      `<b>#${i + 1}</b> [${c.id || "SEM-ID"}] • <code>${c.data || "Sem data"}</code>\n` +
      `├ <b>${c.categoria || "Ação"}</b>: ${c.descricao || "Sem descrição"}\n` +
      `├ Valor: R$ ${formatarSaldo(c.valor || 0)} | Pontos: ${c.pontos ?? 0} | Saldo após: R$ ${formatarSaldo(c.saldoAposCompra ?? 0)}`;

    const det = c.detalhes ? `\n└ Detalhes: <code>${String(c.detalhes).replace(/\n+/g, " | ").slice(0, 180)}</code>` : "";
    return cabecalho + det;
  });

  const textoFinal =
    `🕵️ <b>Relatório Completo — ID <code>${idAlvo}</code></b>\n\n` +
    `💰 <b>Saldo:</b> R$ ${formatarSaldo(saldoBanco)}\n` +
    `💎 <b>Pontos:</b> ${pontosBanco}\n` +
    `🔔 <b>Notificações:</b> ${user?.notificacoes === false ? "🔕 Desligadas" : "🔔 Ligadas"}\n` +
    `📢 <b>Indicado por:</b> <code>${user?.indicadoPor || "Ninguém"}</code>\n` +
    `👥 <b>Indicados por ele:</b> ${referidosCount}\n` +
    `💸 <b>Comissão afiliado:</b> R$ ${formatarSaldo(user?.comissaoAfiliado || 0)}\n` +
    `🧾 <b>Total de registros no histórico:</b> ${compras.length}\n\n` +
    `🕒 <b>Última ação/compra:</b>\n${resumoUltima}\n\n` +
    `📜 <b>Registros (até 20 mais recentes):</b>\n` +
    (linhasRegistros.length ? linhasRegistros.join("\n\n") : "Nenhum registro detalhado.");

  await ctx.reply(textoFinal.slice(0, 4050), { parse_mode: "HTML" });
});

bot.command("removerestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const partes = (ctx.match || "").trim().split(/\s+/);
  const catRaw = partes[0];
  const subRaw = partes[1];
  const acaoRaw = partes[2];

  if (!catRaw || !subRaw || !acaoRaw) {
    return ctx.reply(
      "<b>Como usar /removerestoque:</b>\n\n" +
        "• Remover 1, 2, 3... itens do início:\n" +
        "  <code>/removerestoque cc_normal black 2</code>\n\n" +
        "• Remover posição específica (ex.: item 1):\n" +
        "  <code>/removerestoque cc_normal black pos 1</code>",
      { parse_mode: "HTML" }
    );
  }

  const cat = normalizarCategoriaEstoque(catRaw);
  const sub = subRaw.toLowerCase();
  const acao = acaoRaw.toLowerCase();
  const dados = carregarPainelDados();
  const lista = dados?.estoque?.[cat]?.[sub];

  if (!Array.isArray(lista) || !lista.length) {
    return ctx.reply(
      `⚠️ Nenhum item encontrado em <b>${cat} / ${sub}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  let resumo = "";

  if (acao === "pos") {
    const idx = Number(partes[3]) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= lista.length) {
      return ctx.reply(
        `❌ Posição inválida. Use um número de <b>1</b> até <b>${lista.length}</b>.`,
        { parse_mode: "HTML" }
      );
    }
    lista.splice(idx, 1);
    resumo = `🗑️ Removido o item <b>#${idx + 1}</b> de <b>${cat} / ${sub}</b>.`;
  } else {
    const qtd = Number(acao);
    if (!Number.isInteger(qtd) || qtd <= 0) {
      return ctx.reply(
        "❌ Informe uma quantidade válida (ex.: <code>1</code>, <code>2</code>, <code>3</code>) ou <code>pos</code>.",
        { parse_mode: "HTML" }
      );
    }
    const removidos = lista.splice(0, qtd);
    resumo = `🗑️ Removido(s) <b>${removidos.length}</b> item(ns) de <b>${cat} / ${sub}</b>.`;
  }

  salvarPainelDados(dados);

  return ctx.reply(
    `${resumo}\n📦 Restante em <b>${cat} / ${sub}</b>: <b>${lista.length}</b>`,
    { parse_mode: "HTML" }
  );
});

bot.command("substituirestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const raw = (ctx.match || "").trim();
  const idxPipe = raw.indexOf("|");
  if (idxPipe === -1) {
    return ctx.reply(
      "<b>Como usar /substituirestoque:</b>\n\n" +
        "<code>/substituirestoque cc_normal black 1 | novo conteudo do item</code>",
      { parse_mode: "HTML" }
    );
  }

  const antesPipe = raw.slice(0, idxPipe).trim();
  const novoConteudo = raw.slice(idxPipe + 1).trim();
  const partes = antesPipe.split(/\s+/);

  const cat = normalizarCategoriaEstoque(partes[0]);
  const sub = (partes[1] || "").toLowerCase();
  const pos = Number(partes[2]) - 1;

  if (!partes[0] || !sub || !Number.isInteger(pos) || pos < 0 || !novoConteudo) {
    return ctx.reply(
      "❌ Formato inválido.\nUse: <code>/substituirestoque cc_normal black 1 | novo conteudo</code>",
      { parse_mode: "HTML" }
    );
  }

  const dados = carregarPainelDados();
  const lista = dados?.estoque?.[cat]?.[sub];

  if (!Array.isArray(lista) || !lista.length) {
    return ctx.reply(
      `⚠️ Nenhum item encontrado em <b>${cat} / ${sub}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  if (pos >= lista.length) {
    return ctx.reply(
      `❌ Posição inválida. Use um número de <b>1</b> até <b>${lista.length}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  const atual = lista[pos];
  lista[pos] =
    typeof atual === "object" && atual !== null
      ? { ...atual, conteudo: novoConteudo, atualizadoEm: new Date().toISOString() }
      : { conteudo: novoConteudo, criadoEm: new Date().toISOString() };

  salvarPainelDados(dados);

  return ctx.reply(
    `♻️ Item <b>#${pos + 1}</b> substituído com sucesso em <b>${cat} / ${sub}</b>.`,
    { parse_mode: "HTML" }
  );
});

       bot.command("setdesc", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const raw = (ctx.match || "").trim();
  if (!raw || !raw.includes("|")) {
    return ctx.reply(
      "<b>Como usar /setdesc:</b>\n\n" +
        "• Uma descrição (ex.: ajuda):\n" +
        "  <code>/setdesc ajuda | Novo texto da ajuda</code>\n\n" +
        "• Várias descrições de uma vez (separe por linha):\n" +
        "  <code>/setdesc ajuda | Texto da ajuda\n" +
        "cat_normal | Descrição CC Normal\n" +
        "cat_full | Descrição CC Full</code>",
      { parse_mode: "HTML" }
    );
  }

  const dados = carregarPainelDados();
  dados.descricoes = dados.descricoes || {};
  dados.catalogos = dados.catalogos || {};

  const linhas = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const salvas = [];

  for (const linha of linhas) {
    const idx = linha.indexOf("|");
    if (idx === -1) continue;

    const chave = linha.slice(0, idx).trim();
    const valor = linha.slice(idx + 1).trim();
    if (!chave || !valor) continue;

    dados.descricoes[chave] = valor;

    if (dados.catalogos[chave] && typeof dados.catalogos[chave] === "object") {
      dados.catalogos[chave].descricao = valor;
    }

    salvas.push(chave);
  }

  if (!salvas.length) {
    return ctx.reply(
      "⚠️ Nenhuma descrição válida encontrada. Use o formato <code>chave | texto</code>.",
      { parse_mode: "HTML" }
    );
  }

  salvarPainelDados(dados);

  return ctx.reply(
    `✅ Descrição(ões) salva(s): <b>${salvas.join(", ")}</b>`,
    { parse_mode: "HTML" }
  );
});

bot.command("addthumb", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const partes = (ctx.match || "").trim().split(/\s+/);
  const chave = (partes[0] || "").toLowerCase().trim();
  const url = (partes[1] || "").trim();

  if (!chave || !url || !/^https?:\/\//i.test(url)) {
    return ctx.reply(
      "<b>Como usar /addthumb:</b>\n\n" +
        "<code>/addthumb santander https://files.catbox.moe/exemplo.png</code>\n\n" +
        "• Informe a palavra-chave (banco, bandeira ou BIN) e o link direto da imagem.",
      { parse_mode: "HTML" }
    );
  }

  const dados = carregarPainelDados();
  if (!dados.thumbnails || typeof dados.thumbnails !== "object") {
    dados.thumbnails = {};
  }

  dados.thumbnails[chave] = url;
  salvarPainelDados(dados);

  return ctx.reply(
    `🖼️ Thumbnail salva!\n• Chave: <code>${chave}</code>\n• URL: <code>${url}</code>`,
    { parse_mode: "HTML" }
  );
});

bot.command("verthumbs", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const dados = carregarPainelDados();
  const thumbs = dados?.thumbnails || {};
  const chaves = Object.keys(thumbs);

  if (!chaves.length) {
    return ctx.reply("🖼️ Nenhuma thumbnail personalizada cadastrada ainda.");
  }

  const linhas = chaves.map((k) => `• <code>${k}</code> → ${thumbs[k]}`);
  return ctx.reply(`🖼️ <b>Thumbnails Cadastradas</b>\n\n${linhas.join("\n")}`, {
    parse_mode: "HTML"
  });
});

  bot.command("removerestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const partes = (ctx.match || "").trim().split(/\s+/);
  const catRaw = partes[0];
  const subRaw = partes[1];
  const acaoRaw = partes[2];

  if (!catRaw || !subRaw || !acaoRaw) {
    return ctx.reply(
      "<b>Como usar /removerestoque:</b>\n\n" +
        "• Remover 1, 2, 3... itens do início:\n" +
        "  <code>/removerestoque cc_normal black 2</code>\n\n" +
        "• Remover posição específica (ex.: item 1):\n" +
        "  <code>/removerestoque cc_normal black pos 1</code>",
      { parse_mode: "HTML" }
    );
  }

  const cat = normalizarCategoriaEstoque(catRaw);
  const sub = subRaw.toLowerCase();
  const acao = acaoRaw.toLowerCase();
  const dados = carregarPainelDados();
  const lista = dados?.estoque?.[cat]?.[sub];

  if (!Array.isArray(lista) || !lista.length) {
    return ctx.reply(
      `⚠️ Nenhum item encontrado em <b>${cat} / ${sub}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  let resumo = "";

  if (acao === "pos") {
    const idx = Number(partes[3]) - 1;
    if (!Number.isInteger(idx) || idx < 0 || idx >= lista.length) {
      return ctx.reply(
        `❌ Posição inválida. Use um número de <b>1</b> até <b>${lista.length}</b>.`,
        { parse_mode: "HTML" }
      );
    }
    lista.splice(idx, 1);
    resumo = `🗑️ Removido o item <b>#${idx + 1}</b> de <b>${cat} / ${sub}</b>.`;
  } else {
    const qtd = Number(acao);
    if (!Number.isInteger(qtd) || qtd <= 0) {
      return ctx.reply(
        "❌ Informe uma quantidade válida (ex.: <code>1</code>, <code>2</code>, <code>3</code>) ou <code>pos</code>.",
        { parse_mode: "HTML" }
      );
    }
    const removidos = lista.splice(0, qtd);
    resumo = `🗑️ Removido(s) <b>${removidos.length}</b> item(ns) de <b>${cat} / ${sub}</b>.`;
  }

  salvarPainelDados(dados);

  return ctx.reply(
    `${resumo}\n📦 Restante em <b>${cat} / ${sub}</b>: <b>${lista.length}</b>`,
    { parse_mode: "HTML" }
  );
});

bot.command("substituirestoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");

  const raw = (ctx.match || "").trim();
  const idxPipe = raw.indexOf("|");
  if (idxPipe === -1) {
    return ctx.reply(
      "<b>Como usar /substituirestoque:</b>\n\n" +
        "<code>/substituirestoque cc_normal black 1 | novo conteudo do item</code>",
      { parse_mode: "HTML" }
    );
  }

  const antesPipe = raw.slice(0, idxPipe).trim();
  const novoConteudo = raw.slice(idxPipe + 1).trim();
  const partes = antesPipe.split(/\s+/);

  const cat = normalizarCategoriaEstoque(partes[0]);
  const sub = (partes[1] || "").toLowerCase();
  const pos = Number(partes[2]) - 1;

  if (!partes[0] || !sub || !Number.isInteger(pos) || pos < 0 || !novoConteudo) {
    return ctx.reply(
      "❌ Formato inválido.\nUse: <code>/substituirestoque cc_normal black 1 | novo conteudo</code>",
      { parse_mode: "HTML" }
    );
  }

  const dados = carregarPainelDados();
  const lista = dados?.estoque?.[cat]?.[sub];

  if (!Array.isArray(lista) || !lista.length) {
    return ctx.reply(
      `⚠️ Nenhum item encontrado em <b>${cat} / ${sub}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  if (pos >= lista.length) {
    return ctx.reply(
      `❌ Posição inválida. Use um número de <b>1</b> até <b>${lista.length}</b>.`,
      { parse_mode: "HTML" }
    );
  }

  const atual = lista[pos];
  lista[pos] =
    typeof atual === "object" && atual !== null
      ? { ...atual, conteudo: novoConteudo, atualizadoEm: new Date().toISOString() }
      : { conteudo: novoConteudo, criadoEm: new Date().toISOString() };

  salvarPainelDados(dados);

  return ctx.reply(
    `♻️ Item <b>#${pos + 1}</b> substituído com sucesso em <b>${cat} / ${sub}</b>.`,
    { parse_mode: "HTML" }
  );
});

bot.command("vercat", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const dados = carregarPainelDados();
  const entradas = Object.entries(dados.catalogos || {});
  if (!entradas.length) {
    return ctx.reply("📚 Nenhum catálogo cadastrado ainda.");
  }
  const texto = entradas
    .map(([chave, info]) => {
      const precoNum = Number(info?.preco ?? 0);
      return `• <code>${chave}</code> — <b>${info?.titulo || chave}</b> (R$ ${Number.isNaN(precoNum) ? "0.00" : precoNum.toFixed(2)})`;
    })
    .join("\n");
  await ctx.reply(`📚 <b>Catálogos Cadastrados</b>\n\n${texto}`, { parse_mode: "HTML" });
});

bot.command("delcat", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const chave = (ctx.match || "").trim();
  if (!chave) return ctx.reply("Use: <code>/delcat chave_catalogo</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  if (!dados.catalogos?.[chave]) {
    return ctx.reply(`⚠️ Catálogo <code>${chave}</code> não encontrado.`, { parse_mode: "HTML" });
  }
  delete dados.catalogos[chave];
  salvarPainelDados(dados);
  await ctx.reply(`🗑️ Catálogo <code>${chave}</code> removido.`, { parse_mode: "HTML" });
});

bot.command("verdesc", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const dados = carregarPainelDados();
  const entradas = Object.entries(dados.descricoes || {});
  if (!entradas.length) {
    return ctx.reply("✏️ Nenhuma descrição personalizada cadastrada ainda.");
  }
  const texto = entradas
    .map(([chave, val]) => `• <code>${chave}</code>: ${val}`)
    .join("\n");
  await ctx.reply(`✏️ <b>Descrições Salvas</b>\n\n${texto}`, { parse_mode: "HTML" });
});

bot.command("deldesc", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const chave = (ctx.match || "").trim();
  if (!chave) return ctx.reply("Use: <code>/deldesc chave_descricao</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  if (!dados.descricoes?.[chave]) {
    return ctx.reply(`⚠️ Descrição <code>${chave}</code> não encontrada.`, { parse_mode: "HTML" });
  }
  delete dados.descricoes[chave];
  salvarPainelDados(dados);
  await ctx.reply(`🗑️ Descrição <code>${chave}</code> removida.`, { parse_mode: "HTML" });
});

bot.command("versaldo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const userId = (ctx.match || "").trim();
  if (!userId) return ctx.reply("Use: <code>/versaldo ID_USUARIO</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  const saldo = Number(dados.saldos?.[userId] || 0);
  await ctx.reply(`💰 Saldo de <code>${userId}</code>: <b>R$ ${saldo.toFixed(2)}</b>`, { parse_mode: "HTML" });
});

bot.command("verpontos", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const userId = (ctx.match || "").trim();
  if (!userId) return ctx.reply("Use: <code>/verpontos ID_USUARIO</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  const pontos = Number(dados.pontos?.[userId] || 0);
  await ctx.reply(`⭐ Pontos de <code>${userId}</code>: <b>${pontos}</b>`, { parse_mode: "HTML" });
});

bot.command("setpontos", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const [userId, ptsRaw] = (ctx.match || "").trim().split(/\s+/);
  const pts = Number(ptsRaw);
  if (!userId || Number.isNaN(pts)) {
    return ctx.reply("Use: <code>/setpontos ID_USUARIO 100</code>", { parse_mode: "HTML" });
  }

  const dados = carregarPainelDados();
  dados.pontos = dados.pontos || {};
  dados.pontos[userId] = pts;
  salvarPainelDados(dados);
  await ctx.reply(`✅ Pontos de <code>${userId}</code> definidos para <b>${pts}</b>.`, { parse_mode: "HTML" });
});

bot.command("adduser", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const userId = (ctx.match || "").trim();
  if (!userId) return ctx.reply("Use: <code>/adduser ID_USUARIO</code>", { parse_mode: "HTML" });

  const dados = carregarPainelDados();
  dados.usuarios = Array.isArray(dados.usuarios) ? dados.usuarios : [];
  if (!dados.usuarios.includes(userId)) {
    dados.usuarios.push(userId);
    salvarPainelDados(dados);
  }
  await ctx.reply(`✅ Usuário <code>${userId}</code> adicionado à lista de disparo (total: <b>${dados.usuarios.length}</b>).`, {
    parse_mode: "HTML"
  });
});

bot.command("listausuarios", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  const dados = carregarPainelDados();
  const lista = Array.isArray(dados.usuarios) ? dados.usuarios : [];
  if (!lista.length) return ctx.reply("👥 Nenhum usuário cadastrado na lista de disparo.");

  await ctx.reply(
    `👥 <b>Usuários no Disparo (${lista.length})</b>\n\n` +
    lista.slice(0, 50).map((id) => `• <code>${id}</code>`).join("\n"),
    { parse_mode: "HTML" }
  );
});

function menuUsuariosAdmin() {
  return new InlineKeyboard()
    .text("💰 Ver Saldo", "adm_ver_saldo")
    .text("➕ Add Saldo", "adm_add_saldo")
    .row()
    .text("⭐ Ver Pontos", "adm_ver_pontos")
    .text("✏️ Set Pontos", "adm_set_pontos")
    .row()
    .text("👤 Add Usuário", "adm_add_user")
    .text("👥 Listar Users", "adm_list_users")
    .row()
    .text("⬅️ Voltar ao Painel", "adm_voltar_menu");
}

function menuSistemaAdmin() {
  return new InlineKeyboard()
    .text("📦 Ver Estoque", "adm_ver_estoque")
    .text("🗑️ Limpar Estoque", "adm_limpar_estoque")
    .row()
    .text("📚 Ver Catálogos", "adm_ver_cats")
    .text("✏️ Ver Descrições", "adm_ver_descs")
    .row()
    .text("📢 Disparo", "adm_disparo_start")
    .text("🚫 Cancelar Etapa", "adm_cancelar_etapa")
    .row()
    .text("⬅️ Voltar ao Painel", "adm_voltar_menu");
}

function menuPrincipalAdminCompleto() {
  return new InlineKeyboard()
    .text("📦 ADD Estoque", "adm_add_estoque")
    .text("📚 Catálogo/Desc", "adm_mudar_catalogo")
    .row()
    .text("👤 Saldo/Pontos", "adm_menu_usuarios")
    .text("⚙️ Mais Ferramentas", "adm_menu_sistema")
    .row()
    .text("🔧 Manutenção", "adm_toggle_manut")
    .text("📖 Guia / Comandos", "adm_guia_menu");
}

bot.command("admin", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply("⛔ Acesso negado.");
  etapaAdmin.delete(ctx.from.id);

  const dados = carregarPainelDados();
  const totalNormal = Object.values(dados.estoque.cc_normal).reduce((acc, arr) => acc + arr.length, 0);
  const totalFull = Object.values(dados.estoque.cc_full).reduce((acc, arr) => acc + arr.length, 0);

  await ctx.reply(
    `🛠️ <b>Painel de Administração</b>\n\n` +
    `• Status: ${dados.manutencao ? "🔴 Em manutenção" : "🟢 Ativo"}\n` +
    `• Estoque CC Normal: <b>${totalNormal}</b>\n` +
    `• Estoque CC Full: <b>${totalFull}</b>\n` +
    `• Catálogos salvos: <b>${Object.keys(dados.catalogos).length}</b>`,
    { parse_mode: "HTML", reply_markup: menuPrincipalAdminCompleto() }
  );
});

bot.callbackQuery("adm_voltar_menu", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  etapaAdmin.delete(ctx.from.id);
  const dados = carregarPainelDados();
  const totalNormal = Object.values(dados.estoque.cc_normal).reduce((acc, arr) => acc + arr.length, 0);
  const totalFull = Object.values(dados.estoque.cc_full).reduce((acc, arr) => acc + arr.length, 0);

  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    `🛠️ <b>Painel de Administração</b>\n\n` +
    `• Status: ${dados.manutencao ? "🔴 Em manutenção" : "🟢 Ativo"}\n` +
    `• Estoque CC Normal: <b>${totalNormal}</b>\n` +
    `• Estoque CC Full: <b>${totalFull}</b>\n` +
    `• Catálogos salvos: <b>${Object.keys(dados.catalogos).length}</b>`,
    { parse_mode: "HTML", reply_markup: menuPrincipalAdminCompleto() }
  );
});

bot.callbackQuery("adm_menu_usuarios", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "👤 <b>Gestão de Usuários, Saldo e Pontos</b>\n\nEscolha uma ação:",
    { parse_mode: "HTML", reply_markup: menuUsuariosAdmin() }
  );
});

bot.callbackQuery("adm_menu_sistema", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  await ctx.editMessageText(
    "⚙️ <b>Ferramentas do Painel</b>\n\nEscolha uma opção:",
    { parse_mode: "HTML", reply_markup: menuSistemaAdmin() }
  );
});

bot.callbackQuery("adm_cancelar_etapa", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  etapaAdmin.delete(ctx.from.id);
  await ctx.answerCallbackQuery({ text: "Etapa cancelada." });
  await ctx.editMessageText(
    "✅ Etapa cancelada. O que já estava salvo continua intacto.",
    { reply_markup: menuPrincipalAdminCompleto() }
  );
});

bot.callbackQuery("adm_ver_estoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  const dados = carregarPainelDados();
  await ctx.reply(`📦 <b>Resumo do Estoque</b>\n\n${listarResumoEstoque(dados)}`, { parse_mode: "HTML" });
});

bot.callbackQuery("adm_limpar_estoque", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "limpar_estoque_alvo" });
  await ctx.reply(
    "🗑️ Envie <b>categoria e subcategoria</b> para limpar.\nExemplo: <code>cc_full ouro</code>",
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_ver_cats", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  const dados = carregarPainelDados();
  const entradas = Object.entries(dados.catalogos || {});
  if (!entradas.length) return ctx.reply("📚 Nenhum catálogo cadastrado ainda.");
  const texto = entradas
    .map(([chave, info]) => {
      const precoNum = Number(info?.preco ?? 0);
      return `• <code>${chave}</code> — <b>${info?.titulo || chave}</b> (R$ ${Number.isNaN(precoNum) ? "0.00" : precoNum.toFixed(2)})`;
    })
    .join("\n");
  await ctx.reply(`📚 <b>Catálogos Cadastrados</b>\n\n${texto}`, { parse_mode: "HTML" });
});

bot.callbackQuery("adm_ver_descs", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  const dados = carregarPainelDados();
  const entradas = Object.entries(dados.descricoes || {});
  if (!entradas.length) return ctx.reply("✏️ Nenhuma descrição personalizada cadastrada ainda.");
  const texto = entradas.map(([chave, val]) => `• <code>${chave}</code>: ${val}`).join("\n");
  await ctx.reply(`✏️ <b>Descrições Salvas</b>\n\n${texto}`, { parse_mode: "HTML" });
});

bot.callbackQuery("adm_ver_saldo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "ver_saldo_user" });
  await ctx.reply("💰 Envie o <b>ID do usuário</b> para consultar o saldo:", { parse_mode: "HTML" });
});

bot.callbackQuery("adm_add_saldo", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "add_saldo_user" });
  await ctx.reply("➕ Envie no formato:\n<code>ID_USUARIO 25.00</code>", { parse_mode: "HTML" });
});

bot.callbackQuery("adm_ver_pontos", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "ver_pontos_user" });
  await ctx.reply("⭐ Envie o <b>ID do usuário</b> para consultar os pontos:", { parse_mode: "HTML" });
});

bot.callbackQuery("adm_set_pontos", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "set_pontos_user" });
  await ctx.reply("✏️ Envie no formato:\n<code>ID_USUARIO 100</code>", { parse_mode: "HTML" });
});

bot.callbackQuery("adm_add_user", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "add_usuario_lista" });
  await ctx.reply("👤 Envie o <b>ID do usuário</b> para adicionar ao disparo:", { parse_mode: "HTML" });
});

bot.callbackQuery("adm_list_users", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  const dados = carregarPainelDados();
  const lista = Array.isArray(dados.usuarios) ? dados.usuarios : [];
  if (!lista.length) return ctx.reply("👥 Nenhum usuário cadastrado na lista de disparo.");
  await ctx.reply(
    `👥 <b>Usuários no Disparo (${lista.length})</b>\n\n` +
    lista.slice(0, 50).map((id) => `• <code>${id}</code>`).join("\n"),
    { parse_mode: "HTML" }
  );
});

bot.callbackQuery("adm_disparo_start", async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCallbackQuery({ text: "Sem permissão.", show_alert: true });
  await ctx.answerCallbackQuery();
  etapaAdmin.set(ctx.from.id, { tipo: "disparo_msg" });
  await ctx.reply("📢 Envie a <b>mensagem de disparo</b> para os usuários cadastrados:", { parse_mode: "HTML" });
});   

}
// FECHA_FOR_UNITARIA
  bot.command("comandos", async (ctx) => {
    if (!isAdmin(ctx)) return;

    const guiaDetalhado = {
      admin: "Abre o Painel de Administração principal com estoque, catálogos e controles.",
      manutencao: "Ativa ou desativa o modo de manutenção do bot.",
      cancelar: "Cancela qualquer etapa ou edição em andamento no painel.",
      addlote: "Adiciona várias contas/itens de uma vez usando --- como separador.",
      disparo: "Envia uma mensagem promocional para todos os usuários salvos no bot.",
      comandos: "Lista todos os comandos registrados no bot e mostra a função de cada um.",
      start: "Inicia o bot e exibe a mensagem/menu principal do usuário."
    };

    const arg = (ctx.match || "").trim().replace(/^\//, "").toLowerCase();

    if (arg) {
      const desc = guiaDetalhado[arg];
      if (desc) {
        return ctx.reply(`📌 <b>/${arg}</b>\n\n${desc}`, { parse_mode: "HTML" });
      }
      return ctx.reply(
        `ℹ️ O comando <b>/${arg}</b> existe no código, mas ainda não tem descrição cadastrada no guia.\n\nUse <code>/comandos</code> para ver a lista completa.`,
        { parse_mode: "HTML" }
      );
    }

    try {
      const arquivo = fs.readFileSync(path.resolve("src/commands.js"), "utf8");
      const encontrados = [...arquivo.matchAll(/bot\.command\(\s*["'`]([^"'`]+)["'`]/g)]
        .map((m) => m[1]);
      const unicos = [...new Set(encontrados)];

      const listaFormatada = unicos
        .map((cmd) => {
          const resumo = guiaDetalhado[cmd] ? ` — ${guiaDetalhado[cmd]}` : "";
          return `• <code>/${cmd}</code>${resumo}`;
        })
        .join("\n");

      await ctx.reply(
        `📋 <b>Todos os Comandos do Bot (${unicos.length})</b>\n\n${listaFormatada}\n\n💡 <i>Dica: digite</i> <code>/comandos nome</code> <i>para ver detalhes de um comando específico.</i>`,
        { parse_mode: "HTML" }
      );
    } catch (err) {
      await ctx.reply("❌ Não foi possível ler a lista de comandos do arquivo.");
    }
  });
}
