import fs from "fs/promises";
import path from "path";

export function registrarComandoAplicar(bot, adminIds = []) {
  bot.command("aplicar", async (ctx) => {
    const listaAdmins = Array.isArray(adminIds)
      ? adminIds.map((id) => String(id).trim()).filter(Boolean)
      : [];

    const userId = String(ctx.from?.id || "").trim();
    if (listaAdmins.length > 0 && !listaAdmins.includes(userId)) {
      return ctx.reply("Sem permissão para usar /aplicar.");
    }

    const textoCru = (ctx.match || "").trim();
    const partes = textoCru.split("|").map((p) => p.trim());

    if (partes.length < 3) {
      return ctx.reply(
        "Use: /aplicar caminho/arquivo.js | trecho antigo | trecho novo"
      );
    }

    const [caminhoRelativo, trechoAntigo, ...restoNovo] = partes;
    const trechoNovo = restoNovo.join(" | ").trim();

    if (!caminhoRelativo || !trechoAntigo || !trechoNovo) {
      return ctx.reply("Preencha arquivo, trecho antigo e trecho novo.");
    }

    const raizProjeto = path.resolve(process.cwd());
    const caminhoResolvido = path.resolve(raizProjeto, caminhoRelativo);

    if (!caminhoResolvido.startsWith(raizProjeto + path.sep)) {
      return ctx.reply("Caminho inválido fora da pasta do projeto.");
    }

    try {
      const conteudoAtual = await fs.readFile(caminhoResolvido, "utf8");

      if (!conteudoAtual.includes(trechoAntigo)) {
        return ctx.reply("Não encontrei o trecho antigo exato no arquivo.");
      }

      const conteudoAtualizado = conteudoAtual.replace(
        trechoAntigo,
        trechoNovo
      );

      await fs.writeFile(caminhoResolvido, conteudoAtualizado, "utf8");
      return ctx.reply(`Aplicado com sucesso em ${caminhoRelativo}.`);
    } catch (err) {
      return ctx.reply(`Erro ao aplicar: ${err.message}`);
    }
  });
}

