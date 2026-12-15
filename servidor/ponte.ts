import { alterarAtivoUsuario, alterarPermissaoAderencias, alterarPerfilProfissional, alterarPerfilUsuario, cancelarConviteUsuario, criarConviteUsuario, excluirUsuario, garantirPerfilProfissional, getDb, loginUsuario, listarConvitesPendentes, listarUsuarios, redefinirSenhaComToken, reenviarConviteUsuario, solicitarRedefinicaoSenha, urlPublicaDoAmbiente, validarSessao, logoutSessao } from "../src/servicos/autenticacao.ts";
import { ConflitoDadosUsuario, gravarDadosUsuario, lerBackupsDadosUsuario, lerDadosUsuarioComVersao, lerHistoricoDadosUsuario, lerVersaoDadosUsuario, restaurarBackupDadosUsuario, validarItensDadosUsuario, zerarDadosUsuario } from "../src/servicos/dadosUsuario.ts";
import type { Plugin, Connect } from "./tiposVite.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { listarProvedores, salvarProvedor, removerProvedor, testarProvedor, conversar, validarMensagens, validarFerramentas } from "./ia.ts";
import { lerConsumo, usoOficial } from "./consumo.ts";
import { lerUltimaVersao } from "./atualizacoes.ts";
import { lerTudo, gravar, backupManual, zerarBanco, reservarConfirmacao } from "./banco.ts";
import { pedirMidia } from "./midia.ts";
import { pedirJanelas } from "./janelas.ts";
import { configPublica, estadoConexoes, lerConexao, salvarChaveConexao, removerChaveConexao, removerTodasAsChavesDeConexao, servicoValido, chaveDe } from "./conexoes.ts";
import { buscarGmail, criarRascunhoGmail, enviarGmail } from "./gmail.ts";
import { lerAgendaGoogle } from "./agendaGoogle.ts";
import { lerCotacoes, lerCotacoesImportados } from "./cotacoes.ts";
import { lerAudio, lerNivelDaSaida, definirVolume, definirMudo, ajustarSessao, lerTema, lerIniciar, definirTema, abrirFerramenta, agirNaEnergia, lerBandeja, abrirDaBandeja, pastaDaBandeja, encerrarDaBandeja, listarApps, iconesDeApps, abrirApp, appDaJanela, abrirComandoDoSistema } from "./controleRapido.ts";
import { ocrDaRequisicao } from "./ocr.ts";
import { receberEventoDoGancho, ehRotaDoGancho, ouvirEventos, decidirPedido, estadoDaInstalacao, previaDaInstalacao, removerGanchos, abrirProjeto, trazerTerminal, terminalNaFrente, ehRotaDaStatus, receberStatusDoClaude } from "./claude.ts";
import { buscarNaWeb, lerPagina } from "./web.ts";
import {
  CAMINHO_DO_WEBHOOK, abrirConversa, definirFiltrosDoWhatsapp, desconectarWhatsapp, enviarMensagem, esquecerWhatsapp, estadoDoWhatsapp, fecharConversa, ignorarConversa,
  agendarMensagem, apagarMensagem, cancelarAgendada, comWhatsappUsuario, editarMensagem, enviarArquivoNoWhatsapp, historicoDaConversa, iniciarWhatsapp, instalarWhatsapp, ligarWhatsapp,
  limparRastros, listarAgendadas, midiaDaMensagem, novidadesDoWhatsapp, rastrosDoWhatsapp, receberWebhookDoWhatsapp,
  cancelarMensagemAutomatica, criarMensagemAutomatica, listarMensagensAutomaticas, participantesDasMensagensAutomaticas,
} from "./whatsapp/whatsapp.ts";
import { ehRotaDeAgente, receberEventoDeAgente, estadoDosAgentes, instalarAgente, previaDoAgente, removerAgente } from "./agentesDeCodigo.ts";
import { listarArquivos, receberArquivo, enviarConteudo, excluirArquivo, excluirArquivosDaMateria, baixarArquivo, abrirArquivoNoPrograma, exportarParaDownloads } from "./arquivos.ts";
import { tipoDoComputador, estadoDoSistema, listarRedes, listarBluetooth, lerComputador, conectarRede, esquecerRede, desconectarRede, definirBrilho, definirRadio, abrirConfiguracoesDoSistema } from "./sistema.ts";
import { instalarSincroniaTempoReal, notificarDadosUsuarioAlterados } from "./sincroniaTempoReal.ts";
import { lerMudancasDadosUsuario, validarResumosDados, resumosDosItensDados } from "../src/servicos/dadosUsuario.ts";
import { configuracaoSalva, executarAderencias, enviarAderencia, navegadorDeAderenciasDisponivel, salvarConfiguracaoAderencias, testarAderencia } from "./aderencias.ts";
import { aplicarRascunhoAderencias, type RascunhoAderencias } from "../src/modulos/escritorio/edicaoAderencias.ts";
import { comUsuarioLocal } from "./escopoUsuario.ts";
import { tratarAplicativosEmpresa } from "../src/servicos/aplicativosEmpresa.ts";
import { responderArquivoProposta } from "../src/servicos/propostasAplicativos.ts";
import { criarInventarioLocal } from "./inventarioLocal.ts";

const LIMITE_CORPO = 24 * 1024 * 1024;

function lerCorpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolver, rejeitar) => {
    let tamanho = 0;
    const partes: Buffer[] = [];
    req.on("data", (p: Buffer) => {
      tamanho += p.length;
      if (tamanho > LIMITE_CORPO) {
        rejeitar(new Error("corpo_grande"));
        req.destroy();
        return;
      }
      partes.push(p);
    });
    req.on("end", () => {
      try {
        const corpo: unknown = partes.length ? JSON.parse(Buffer.concat(partes).toString("utf8")) : {};
        if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) throw new Error("json_invalido");
        resolver(corpo as Record<string, unknown>);
      } catch {
        rejeitar(new Error("json_invalido"));
      }
    });
    req.on("error", rejeitar);
  });
}

function lerBytes(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolver, rejeitar) => {
    const partes: Buffer[] = [];
    let tamanho = 0;
    req.on("data", (parte: Buffer) => {
      tamanho += parte.length;
      if (tamanho <= LIMITE_CORPO) partes.push(parte);
      else req.destroy();
    });
    req.on("end", () => (tamanho > LIMITE_CORPO ? rejeitar(new Error("corpo_grande")) : resolver(Buffer.concat(partes))));
    req.on("error", rejeitar);
  });
}

function responder(res: ServerResponse, status: number, dados: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.end(JSON.stringify(dados));
}

const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostDaRequisicao(req: IncomingMessage): string {
  const host = req.headers.host ?? "";
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return "";
  }
}

function ipPrivado(hostname: string): boolean {
  if (hostname === "::1" || hostname === "[::1]" || hostname.startsWith("fc") || hostname.startsWith("fd")) return true;
  const partes = hostname.split(".").map(Number);
  if (partes.length !== 4 || partes.some((parte) => !Number.isInteger(parte) || parte < 0 || parte > 255)) return false;
  const [a, b] = partes;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a === 169 && b === 254;
}

function hostLocal(req: IncomingMessage): boolean {
  const hostname = hostDaRequisicao(req);
  return HOSTS_LOCAIS.has(hostname) || ipPrivado(hostname);
}

