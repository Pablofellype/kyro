import type { VercelRequest, VercelResponse } from "@vercel/node";
import { validarSessao } from "../src/servicos/autenticacao.js";
import { ConflitoDadosUsuario, gravarDadosUsuario, lerBackupsDadosUsuario, lerDadosUsuarioComVersao, lerHistoricoDadosUsuario, lerVersaoDadosUsuario, restaurarBackupDadosUsuario, validarItensDadosUsuario, zerarDadosUsuario } from "../src/servicos/dadosUsuario.js";
import { configurarCors } from "./cors.js";
import { lerMudancasDadosUsuario, validarResumosDados, resumosDosItensDados } from "../src/servicos/dadosUsuario.js";

function tokenDaRequisicao(req: VercelRequest): string {
  const valor = req.headers.authorization;
  return typeof valor === "string" && valor.startsWith("Bearer ") ? valor.slice(7).trim() : "";
}

function clienteDaRequisicao(req: VercelRequest): string | null {
  const valor = req.headers["x-niko-cliente"];
  return typeof valor === "string" ? valor : null;
}

async function avisarGatewayDados(usuarioId: number, versao: string): Promise<void> {
  const base = (process.env.KYRO_GATEWAY_URL ?? "").trim().replace(/\/+$/, "");
  const segredo = process.env.KYRO_GATEWAY_SECRET?.trim();
  if (!base || !segredo) return;
  try {
    await fetch(`${base}/gateway/dados/alterado`, {
      method: "POST",
      headers: {
        "x-kyro-gateway-secret": segredo,
        "x-kyro-user-id": String(usuarioId),
        "x-kyro-dados-versao": versao,
      },
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // O WebSocket mantem um fallback HTTP espaçado caso o gateway esteja indisponivel.
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!configurarCors(req, res)) return res.status(403).json({ erro: "origem_nao_permitida" });
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method === "OPTIONS") return res.status(204).end();

  const token = tokenDaRequisicao(req);
  const usuario = token ? await validarSessao(token) : null;
  if (!usuario) return res.status(401).json({ erro: "nao_autenticado" });

  try {
    if (req.method === "POST" && req.query.acao === "sincronizar") {
      return res.status(200).json(await lerMudancasDadosUsuario(usuario.id, validarResumosDados(req.body?.resumos)));
    }
    if (req.method === "GET") {
      if (req.query.acao === "historico") {
        const limite = typeof req.query.limite === "string" ? Number(req.query.limite) : 30;
        return res.status(200).json({ registros: await lerHistoricoDadosUsuario(usuario.id, limite) });
      }
      if (req.query.acao === "backups") {
        const limite = typeof req.query.limite === "string" ? Number(req.query.limite) : 30;
        return res.status(200).json({ backups: await lerBackupsDadosUsuario(usuario.id, limite) });
      }
      const desde = typeof req.query.desde === "string" ? req.query.desde : "";
      if (desde) {
        const versao = await lerVersaoDadosUsuario(usuario.id);
        if (desde === versao) return res.status(200).json({ alterado: false, versao });
      }
      const atual = await lerDadosUsuarioComVersao(usuario.id);
      return res.status(200).json({ alterado: true, ...atual });
    }

    if (req.method === "POST" && req.query.acao === "zerar") {
      if (req.body?.confirmacao !== "APAGAR") return res.status(400).json({ erro: "confirmacao_invalida" });
      const versao = typeof req.body.versao === "string" ? req.body.versao : null;
      const novaVersao = await zerarDadosUsuario(usuario.id, versao, clienteDaRequisicao(req));
      await avisarGatewayDados(usuario.id, novaVersao);
      return res.status(200).json({ ok: true, versao: novaVersao });
    }

    if (req.method === "POST" && req.query.acao === "restaurar") {
      const corpo = req.body && typeof req.body === "object" ? req.body : {};
      const id = typeof corpo.id === "number" ? corpo.id : Number(corpo.id);
      const versao = typeof corpo.versao === "string" ? corpo.versao : null;
      const novaVersao = await restaurarBackupDadosUsuario(usuario.id, id, versao, clienteDaRequisicao(req));
      await avisarGatewayDados(usuario.id, novaVersao);
      return res.status(200).json({ ok: true, versao: novaVersao });
    }

    if (req.method === "POST") {
      const corpo = req.body && typeof req.body === "object" ? req.body : {};
      const versao = typeof corpo.versao === "string" ? corpo.versao : null;
      const itens = validarItensDadosUsuario(corpo.itens);
      const novaVersao = await gravarDadosUsuario(usuario.id, itens, versao, clienteDaRequisicao(req));
      await avisarGatewayDados(usuario.id, novaVersao);
      return res.status(200).json({ ok: true, versao: novaVersao, resumos: resumosDosItensDados(itens) });
    }

    return res.status(405).json({ erro: "metodo_nao_permitido" });
  } catch (erro) {
    if (erro instanceof ConflitoDadosUsuario) return res.status(409).json({ erro: "conflito_sincronizacao", versao: erro.versao, dados: erro.dados });
    return res.status(400).json({ erro: (erro as Error).message });
  }
}