function origemConfiavel(req: IncomingMessage): boolean {
  if (req.headers["x-niko"] !== "1") return false;
  const token = process.env.NIKO_TOKEN;
  if (token && req.headers["x-niko-token"] !== token) return false;
  const origem = req.headers.origin;
  if (!origem) return true;
  try {
    const host = new URL(origem).hostname;
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "tauri.localhost") return true;
    return ipPrivado(host) && host === hostDaRequisicao(req);
  } catch {
    return false;
  }
}

function tokenDaRequisicao(req: IncomingMessage): string {
  const valor = req.headers.authorization;
  return typeof valor === "string" && valor.startsWith("Bearer ") ? valor.slice(7).trim() : "";
}

function clienteDaRequisicao(req: IncomingMessage): string | null {
  const valor = req.headers["x-niko-cliente"];
  return typeof valor === "string" ? valor : null;
}

function bancoDaRequisicao(req: IncomingMessage): string {
  const base = String(req.headers["x-niko-banco"] ?? "").trim();
  const usuarioId = typeof req.headers["x-kyro-user-id"] === "string" ? req.headers["x-kyro-user-id"].trim() : "";
  // O banco antigo continua sendo o banco do dono. Cada outro usuário do
  // aplicativo nativo recebe um arquivo próprio, mesmo quando usa a ponte
  // local no mesmo computador.
  if (!/^\d+$/.test(usuarioId) || usuarioId === "1") return base;
  const prefixo = base ? `${base.slice(0, 10)}-` : "";
  return `${prefixo}u${usuarioId}`.slice(0, 20);
}

function origemDaRequisicao(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? hostDaRequisicao(req) ?? "local";
}

function urlPublicaDaPonte(req: IncomingMessage): string {
  return urlPublicaDoAmbiente() || `http://${hostDaRequisicao(req)}`;
}

const ACOES_ADERENCIA = ["estado", "testar", "enviar", "executar", "configuracao", "salvar-rotina", "registrar-resultado", "mensagens-automaticas"] as const;
type AcaoAderencia = typeof ACOES_ADERENCIA[number];
type AcaoWhatsappRemota = "estado" | "novidades" | "midia" | "enviar-arquivo" | "historico" | "abrir" | "fechar" | "enviar" | "editar" | "apagar" | "rastros" | "limpar-rastros" | "agendadas" | "agendar" | "cancelar-agendada" | "ligar" | "filtros" | "ignorar" | "desconectar" | "esquecer";

function acaoAderencia(caminho: string, prefixo: string): AcaoAderencia | null {
  const acao = caminho.startsWith(prefixo) ? caminho.slice(prefixo.length) : "";
  return ACOES_ADERENCIA.find((valida) => valida === acao) ?? null;
}

function usuarioDaAderencia(req: IncomingMessage) {
  return typeof req.headers["x-kyro-user-id"] === "string" ? req.headers["x-kyro-user-id"] : undefined;
}

async function autorizarMensagensAutomaticas(req: IncomingMessage, res: ServerResponse) {
  const token = tokenDaRequisicao(req);
  const usuario = token ? await validarSessao(token) : null;
  if (!usuario) responder(res, 401, { erro: "nao_autenticado" });
  else if (usuario.perfil !== "dono" && !(usuario.perfil === "gerencia" && usuario.roboAderencias)) responder(res, 403, { erro: "permissao_negada" });
  else return String(usuario.id);
}

async function atenderMensagensAutomaticas(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET" && req.method !== "POST") return responder(res, 405, { erro: "metodo_nao_permitido" });
  try {
    await iniciarWhatsapp();
    if (estadoDoWhatsapp().vinculo !== "conectado") return responder(res, 409, { erro: "agenda_whatsapp_desconectado" });
    if (req.method === "GET") return responder(res, 200, await listarMensagensAutomaticas());
    const corpo = await lerCorpo(req);
    if (corpo.operacao === "participantes") return responder(res, 200, await participantesDasMensagensAutomaticas(corpo.jid));
    if (corpo.operacao === "agendar") return responder(res, 201, await criarMensagemAutomatica(corpo));
    if (corpo.operacao === "cancelar") return responder(res, 200, await cancelarMensagemAutomatica(corpo.id));
    return responder(res, 400, { erro: "acao_invalida" });
  } catch (erro) {
    return responder(res, 400, { erro: (erro as Error).message });
  }
}

async function atenderAderencia(req: IncomingMessage, res: ServerResponse, acao: AcaoAderencia, usuarioId = usuarioDaAderencia(req)) {
  return await comWhatsappUsuario(usuarioId, async () => {
    if (acao === "mensagens-automaticas") return atenderMensagensAutomaticas(req, res);
    if (acao === "estado") return responder(res, 200, { disponivel: true, navegador: navegadorDeAderenciasDisponivel() });
    if (acao === "configuracao" && req.method === "GET") return responder(res, 200, { configuracao: configuracaoSalva(usuarioId) });
    if (req.method !== "POST") return responder(res, 405, { erro: "metodo_nao_permitido" });
    const corpo = await lerCorpo(req);
    if (acao === "configuracao") return responder(res, 200, { configuracao: salvarConfiguracaoAderencias(corpo.configuracao, usuarioId) });
    if (acao === "salvar-rotina") {
      const rascunho = corpo.rascunho as RascunhoAderencias | undefined;
      if (!rascunho?.grupo || typeof rascunho.grupo.id !== "string") return responder(res, 400, { erro: "rotina_invalida" });
      const proxima = aplicarRascunhoAderencias(configuracaoSalva(usuarioId), rascunho);
      return responder(res, 200, { configuracao: salvarConfiguracaoAderencias(proxima, usuarioId) });
    }
    const grupoId = typeof corpo.grupoId === "string" && corpo.grupoId ? corpo.grupoId : undefined;
    if (acao === "registrar-resultado") {
      if (!grupoId || !corpo.resultado || typeof corpo.resultado !== "object") return responder(res, 400, { erro: "resultado_invalido" });
      const atual = configuracaoSalva(usuarioId);
      if (!atual.grupos.some((grupo) => grupo.id === grupoId)) return responder(res, 200, { configuracao: atual });
      const grupos = atual.grupos.map((grupo) => grupo.id === grupoId ? { ...grupo, ultimoResultado: corpo.resultado } : grupo);
      return responder(res, 200, { configuracao: salvarConfiguracaoAderencias({ ...atual, grupos }, usuarioId) });
    }
    if (acao === "testar") return responder(res, 200, await testarAderencia(corpo.planilha));
    const configuracao = corpo.configuracao ?? (grupoId ? configuracaoSalva(usuarioId) : undefined);
    if (acao === "enviar") return responder(res, 200, await enviarAderencia(configuracao, corpo.planilha, grupoId));
    await iniciarWhatsapp();
    return responder(res, 200, await executarAderencias(configuracao, grupoId));
  });
}

async function encaminharPelaApiPublica(
  req: IncomingMessage,
  res: ServerResponse,
  servico: "aderencias" | "whatsapp",
  acao: AcaoAderencia | AcaoWhatsappRemota,
) {
  const token = tokenDaRequisicao(req);
  if (!token) return responder(res, 401, { erro: "nao_autenticado" });
  const url = new URL(`/api/${servico}`, "https://kyro-drab.vercel.app");
  const consulta = new URL(req.url ?? "/", "http://localhost");
  for (const [chave, valor] of consulta.searchParams) url.searchParams.set(chave, valor);
  url.searchParams.set("acao", acao);
  try {
    const binario = acao === "enviar-arquivo";
    const corpo = req.method === "POST"
      ? binario ? new Uint8Array(await lerBytes(req)) : JSON.stringify(await lerCorpo(req))
      : undefined;
    const resposta = await fetch(url, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(corpo ? { "content-type": binario ? String(req.headers["content-type"] ?? "application/octet-stream") : "application/json" } : {}),
      },
      body: corpo,
      redirect: "error",
      signal: AbortSignal.timeout(55_000),
    });
    res.statusCode = resposta.status;
    res.setHeader("content-type", resposta.headers.get("content-type") ?? "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    return res.end(Buffer.from(await resposta.arrayBuffer()));
  } catch {
    return responder(res, 502, { erro: "gateway_remoto_indisponivel" });
  }
}

async function encaminharAderenciaRemota(req: IncomingMessage, res: ServerResponse, acao: AcaoAderencia, usuarioId = usuarioDaAderencia(req)) {
  const base = (process.env.KYRO_GATEWAY_URL || process.env.VITE_GATEWAY_URL)?.trim().replace(/\/+$/, "");
  const segredo = process.env.KYRO_GATEWAY_SECRET?.trim();
  if (acao === "estado" && req.method !== "GET") return responder(res, 405, { erro: "metodo_nao_permitido" });
  if (acao !== "estado" && req.method !== "GET" && req.method !== "POST") return responder(res, 405, { erro: "metodo_nao_permitido" });
  if (!base || !segredo) return encaminharPelaApiPublica(req, res, "aderencias", acao);
  try {
    const url = new URL(`/gateway/aderencias/${acao}`, base);
    const enviaCorpo = req.method === "POST";
    const corpo = enviaCorpo ? await lerCorpo(req) : undefined;
    const resposta = await fetch(url, {
      method: req.method,
      headers: {
        "x-kyro-gateway-secret": segredo,
        ...(usuarioId ? { "x-kyro-user-id": usuarioId } : {}),
        ...(enviaCorpo ? { "content-type": "application/json" } : {}),
      },
      body: enviaCorpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(55_000),
    });
    const texto = await resposta.text();
    res.statusCode = resposta.status;
    res.setHeader("content-type", resposta.headers.get("content-type") ?? "application/json; charset=utf-8");
    return res.end(texto);
  } catch {
    return responder(res, 502, { erro: "gateway_remoto_indisponivel" });
  }
}

async function atenderWhatsappRemoto(req: IncomingMessage, res: ServerResponse, acao: AcaoWhatsappRemota, desde = 0) {
  const usuarioId = typeof req.headers["x-kyro-user-id"] === "string" ? req.headers["x-kyro-user-id"] : undefined;
  return await comWhatsappUsuario(usuarioId, async () => {
    const leitura = acao === "estado" || acao === "novidades" || acao === "midia" || acao === "historico" || acao === "rastros" || acao === "agendadas";
    if (req.method !== (leitura ? "GET" : "POST")) return responder(res, 405, { erro: "metodo_nao_permitido" });
    if (acao === "estado") {
      // O primeiro ciclo também carrega o histórico e pode levar mais tempo
      // que o limite da API da Vercel. O estado deve responder imediatamente;
      // a próxima consulta encontrará as conversas já carregadas.
      void iniciarWhatsapp().catch(() => undefined);
      return responder(res, 200, estadoDoWhatsapp());
    }
    if (acao === "novidades") return responder(res, 200, novidadesDoWhatsapp(desde));
    const url = new URL(req.url ?? "/", "http://localhost");
    if (acao === "midia") {
      const midia = await midiaDaMensagem(url.searchParams.get("jid"), url.searchParams.get("id"));
      res.statusCode = 200;
      res.setHeader("content-type", midia.tipo);
      res.setHeader("cache-control", "no-store");
      return res.end(midia.bytes);
    }
    if (acao === "historico") return responder(res, 200, await historicoDaConversa(url.searchParams.get("jid"), url.searchParams.get("deslocamento"), url.searchParams.get("busca")));
    if (acao === "rastros") return responder(res, 200, rastrosDoWhatsapp());
    if (acao === "agendadas") return responder(res, 200, await listarAgendadas());
    if (acao === "enviar-arquivo") return responder(res, 200, await enviarArquivoNoWhatsapp(req, url.searchParams));
    const corpo = await lerCorpo(req);
    if (acao === "ligar") return responder(res, 200, ligarWhatsapp(corpo.ligado === true));
    if (acao === "filtros") return responder(res, 200, definirFiltrosDoWhatsapp(corpo));
    if (acao === "ignorar") return responder(res, 200, ignorarConversa(corpo.jid, corpo.ignorar));
    if (acao === "abrir") return responder(res, 200, await abrirConversa(corpo.jid));
    if (acao === "fechar") return responder(res, 200, fecharConversa(corpo.jid));
    if (acao === "enviar") return responder(res, 200, await enviarMensagem(corpo.jid, corpo.texto));
    if (acao === "editar") return responder(res, 200, await editarMensagem(corpo.jid, corpo.id, corpo.texto));
    if (acao === "apagar") return responder(res, 200, await apagarMensagem(corpo.jid, corpo.id));
    if (acao === "limpar-rastros") return responder(res, 200, limparRastros());
    if (acao === "agendar") return responder(res, 200, await agendarMensagem(corpo.jid, corpo.texto, corpo.quando));
    if (acao === "cancelar-agendada") return responder(res, 200, await cancelarAgendada(corpo.id));
    if (acao === "esquecer") return responder(res, 200, await esquecerWhatsapp());
    return responder(res, 200, await desconectarWhatsapp());
  });
}

async function encaminharWhatsappRemoto(req: IncomingMessage, res: ServerResponse, acao: AcaoWhatsappRemota, desde = 0) {
  const base = (process.env.KYRO_GATEWAY_URL || process.env.VITE_GATEWAY_URL)?.trim().replace(/\/+$/, "");
  const segredo = (process.env.KYRO_GATEWAY_SECRET || process.env.NIKO_GATEWAY_SECRET)?.trim();
  const leitura = acao === "estado" || acao === "novidades" || acao === "midia" || acao === "historico" || acao === "rastros" || acao === "agendadas";
  if (req.method !== (leitura ? "GET" : "POST")) return responder(res, 405, { erro: "metodo_nao_permitido" });
  if (!base || !segredo) return encaminharPelaApiPublica(req, res, "whatsapp", acao);
  try {
    const url = new URL(`/gateway/whatsapp/${acao}`, base);
    const consulta = new URL(req.url ?? "/", "http://localhost");
    for (const [chave, valor] of consulta.searchParams) if (chave !== "acao") url.searchParams.set(chave, valor);
    if (acao === "novidades") url.searchParams.set("desde", String(Math.max(0, Math.floor(desde))));
    const binario = acao === "midia" || acao === "enviar-arquivo";
    const corpo = binario ? await lerBytes(req) : (leitura ? undefined : await lerCorpo(req));
    const resposta = await fetch(url, {
      method: req.method,
      headers: {
        "x-kyro-gateway-secret": segredo,
        ...(typeof req.headers["x-kyro-user-id"] === "string" ? { "x-kyro-user-id": req.headers["x-kyro-user-id"] } : {}),
        ...(binario ? { "content-type": String(req.headers["content-type"] ?? "application/octet-stream") } : leitura ? {} : { "content-type": "application/json" }),
      },
      body: (binario ? corpo : leitura ? undefined : JSON.stringify(corpo)) as unknown as BodyInit | undefined,
      signal: AbortSignal.timeout(30_000),
    });
    res.statusCode = resposta.status;
    res.setHeader("content-type", resposta.headers.get("content-type") ?? "application/json; charset=utf-8");
    if (acao === "midia") return res.end(Buffer.from(await resposta.arrayBuffer()));
    return res.end(await resposta.text());
  } catch {
    return responder(res, 502, { erro: "gateway_remoto_indisponivel" });
  }
}

export async function rotas(req: Parameters<Connect.NextHandleFunction>[0], res: ServerResponse,
  proximo: Parameters<Connect.NextHandleFunction>[2], inventarioLocal?: ReturnType<typeof criarInventarioLocal>) {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/api/health") {
    if (!hostLocal(req) || !origemConfiavel(req)) return responder(res, 403, { ok: false, erro: "origem_nao_permitida" });
    if (req.method === "OPTIONS") return responder(res, 204, {});
    if (req.method !== "GET") return responder(res, 405, { ok: false, erro: "metodo_nao_permitido" });
    try {
      const sql = getDb();
      await sql`SELECT 1 AS ok`;
      return responder(res, 200, { ok: true, api: "ok", banco: "ok", data: new Date().toISOString() });
    } catch {
      return responder(res, 503, { ok: false, api: "ok", banco: "indisponivel", erro: "banco_indisponivel" });
    }
  }

  if (url.pathname === "/api/auth") {
    if (!hostLocal(req) || !origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
    const acao = url.searchParams.get("acao") || "verificar";
    try {
      if (["convite", "convites", "usuarios", "usuario"].includes(acao)) await garantirPerfilProfissional();
      if (req.method === "POST" && acao === "login") {
        const corpo = await lerCorpo(req);
        const email = typeof corpo.email === "string" ? corpo.email.trim() : "";
        const senha = typeof corpo.senha === "string" ? corpo.senha : "";
        if (!email || !senha) return responder(res, 400, { sucesso: false, erro: "E-mail e senha são obrigatórios." });
        try {
          await garantirPerfilProfissional();
        } catch {
          return responder(res, 503, { sucesso: false, erro: "banco_nao_atualizado" });
        }
        const resultado = await loginUsuario(email, senha, origemDaRequisicao(req));
        if (!resultado.sucesso) return responder(res, 401, resultado);
        return responder(res, 200, resultado);
      }
      if (req.method === "POST" && acao === "recuperar") {
        const corpo = await lerCorpo(req);
        try {
          await solicitarRedefinicaoSenha(typeof corpo.email === "string" ? corpo.email : "", urlPublicaDaPonte(req));
          return responder(res, 200, { sucesso: true, mensagem: "Se o e-mail estiver autorizado, enviaremos um link para redefinir a senha." });
        } catch {
          return responder(res, 503, { sucesso: false, erro: "NÃ£o foi possÃ­vel enviar o e-mail agora." });
        }
      }
      if (req.method === "POST" && acao === "redefinir") {
        const corpo = await lerCorpo(req);
        try {
          return responder(res, 200, await redefinirSenhaComToken(typeof corpo.token === "string" ? corpo.token : "", typeof corpo.senha === "string" ? corpo.senha : ""));
        } catch (erro) {
          return responder(res, 400, { sucesso: false, erro: (erro as Error).message });
        }
      }
      const tokenAtual = tokenDaRequisicao(req);
      const usuarioAtual = tokenAtual ? await validarSessao(tokenAtual) : null;
      if (req.method === "POST" && acao === "convite") {
        if (!usuarioAtual || usuarioAtual.perfil !== "dono") return responder(res, 403, { erro: "permissao_negada" });
        const corpo = await lerCorpo(req);
        try {
          if (corpo.operacao === "reenviar" || corpo.operacao === "cancelar") {
            if (corpo.operacao === "reenviar") await reenviarConviteUsuario(usuarioAtual, typeof corpo.email === "string" ? corpo.email : "", urlPublicaDaPonte(req));
            else await cancelarConviteUsuario(usuarioAtual, typeof corpo.email === "string" ? corpo.email : "");
          } else {
            await criarConviteUsuario(usuarioAtual, typeof corpo.email === "string" ? corpo.email : "", typeof corpo.nome === "string" ? corpo.nome : "", urlPublicaDaPonte(req), {
              perfil: "gerencia",
              cargo: typeof corpo.cargo === "string" ? corpo.cargo : "",
              setor: typeof corpo.setor === "string" ? corpo.setor : "",
              telefone: typeof corpo.telefone === "string" ? corpo.telefone : "",
              powerBiRelatorios: corpo.powerBiRelatorios,
            });
          }
          return responder(res, 200, { sucesso: true, mensagem: "Convite enviado." });
        } catch (erro) {
          return responder(res, 400, { sucesso: false, erro: (erro as Error).message });
        }
      }
      if (req.method === "GET" && acao === "usuarios") {
        if (!usuarioAtual || usuarioAtual.perfil !== "dono") return responder(res, 403, { erro: "permissao_negada" });
        try {
          return responder(res, 200, { usuarios: await listarUsuarios(usuarioAtual) });
        } catch (erro) {
          return responder(res, 400, { erro: (erro as Error).message });
        }
      }
      if (req.method === "GET" && acao === "convites") {
        if (!usuarioAtual || usuarioAtual.perfil !== "dono") return responder(res, 403, { erro: "permissao_negada" });
        return responder(res, 200, { convites: await listarConvitesPendentes(usuarioAtual) });
      }
      if (req.method === "POST" && acao === "usuario") {
        if (!usuarioAtual || usuarioAtual.perfil !== "dono") return responder(res, 403, { erro: "permissao_negada" });
        const corpo = await lerCorpo(req);
        try {
          if (corpo.operacao === "excluir") return responder(res, 200, { sucesso: true, usuario: await excluirUsuario(usuarioAtual, Number(corpo.id)) });
          if (corpo.perfilProfissional === true) {
            let atualizado = await alterarPerfilProfissional(usuarioAtual, Number(corpo.id), {
              cargo: typeof corpo.cargo === "string" ? corpo.cargo : "",
              setor: typeof corpo.setor === "string" ? corpo.setor : "",
              telefone: typeof corpo.telefone === "string" ? corpo.telefone : "",
              powerBiRelatorios: typeof corpo.perfil === "string" ? undefined : corpo.powerBiRelatorios,
            });
            if (typeof corpo.perfil === "string") atualizado = await alterarPerfilUsuario(usuarioAtual, Number(corpo.id), corpo.perfil);
            return responder(res, 200, { sucesso: true, usuario: atualizado });
          }
          if (typeof corpo.perfil === "string") return responder(res, 200, { sucesso: true, usuario: await alterarPerfilUsuario(usuarioAtual, Number(corpo.id), corpo.perfil) });
          if (typeof corpo.roboAderencias === "boolean") return responder(res, 200, { sucesso: true, usuario: await alterarPermissaoAderencias(usuarioAtual, Number(corpo.id), corpo.roboAderencias === true) });
          return responder(res, 200, { sucesso: true, usuario: await alterarAtivoUsuario(usuarioAtual, Number(corpo.id), corpo.ativo === true) });
        } catch (erro) {
          return responder(res, 400, { sucesso: false, erro: (erro as Error).message });
        }
      }
      if (req.method === "GET" && acao === "verificar") {
        const authHeader = req.headers.authorization;
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : (url.searchParams.get("token") || "");
        if (!token) return responder(res, 200, { autenticado: false });
        const usuario = await validarSessao(token);
        return responder(res, 200, usuario ? { autenticado: true, usuario } : { autenticado: false });
      }
      if (req.method === "POST" && acao === "logout") {
        const authHeader = req.headers.authorization;
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
        if (token) await logoutSessao(token);
        return responder(res, 200, { sucesso: true });
      }
    } catch (e) {
      return responder(res, 500, { sucesso: false, erro: (e as Error).message });
    }
    return responder(res, 404, { erro: "Ação não encontrada." });
  }

  if (url.pathname === "/api/aplicativos-empresa") {
    if (!hostLocal(req) || !origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
    const resultado = await tratarAplicativosEmpresa(req.method, url.searchParams.get("acao"), tokenDaRequisicao(req),
      () => lerCorpo(req), url.searchParams, inventarioLocal);
    if (resultado.arquivo) return responderArquivoProposta(res, resultado.arquivo);
    return responder(res, resultado.status, resultado.dados);
  }

  if (url.pathname === "/api/solicitacoes") {
    if (!hostLocal(req) || !origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
    if (req.method !== "POST") return responder(res, 405, { erro: "metodo_nao_permitido" });
    const token = tokenDaRequisicao(req);
    const usuario = token ? await validarSessao(token) : null;
    const corpo = await lerCorpo(req);
    const publico = corpo.publico === true;
    if (!usuario && !publico) return responder(res, 401, { erro: "nao_autenticado" });
    try {
      const texto = (valor: unknown, limite: number) => typeof valor === "string" ? valor.trim().slice(0, limite) : "";
      const materialId = texto(corpo.materialId, 120);
      const materialNome = texto(corpo.materialNome, 160);
      const variacao = texto(corpo.variacao, 160);
      const observacao = texto(corpo.observacao, 500);
      const visitanteNome = texto(corpo.visitanteNome, 160);
      const visitanteEmail = texto(corpo.visitanteEmail, 320);
      const quantidade = Number(corpo.quantidade);
      if (!materialId || !materialNome) return responder(res, 400, { erro: "material_invalido" });
      if (publico && !visitanteNome) return responder(res, 400, { erro: "nome_obrigatorio" });
      if (visitanteEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(visitanteEmail)) return responder(res, 400, { erro: "email_invalido" });
      if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 99) return responder(res, 400, { erro: "quantidade_invalida" });
      const sql = getDb();
      await sql`CREATE TABLE IF NOT EXISTS solicitacoes_materiais (id BIGSERIAL PRIMARY KEY, usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL, material_id VARCHAR(120) NOT NULL, material_nome VARCHAR(160) NOT NULL, variacao VARCHAR(160) NOT NULL DEFAULT '', quantidade INTEGER NOT NULL CHECK (quantidade > 0 AND quantidade <= 99), observacao VARCHAR(500) NOT NULL DEFAULT '', visitante_nome VARCHAR(160) NOT NULL DEFAULT '', visitante_email VARCHAR(320) NOT NULL DEFAULT '', status VARCHAR(30) NOT NULL DEFAULT 'pendente', criado_em TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP)`;
      await sql`ALTER TABLE solicitacoes_materiais ALTER COLUMN usuario_id DROP NOT NULL`;
      await sql`ALTER TABLE solicitacoes_materiais ADD COLUMN IF NOT EXISTS visitante_nome VARCHAR(160) NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE solicitacoes_materiais ADD COLUMN IF NOT EXISTS visitante_email VARCHAR(320) NOT NULL DEFAULT ''`;
      const inserido = await sql`INSERT INTO solicitacoes_materiais (usuario_id, material_id, material_nome, variacao, quantidade, observacao, visitante_nome, visitante_email) VALUES (${usuario?.id ?? null}, ${materialId}, ${materialNome}, ${variacao}, ${quantidade}, ${observacao}, ${publico ? visitanteNome : ""}, ${publico ? visitanteEmail : ""}) RETURNING id`;
      const id = String(inserido[0]?.id ?? "");
      return responder(res, 201, { sucesso: true, protocolo: `MAT-${id.padStart(6, "0")}` });
    } catch (erro) {
      return responder(res, 503, { erro: (erro as Error).message || "banco_nao_atualizado" });
    }
  }

  if (url.pathname === "/api/dados") {
    if (!hostLocal(req) || !origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
    try {
      const token = tokenDaRequisicao(req);
      const usuario = token ? await validarSessao(token) : null;
      if (!usuario) return responder(res, 401, { erro: "nao_autenticado" });
      if (req.method === "POST" && url.searchParams.get("acao") === "sincronizar") {
        const corpo = await lerCorpo(req);
        return responder(res, 200, await lerMudancasDadosUsuario(usuario.id, validarResumosDados(corpo.resumos)));
      }
      if (req.method === "GET") {
        if (url.searchParams.get("acao") === "historico") {
          const limite = Number(url.searchParams.get("limite") ?? "30");
          return responder(res, 200, { registros: await lerHistoricoDadosUsuario(usuario.id, limite) });
        }
        if (url.searchParams.get("acao") === "backups") {
          const limite = Number(url.searchParams.get("limite") ?? "30");
          return responder(res, 200, { backups: await lerBackupsDadosUsuario(usuario.id, limite) });
        }
        const desde = url.searchParams.get("desde") ?? "";
        if (desde) {
          const versao = await lerVersaoDadosUsuario(usuario.id);
          if (desde === versao) return responder(res, 200, { alterado: false, versao });
        }
        const atual = await lerDadosUsuarioComVersao(usuario.id);
        return responder(res, 200, { alterado: true, ...atual });
      }
      if (req.method === "POST" && url.searchParams.get("acao") === "zerar") {
        const corpo = await lerCorpo(req);
        if (corpo.confirmacao !== "APAGAR") return responder(res, 400, { erro: "confirmacao_invalida" });
        const versao = typeof corpo.versao === "string" ? corpo.versao : null;
        const novaVersao = await zerarDadosUsuario(usuario.id, versao, clienteDaRequisicao(req));
        notificarDadosUsuarioAlterados(usuario.id, novaVersao);
        return responder(res, 200, { ok: true, versao: novaVersao });
      }
      if (req.method === "POST" && url.searchParams.get("acao") === "restaurar") {
        const corpo = await lerCorpo(req);
        const id = typeof corpo.id === "number" ? corpo.id : Number(corpo.id);
        const versao = typeof corpo.versao === "string" ? corpo.versao : null;
        const novaVersao = await restaurarBackupDadosUsuario(usuario.id, id, versao, clienteDaRequisicao(req));
        notificarDadosUsuarioAlterados(usuario.id, novaVersao);
        return responder(res, 200, { ok: true, versao: novaVersao });
      }
      if (req.method === "POST") {
        const corpo = await lerCorpo(req);
        const versao = typeof corpo.versao === "string" ? corpo.versao : null;
        const itens = validarItensDadosUsuario(corpo.itens);
        const novaVersao = await gravarDadosUsuario(usuario.id, itens, versao, clienteDaRequisicao(req));
        notificarDadosUsuarioAlterados(usuario.id, novaVersao);
        return responder(res, 200, { ok: true, versao: novaVersao, resumos: resumosDosItensDados(itens) });
      }
      return responder(res, 405, { erro: "metodo_nao_permitido" });
    } catch (e) {
      if (e instanceof ConflitoDadosUsuario) return responder(res, 409, { erro: "conflito_sincronizacao", versao: e.versao, dados: e.dados });
      return responder(res, 400, { erro: (e as Error).message });
    }
  }

  if (url.pathname === "/gateway/dados/alterado") {
    const esperado = process.env.NIKO_GATEWAY_SECRET?.trim();
    const recebido = typeof req.headers["x-kyro-gateway-secret"] === "string" ? req.headers["x-kyro-gateway-secret"] : "";
    if (req.method !== "POST") return responder(res, 405, { erro: "metodo_nao_permitido" });
    if (!esperado) return responder(res, 503, { erro: "gateway_remoto_nao_configurado" });
    if (!recebido || recebido !== esperado) return responder(res, 401, { erro: "gateway_nao_autorizado" });
    const usuarioId = Number(req.headers["x-kyro-user-id"]);
    if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0) return responder(res, 400, { erro: "usuario_invalido" });
    const versao = typeof req.headers["x-kyro-dados-versao"] === "string" ? req.headers["x-kyro-dados-versao"] : undefined;
    notificarDadosUsuarioAlterados(usuarioId, versao);
    return responder(res, 202, { ok: true });
  }

  const gatewayAderencia = acaoAderencia(url.pathname, "/gateway/aderencias/");
  if (gatewayAderencia) {
    const esperado = process.env.NIKO_GATEWAY_SECRET?.trim();
    const recebido = typeof req.headers["x-kyro-gateway-secret"] === "string" ? req.headers["x-kyro-gateway-secret"] : "";
    if (!esperado) return responder(res, 503, { erro: "gateway_remoto_nao_configurado" });
    if (!recebido || recebido !== esperado) return responder(res, 401, { erro: "gateway_nao_autorizado" });
    if (gatewayAderencia === "mensagens-automaticas" && !/^[1-9]\d*$/.test(usuarioDaAderencia(req) ?? "")) return responder(res, 400, { erro: "usuario_invalido" });
    try {
      return await atenderAderencia(req, res, gatewayAderencia);
    } catch (erro) {
      return responder(res, 400, { erro: (erro as Error).message });
    }
  }
  const gatewayWhatsapp = new RegExp(`^/gateway/whatsapp/(${["estado", "novidades", "midia", "enviar-arquivo", "historico", "abrir", "fechar", "enviar", "editar", "apagar", "rastros", "limpar-rastros", "agendadas", "agendar", "cancelar-agendada", "ligar", "filtros", "ignorar", "desconectar", "esquecer"].join("|")})$`).exec(url.pathname);
  if (gatewayWhatsapp) {
    const esperado = process.env.NIKO_GATEWAY_SECRET?.trim();
    const recebido = typeof req.headers["x-kyro-gateway-secret"] === "string" ? req.headers["x-kyro-gateway-secret"] : "";
    if (!esperado) return responder(res, 503, { erro: "gateway_remoto_nao_configurado" });
    if (!recebido || recebido !== esperado) return responder(res, 401, { erro: "gateway_nao_autorizado" });
    return await atenderWhatsappRemoto(req, res, gatewayWhatsapp[1] as AcaoWhatsappRemota, Number(url.searchParams.get("desde")) || 0);
  }

  if (!url.pathname.startsWith("/ponte/")) return proximo();
  if (!hostLocal(req)) return responder(res, 403, { erro: "host_nao_permitido" });
  if (ehRotaDoGancho(url.pathname) && req.method === "POST") return receberEventoDoGancho(req, res);
  if (ehRotaDaStatus(url.pathname) && req.method === "POST") return receberStatusDoClaude(req, res);
  if (ehRotaDeAgente(url.pathname) && req.method === "POST") return receberEventoDeAgente(req, res, url);
  if (url.pathname === CAMINHO_DO_WEBHOOK && req.method === "POST") return receberWebhookDoWhatsapp(req, res);
  if (!origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
  const caminho = url.pathname.slice("/ponte".length);
  const usuarioDaRequisicao = typeof req.headers["x-kyro-user-id"] === "string" ? req.headers["x-kyro-user-id"] : undefined;

  return await comUsuarioLocal(usuarioDaRequisicao, async () => {
    try {
    const aderenciaRemota = acaoAderencia(caminho, "/aderencias-remota/");
    if (aderenciaRemota) {
      if (!origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
      if (aderenciaRemota === "mensagens-automaticas") {
        const usuarioId = await autorizarMensagensAutomaticas(req, res);
        if (!usuarioId) return;
        return await encaminharAderenciaRemota(req, res, aderenciaRemota, usuarioId);
      }
      return await encaminharAderenciaRemota(req, res, aderenciaRemota);
    }
    const whatsappRemoto = new RegExp(`^/whatsapp-remota/(${["estado", "novidades", "midia", "enviar-arquivo", "historico", "abrir", "fechar", "enviar", "editar", "apagar", "rastros", "limpar-rastros", "agendadas", "agendar", "cancelar-agendada", "ligar", "filtros", "ignorar", "desconectar", "esquecer"].join("|")})$`).exec(caminho);
    if (whatsappRemoto) {
      if (!origemConfiavel(req)) return responder(res, 403, { erro: "origem_nao_permitida" });
      return await encaminharWhatsappRemoto(req, res, whatsappRemoto[1] as AcaoWhatsappRemota, Number(url.searchParams.get("desde")) || 0);
    }
    if (caminho === "/atualizacao" && req.method === "GET") return responder(res, 200, await lerUltimaVersao());
    if (caminho === "/estado" && req.method === "GET") {
      return responder(res, 200, { disponivel: true, plataforma: process.platform, provedores: listarProvedores() });
    }
    if (caminho === "/provedores" && req.method === "POST") {
      const corpo = await lerCorpo(req);
      const provedor = await salvarProvedor(corpo as never);
      return responder(res, 200, provedor);
    }
    const remover = /^\/provedores\/([a-z0-9-]+)$/.exec(caminho);
    if (remover && req.method === "DELETE") {
      await removerProvedor(remover[1]);
      return responder(res, 200, { ok: true });
    }
    const testar = /^\/provedores\/([a-z0-9-]+)\/testar$/.exec(caminho);
    if (testar && req.method === "POST") {
      return responder(res, 200, await testarProvedor(testar[1]));
    }
    if (caminho === "/claude/eventos" && req.method === "GET") return ouvirEventos(req, res);
    if (caminho === "/claude/decisao" && req.method === "POST") return responder(res, 200, decidirPedido(await lerCorpo(req)));
    if (caminho === "/claude/abrir" && req.method === "POST") return responder(res, 200, abrirProjeto(await lerCorpo(req)));
    if (caminho === "/claude/terminal" && req.method === "POST") return responder(res, 200, await trazerTerminal(await lerCorpo(req)));
    if (caminho === "/claude/terminal-na-frente" && req.method === "POST") return responder(res, 200, await terminalNaFrente(await lerCorpo(req)));
    if (caminho === "/claude/instalacao" && req.method === "GET") return responder(res, 200, estadoDaInstalacao());
    if (caminho === "/claude/previa" && req.method === "GET") return responder(res, 200, previaDaInstalacao(url.searchParams.get("acao") === "remover" ? "remover" : "instalar"));
    if (caminho === "/claude/instalar" && req.method === "POST") return responder(res, 200, instalarAgente("claude", await lerCorpo(req)));
    if (caminho === "/claude/remover" && req.method === "POST") return responder(res, 200, removerGanchos(await lerCorpo(req)));
    if (caminho === "/agentes" && req.method === "GET") return responder(res, 200, estadoDosAgentes());
    const previaDeAgente = /^\/agentes\/([a-z]{2,20})\/previa$/.exec(caminho);
    if (previaDeAgente && req.method === "GET") return responder(res, 200, previaDoAgente(previaDeAgente[1], url.searchParams.get("acao") === "remover" ? "remover" : "instalar"));
    const agente = /^\/agentes\/([a-z]{2,20})\/(instalar|remover)$/.exec(caminho);
    if (agente && req.method === "POST") return responder(res, 200, agente[2] === "instalar" ? instalarAgente(agente[1], await lerCorpo(req)) : removerAgente(agente[1], await lerCorpo(req)));
    if (caminho === "/ocr" && req.method === "POST") return responder(res, 200, await ocrDaRequisicao(req));
    if (caminho.startsWith("/aderencias/")) {
      const acao = acaoAderencia(caminho, "/aderencias/");
      if (acao === "mensagens-automaticas") {
        const usuarioId = await autorizarMensagensAutomaticas(req, res);
        if (!usuarioId) return;
        return await atenderAderencia(req, res, acao, usuarioId);
      }
      if (acao) return await atenderAderencia(req, res, acao);
    }
    if (caminho.startsWith("/whatsapp/")) {
      return await comWhatsappUsuario(usuarioDaRequisicao, async () => {
        iniciarWhatsapp();
        const acao = caminho.slice("/whatsapp/".length);
        if (acao === "estado" && req.method === "GET") return responder(res, 200, estadoDoWhatsapp());
        if (acao === "novidades" && req.method === "GET") return responder(res, 200, novidadesDoWhatsapp(Number(url.searchParams.get("desde")) || 0));
        if (acao === "midia" && req.method === "GET") {
          const midia = await midiaDaMensagem(url.searchParams.get("jid"), url.searchParams.get("id"));
          res.statusCode = 200;
          res.setHeader("content-type", midia.tipo);
          res.setHeader("cache-control", "no-store");
          return res.end(midia.bytes);
        }
        if (acao === "historico" && req.method === "GET") return responder(res, 200, await historicoDaConversa(url.searchParams.get("jid"), url.searchParams.get("deslocamento"), url.searchParams.get("busca")));
        if (acao === "rastros" && req.method === "GET") return responder(res, 200, rastrosDoWhatsapp());
        if (acao === "agendadas" && req.method === "GET") return responder(res, 200, await listarAgendadas());
        if (acao === "enviar-arquivo" && req.method === "POST") return responder(res, 200, await enviarArquivoNoWhatsapp(req, url.searchParams));
        if (req.method === "POST") {
          const corpo = await lerCorpo(req);
          if (acao === "instalar") return responder(res, 200, await instalarWhatsapp());
          if (acao === "ligar") return responder(res, 200, ligarWhatsapp(corpo.ligado === true));
          if (acao === "filtros") return responder(res, 200, definirFiltrosDoWhatsapp(corpo));
          if (acao === "ignorar") return responder(res, 200, ignorarConversa(corpo.jid, corpo.ignorar));
          if (acao === "abrir") return responder(res, 200, await abrirConversa(corpo.jid));
          if (acao === "fechar") return responder(res, 200, fecharConversa(corpo.jid));
          if (acao === "enviar") return responder(res, 200, await enviarMensagem(corpo.jid, corpo.texto));
          if (acao === "editar") return responder(res, 200, await editarMensagem(corpo.jid, corpo.id, corpo.texto));
          if (acao === "apagar") return responder(res, 200, await apagarMensagem(corpo.jid, corpo.id));
          if (acao === "limpar-rastros") return responder(res, 200, limparRastros());
          if (acao === "agendar") return responder(res, 200, await agendarMensagem(corpo.jid, corpo.texto, corpo.quando));
          if (acao === "cancelar-agendada") return responder(res, 200, await cancelarAgendada(corpo.id));
          if (acao === "desconectar") return responder(res, 200, await desconectarWhatsapp());
          if (acao === "esquecer") return responder(res, 200, await esquecerWhatsapp());
        }
        return responder(res, 404, { erro: "rota_desconhecida" });
      });
    }
    if (caminho === "/web/buscar" && req.method === "POST") return responder(res, 200, await buscarNaWeb(String((await lerCorpo(req)).consulta ?? "")));
    if (caminho === "/web/ler" && req.method === "POST") return responder(res, 200, await lerPagina(String((await lerCorpo(req)).url ?? "")));
    if (caminho === "/exportar" && req.method === "POST") return responder(res, 200, await exportarParaDownloads(req, url.searchParams.get("nome") ?? "", url.searchParams.get("mostrar") !== "0"));
    const arquivo = /^\/arquivos\/([A-Za-z0-9-]{1,64})(?:\/([A-Za-z0-9-]{1,64})(?:\/(baixar|abrir))?)?$/.exec(caminho);
    if (arquivo) {
      const banco = bancoDaRequisicao(req);
      const [, materia, id, acao] = arquivo;
      if (!id && req.method === "GET") return responder(res, 200, { arquivos: await listarArquivos(banco, materia) });
      if (!id && req.method === "POST") return responder(res, 200, await receberArquivo(req, banco, materia, url.searchParams.get("nome") ?? ""));
      if (!id && req.method === "DELETE") return responder(res, 200, excluirArquivosDaMateria(banco, materia));
      if (id && !acao && req.method === "GET") return enviarConteudo(res, banco, materia, id);
      if (id && !acao && req.method === "DELETE") return responder(res, 200, excluirArquivo(banco, materia, id));
      if (id && acao === "baixar" && req.method === "POST") return responder(res, 200, await baixarArquivo(banco, materia, id));
      if (id && acao === "abrir" && req.method === "POST") return responder(res, 200, abrirArquivoNoPrograma(banco, materia, id));
    }
    if (caminho === "/janelas" && req.method === "GET") return responder(res, 200, await pedirJanelas("listar"));
    const acaoJanela = /^\/janelas\/(focar|minimizar|fechar)$/.exec(caminho);
    if (acaoJanela && req.method === "POST") {
      const corpo = await lerCorpo(req);
      return responder(res, 200, await pedirJanelas(acaoJanela[1] as "focar", String(corpo.janela ?? "")));
    }
    if (caminho === "/midia" && req.method === "GET") {
      return responder(res, 200, await pedirMidia("estado"));
    }
    if (caminho === "/midia/nivel" && req.method === "GET") return responder(res, 200, await lerNivelDaSaida());
    const acaoMidia = /^\/midia\/(alternar|proxima|anterior|posicao)$/.exec(caminho);
    if (acaoMidia && req.method === "POST") {
      const corpo = await lerCorpo(req);
      return responder(res, 200, await pedirMidia(acaoMidia[1] as "alternar", Number(corpo.segundos)));
    }
    if (caminho === "/conexoes" && req.method === "GET") {
      return responder(res, 200, estadoConexoes());
    }
    if (caminho === "/cotacoes" && req.method === "GET") {
      if (url.searchParams.get("escopo") === "importados") return responder(res, 200, await lerCotacoesImportados());
      return responder(res, 200, await lerCotacoes());
    }
    if (caminho === "/google/login-direto" && req.method === "GET") return responder(res, 200, { disponivel: false, emTestes: true });
    if (caminho === "/gmail/buscar" && req.method === "GET") return responder(res, 200, await buscarGmail(await chaveDe("google"), url.searchParams.get("q") ?? ""));
    if (caminho === "/agenda/eventos" && req.method === "GET") return responder(res, 200, await lerAgendaGoogle(await chaveDe("google"), url.searchParams.get("de") ?? "", url.searchParams.get("ate") ?? ""));
    if (caminho === "/gmail/rascunho" && req.method === "POST") return responder(res, 200, await criarRascunhoGmail(await chaveDe("google"), await lerCorpo(req)));
    if (caminho === "/gmail/enviar" && req.method === "POST") return responder(res, 200, await enviarGmail(await chaveDe("google"), await lerCorpo(req)));
    const configDaConexao = /^\/conexoes\/([a-z]+)\/config$/.exec(caminho);
    if (configDaConexao && servicoValido(configDaConexao[1]) && req.method === "GET") return responder(res, 200, await configPublica(configDaConexao[1]));
    const conexao = /^\/conexoes\/([a-z]+)(\/chave)?$/.exec(caminho);
    if (conexao && servicoValido(conexao[1])) {
      const servico = conexao[1];
      if (!conexao[2] && req.method === "GET") return responder(res, 200, await lerConexao(servico, url.searchParams.get("forcar") === "1"));
      if (conexao[2] && req.method === "POST") return responder(res, 200, await salvarChaveConexao(servico, await lerCorpo(req)));
      if (conexao[2] && req.method === "DELETE") return responder(res, 200, await removerChaveConexao(servico));
    }
    if (caminho === "/dados" && req.method === "GET") {
      return responder(res, 200, { dados: lerTudo(bancoDaRequisicao(req)) });
    }
    if (caminho === "/dados" && req.method === "POST") {
      const corpo = await lerCorpo(req);
      const itens = corpo.itens;
      if (!itens || typeof itens !== "object" || Array.isArray(itens)) return responder(res, 400, { erro: "itens_invalidos" });
      gravar(itens as Record<string, string | null>, bancoDaRequisicao(req));
      return responder(res, 200, { ok: true });
    }
    if (caminho === "/dados/zerar" && req.method === "POST") {
      const corpo = await lerCorpo(req);
      if (corpo.confirmacao !== "APAGAR") return responder(res, 400, { erro: "confirmacao_invalida" });
      const pasta = zerarBanco(bancoDaRequisicao(req));
      if (corpo.chaves === true) {
        for (const p of listarProvedores()) await removerProvedor(p.id);
        await removerTodasAsChavesDeConexao();
      }
      return responder(res, 200, { pasta });
    }
    if (caminho === "/dados/backup" && req.method === "POST") {
      return responder(res, 200, { pasta: backupManual(bancoDaRequisicao(req)) });
    }
    if (caminho === "/confirmacoes/reservar" && req.method === "POST") {
      const corpo = await lerCorpo(req);
      if (typeof corpo.id !== "string" || typeof corpo.aceitar !== "boolean") return responder(res, 400, { erro: "confirmacao_invalida" });
      return responder(res, 200, reservarConfirmacao(corpo.id, corpo.aceitar, bancoDaRequisicao(req)));
    }
    if (caminho === "/consumo" && req.method === "GET") {
      if (url.searchParams.get("oficial") === "1") return responder(res, 200, usoOficial());
      return responder(res, 200, await lerConsumo(url.searchParams.get("forcar") === "1"));
    }
    if (caminho === "/ia" && req.method === "POST") {
      const corpo = await lerCorpo(req);
      const mensagens = validarMensagens(corpo.mensagens);
      const ferramentas = validarFerramentas(corpo.ferramentas);
      const controle = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded) controle.abort();
      });
      res.statusCode = 200;
      res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
      res.setHeader("cache-control", "no-store");
      for await (const evento of conversar(String(corpo.provedorId ?? ""), String(corpo.sistema ?? "").slice(0, 20000), mensagens, typeof corpo.modelo === "string" ? corpo.modelo : undefined, controle.signal, ferramentas)) {
        res.write(`${JSON.stringify(evento)}\n`);
      }
      return res.end();
    }
    if (caminho.startsWith("/sistema/")) {
      const acao = caminho.slice("/sistema/".length);
      const leitura: Record<string, () => Promise<unknown>> = { tipo: tipoDoComputador, estado: estadoDoSistema, redes: listarRedes, bluetooth: listarBluetooth, computador: lerComputador };
      const escrita: Record<string, (d: Record<string, unknown>) => Promise<unknown>> = {
        conectar: conectarRede,
        esquecer: esquecerRede,
        desconectar: () => desconectarRede(),
        brilho: definirBrilho,
        radio: definirRadio,
        configuracoes: abrirConfiguracoesDoSistema,
      };
      if (req.method === "GET" && leitura[acao]) return responder(res, 200, await leitura[acao]());
      if (req.method === "POST" && escrita[acao]) return responder(res, 200, await escrita[acao](await lerCorpo(req)));
    }
    if (caminho.startsWith("/controle/")) {
      const acao = caminho.slice("/controle/".length);
      const leitura: Record<string, () => Promise<unknown>> = { audio: lerAudio, tema: lerTema, bandeja: lerBandeja, iniciar: lerIniciar };
      const escrita: Record<string, (d: Record<string, unknown>) => Promise<unknown>> = {
        volume: definirVolume,
        mudo: definirMudo,
        sessao: ajustarSessao,
        tema: definirTema,
        ferramenta: abrirFerramenta,
        energia: agirNaEnergia,
        bandeja: abrirDaBandeja,
        bandejaPasta: pastaDaBandeja,
        bandejaEncerrar: encerrarDaBandeja,
        apps: listarApps,
        iconesApps: iconesDeApps,
        abrirApp,
        appDaJanela,
        comandoDoSistema: abrirComandoDoSistema,
      };
      if (req.method === "GET" && leitura[acao]) return responder(res, 200, await leitura[acao]());
      if (req.method === "POST" && escrita[acao]) return responder(res, 200, await escrita[acao](await lerCorpo(req)));
    }
    return responder(res, 404, { erro: "rota_desconhecida" });
    } catch (e) {
      if (!res.headersSent) return responder(res, 400, { erro: (e as Error).message });
      res.end();
    }
  });
}

export function ponteLocal(urlInventario?: string): Plugin {
  return {
    name: "niko-ponte-local",
    configureServer(servidor) {
      process.env.NIKO_TOKEN ||= randomBytes(32).toString("hex");
      servidor.middlewares.use((req, res, proximo) => {
        const caminho = new URL(req.url ?? "/", "http://localhost").pathname;
        if (caminho === "/api/dados") return responder(res, 403, { erro: "sincronizacao_desativada_no_desenvolvimento" });
        if (caminho === "/ponte/dados" || caminho.startsWith("/ponte/dados/") || caminho === "/ponte/confirmacoes/reservar") {
          req.headers["x-niko-banco"] ||= "desenvolvimento";
        }
        proximo();
      });
      const inventarioLocal = criarInventarioLocal(urlInventario);
      servidor.middlewares.use((req, res, proximo) => rotas(req, res, proximo, inventarioLocal));
      if (servidor.httpServer) instalarSincroniaTempoReal(servidor.httpServer);
    },
    transformIndexHtml: {
      order: "pre",
      handler: (html, contexto) => (contexto.server && process.env.NIKO_TOKEN ? html.replace("<head>", `<head>\n    <meta name="niko-token" content="${process.env.NIKO_TOKEN}" />`) : html),
    },
    configurePreviewServer(servidor) {
      servidor.middlewares.use(rotas);
      if (servidor.httpServer) instalarSincroniaTempoReal(servidor.httpServer);
    },
  };
}
