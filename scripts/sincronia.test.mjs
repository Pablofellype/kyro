import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import { EventEmitter } from "node:events";

const hash = (valor) => createHash("md5").update(valor).digest("hex");
const codigo = (arquivo) => stripTypeScriptTypes(readFileSync(arquivo, "utf8"))
  .replace(/^import .*;\r?\n/gm, "").replace(/^export /gm, "");
const normal = (valor) => JSON.parse(JSON.stringify(valor));
const resposta = (valor) => ({ ok: true, status: 200, json: async () => valor });
const pausa = () => new Promise((r) => setImmediate(r));

function cliente(fetch) {
  const local = new Map([["kyro_token", "sessao-teste"], ["kyro_usuario", '{"id":7}']]);
  const contexto = vm.createContext({
    fetch, URLSearchParams, AbortSignal, AbortController, TextEncoder,
    localStorage: { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => local.set(k, v), removeItem: (k) => local.delete(k) },
    window: { location: { search: "" }, setTimeout: () => 1, clearTimeout() {}, dispatchEvent() {} },
    document: { hidden: false }, CustomEvent: class {},
    objeto: (v) => !!v && typeof v === "object" && !Array.isArray(v),
    createJSONStorage: (f) => f(), urlApi: (p) => p,
  });
  vm.runInContext(codigo("src/ponte/armazenamento.ts").replaceAll("import.meta.env.DEV", "false") + `
    globalThis.api = {
      iniciar(dados) { modo = "banco"; versaoRemota = "v1";
        for (const [k,v] of Object.entries(dados)) { cache.set(k,v); snapshotRemoto.set(k,v); }
      },
      resumos(v) { resumosRemotos = v; },
      ler: recarregarDaPonte, salvar: enviarPendentes,
      gravar: gravarChave, restaurar: restaurarBackupSincronia,
      dados: () => Object.fromEntries(cache),
      estado: () => ({ versao: versaoRemota, pendentes: Object.fromEntries(pendentes), resumos: resumosRemotos }),
      trocarConta() { localStorage.setItem("kyro_usuario", '{"id":8}'); }
    };`, contexto);
  return contexto.api;
}

test("incremental preserva itens inalterados, aplica exclusões e protege edição pendente", async () => {
  let pedido;
  const c = cliente(async (url, opcoes) => {
    pedido = { url, ...opcoes };
    return resposta({ incremental: true, versao: "v2", dados: { "niko:a": "remoto" },
      resumos: { "niko:a": hash("remoto"), "niko:b": hash("grande") }, removidas: ["niko:c"] });
  });
  c.iniciar({ "niko:a": "antigo", "niko:b": "grande", "niko:c": "excluir" });
  c.resumos({ "niko:a": hash("antigo"), "niko:b": hash("grande"), "niko:c": hash("excluir") });
  c.gravar("niko:a", "edição local");
  await c.ler(true);
  assert.deepEqual(normal(c.dados()), { "niko:a": "edição local", "niko:b": "grande" });
  assert.equal(c.estado().pendentes["niko:a"], "edição local");
  assert.equal(pedido.url, "/api/dados?acao=sincronizar");
  assert.ok(!pedido.body.includes("grande"));
});

test("foco e visibilidade simultâneos compartilham uma única consulta", async () => {
  let resolver; let chamadas = 0;
  const c = cliente(() => { chamadas++; return new Promise((r) => { resolver = r; }); });
  c.iniciar({}); c.resumos({});
  const a = c.ler(); const b = c.ler();
  assert.equal(a, b); assert.equal(chamadas, 1);
  resolver(resposta({ incremental: true, dados: {}, resumos: {}, versao: "v1" }));
  await a;
});

test("atualização forçada durante uma leitura aguarda a consulta seguinte", async () => {
  const resolver = [];
  const c = cliente(() => new Promise((r) => resolver.push(r)));
  c.iniciar({}); c.resumos({});
  const primeira = c.ler(true);
  let terminou = false;
  const segunda = c.ler(true).then(() => { terminou = true; });
  resolver[0](resposta({ incremental: true, dados: {}, resumos: {}, versao: "v1" }));
  await primeira; await pausa();
  assert.equal(terminou, false); assert.equal(resolver.length, 2);
  resolver[1](resposta({ incremental: true, dados: { "niko:a": "novo" }, resumos: { "niko:a": hash("novo") }, versao: "v2" }));
  await segunda;
  assert.equal(c.dados()["niko:a"], "novo");
});

test("API antiga continua recebendo GET condicional", async () => {
  let pedido;
  const c = cliente(async (url, opcoes) => { pedido = { url, ...opcoes }; return resposta({ alterado: false, versao: "v1" }); });
  c.iniciar({ "niko:a": "local" });
  await c.ler(true);
  assert.equal(pedido.url, "/api/dados?desde=v1"); assert.equal(pedido.method, undefined);
  assert.equal(c.dados()["niko:a"], "local");
});

test("conflito preserva a edição local, incorpora outros itens e renova os resumos", async () => {
  let envios = 0;
  const c = cliente(async (_url, opcoes) => {
    envios++;
    const corpo = JSON.parse(opcoes.body);
    if (envios === 1) return { ok: false, status: 409, json: async () => ({ erro: "conflito_sincronizacao", versao: "v2",
      dados: { "niko:a": "remoto", "niko:b": "outra edição" } }) };
    assert.equal(corpo.versao, "v2"); assert.equal(corpo.itens["niko:a"], "local");
    return resposta({ versao: "v3" });
  });
  c.iniciar({ "niko:a": "antigo" }); c.resumos({ "niko:a": hash("antigo") });
  c.gravar("niko:a", "local"); await c.salvar();
  assert.deepEqual(normal(c.dados()), { "niko:a": "local", "niko:b": "outra edição" });
  assert.deepEqual(normal(c.estado().resumos), {}); assert.equal(c.estado().versao, "v3");
});

test("confirmar uma gravação evita baixar novamente o mesmo valor", async () => {
  let resumosEnviados;
  const c = cliente(async (url, opcoes) => {
    if (!url.includes("sincronizar")) return resposta({ versao: "v2", resumos: { "niko:a": hash("novo") } });
    resumosEnviados = JSON.parse(opcoes.body).resumos;
    return resposta({ incremental: true, dados: {}, resumos: { "niko:a": hash("novo") }, versao: "v2" });
  });
  c.iniciar({ "niko:a": "antigo" }); c.resumos({ "niko:a": hash("antigo") });
  c.gravar("niko:a", "novo"); await c.salvar(); await c.ler(true);
  assert.equal(resumosEnviados["niko:a"], hash("novo"));
  assert.equal(c.dados()["niko:a"], "novo");
});

test("resposta anterior a uma gravação não desfaz o valor confirmado", async () => {
  let liberar; let leituras = 0;
  const c = cliente(async (url) => {
    if (!url.includes("sincronizar")) return resposta({ versao: "v2" });
    leituras++;
    if (leituras === 1) return new Promise((r) => { liberar = r; });
    return resposta({ incremental: true, dados: { "niko:a": "novo" }, resumos: { "niko:a": hash("novo") }, versao: "v2" });
  });
  c.iniciar({ "niko:a": "antigo" }); c.resumos({ "niko:a": hash("antigo") });
  const leitura = c.ler(true);
  c.gravar("niko:a", "novo"); await c.salvar();
  liberar(resposta({ incremental: true, dados: {}, resumos: { "niko:a": hash("antigo") }, versao: "v1" }));
  await leitura; await pausa();
  assert.equal(c.dados()["niko:a"], "novo"); assert.equal(c.estado().versao, "v2");
  assert.equal(leituras, 2);
});

test("restaurar backup descarta os resumos anteriores e força nova leitura", async () => {
  let resumos;
  const c = cliente(async (url, opcoes) => {
    if (url.includes("restaurar")) return resposta({ versao: "v2" });
    resumos = JSON.parse(opcoes.body).resumos;
    return resposta({ incremental: true, dados: { "niko:b": "restaurado" }, resumos: { "niko:b": hash("restaurado") }, versao: "v2" });
  });
  c.iniciar({ "niko:a": "antigo" }); c.resumos({ "niko:a": hash("antigo") });
  await c.restaurar(1);
  assert.deepEqual(resumos, {});
  assert.deepEqual(normal(c.dados()), { "niko:b": "restaurado" });
});

test("resposta de outra sessão não entra no cache", async () => {
  let liberar;
  const c = cliente(() => new Promise((r) => { liberar = r; }));
  c.iniciar({}); c.resumos({});
  const leitura = c.ler(true); c.trocarConta();
  liberar(resposta({ incremental: true, dados: { "niko:a": "privado" }, resumos: { "niko:a": hash("privado") }, versao: "v2" }));
  await leitura;
  assert.deepEqual(normal(c.dados()), {});
});

function servico(sql) {
  const contexto = vm.createContext({ getDb: () => sql, createHash });
  vm.runInContext(codigo("src/servicos/dadosUsuario.ts") + `
    globalThis.api = { lerMudancasDadosUsuario, lerDadosUsuarioComVersao, validarResumosDados, gravarDadosUsuario, resumosDosItensDados };`, contexto);
  return contexto.api;
}

test("resumos inválidos são rejeitados antes de consultar o banco", () => {
  const s = servico(() => { throw new Error("não deve consultar"); });
  assert.throws(() => s.validarResumosDados({ "outro:a": hash("a") }));
  assert.throws(() => s.validarResumosDados({ "niko:a": "texto arbitrário" }));
  assert.deepEqual(normal(s.validarResumosDados({ "niko:a": hash("a") })), { "niko:a": hash("a") });
});

test("rota Vercel autentica e trata sincronização como leitura, sem executar gravações", async () => {
  const chamadas = [];
  const contexto = vm.createContext({
    configurarCors: () => true, validarSessao: async () => ({ id: 7 }),
    validarResumosDados: (v) => v,
    lerMudancasDadosUsuario: async (...args) => { chamadas.push(args); return { incremental: true }; },
    gravarDadosUsuario: () => { throw new Error("sincronização não pode gravar"); },
    ConflitoDadosUsuario: class extends Error {},
  });
  const fonte = stripTypeScriptTypes(readFileSync("api/dados.ts", "utf8"))
    .replace(/^import .*;\r?\n/gm, "").replace("export default async function", "async function");
  vm.runInContext(fonte + "\nglobalThis.handler = handler;", contexto);
  let status; let corpo;
  const res = { setHeader() {}, status(v) { status = v; return this; }, json(v) { corpo = v; return this; } };
  const req = { method: "POST", query: { acao: "sincronizar" }, headers: { authorization: "Bearer teste" }, body: { resumos: {} } };
  await contexto.handler(req, res);
  assert.equal(status, 200); assert.equal(corpo.incremental, true);
  assert.deepEqual(normal(chamadas), [[7, {}]]);
  req.headers = {};
  await contexto.handler(req, res);
  assert.equal(status, 401); assert.equal(chamadas.length, 1);
});

test("gravação sem versão consulta só a revisão, sem carregar os valores", async () => {
  const consultas = [];
  const s = servico(async (partes) => {
    const sql = partes.join("?"); consultas.push(sql);
    return sql.includes("WITH bumped") ? [{ versao: "v2" }] : [{ versao: "v1" }];
  });
  assert.equal(await s.gravarDadosUsuario(7, { "niko:a": "novo" }), "v2");
  assert.equal(consultas.length, 3);
  assert.ok(!consultas.some((sql) => /SELECT chave, valor|md5\(valor\)/.test(sql)));
});

test("WebSocket novo envia avisos sem ler dados e preserva as mensagens do WhatsApp", async () => {
  let leituras = 0; let avisarWhatsapp;
  const contexto = vm.createContext({
    WebSocket: { OPEN: 1 }, setTimeout: () => 1, clearTimeout() {}, queueMicrotask,
    validarSessao: async () => ({ id: 7 }),
    lerVersaoDadosUsuario: async () => { leituras++; return "v1"; },
    lerDadosUsuarioComVersao: async () => { leituras++; return { dados: {}, versao: "v1" }; },
    assinarMudancasWhatsapp: (_id, fn) => { avisarWhatsapp = fn; return () => {}; },
    comWhatsappUsuario: (_id, fn) => fn(), iniciarWhatsapp: async () => {}, pacoteWhatsapp: () => ({ estado: {} }),
  });
  vm.runInContext(codigo("servidor/sincroniaTempoReal.ts") + "\nglobalThis.api = { tratarConexao, notificarDadosUsuarioAlterados };", contexto);
  const socket = new EventEmitter(); socket.readyState = 1;
  const mensagens = [];
  socket.send = (v) => mensagens.push(JSON.parse(v)); socket.close = () => {};
  contexto.api.tratarConexao(socket);
  socket.emit("message", Buffer.from(JSON.stringify({ tipo: "autenticar", token: "t".repeat(40), incremental: true })));
  await pausa();
  contexto.api.notificarDadosUsuarioAlterados(7, "v2");
  avisarWhatsapp({ estado: { conectado: true }, novidades: [{ id: "mensagem" }] });
  await pausa();
  assert.equal(leituras, 0);
  assert.equal(mensagens.filter((m) => m.tipo === "dados-alterados").length, 2);
  assert.equal(mensagens.at(-1).tipo, "whatsapp");
  assert.equal(mensagens.at(-1).novidades[0].id, "mensagem");
});

// Opcional: executa o SQL real em contêiner descartável, nunca no Neon.
test("PostgreSQL: transferir somente mudanças, isolar usuários e lidar com restauração", {
  skip: process.env.KYRO_TEST_POSTGRES_CONTAINER !== "kyro-sync-test",
}, async () => {
  const esquema = `kyro_sync_${process.pid}_${Date.now()}`;
  const executar = (sql) => {
    const r = spawnSync("docker", ["exec", "-i", "kyro-sync-test", "psql", "-XqAt", "-U", "postgres", "-v", "ON_ERROR_STOP=1"],
      { input: sql, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    assert.equal(r.status, 0, r.stderr || r.error?.message);
    return r.stdout.trim();
  };
  executar(`CREATE SCHEMA ${esquema}; SET search_path TO ${esquema};
    CREATE TABLE dados_usuario (usuario_id int, chave text, valor text, PRIMARY KEY(usuario_id,chave));
    CREATE TABLE dados_usuario_revisoes (usuario_id int PRIMARY KEY, versao text);
    INSERT INTO dados_usuario_revisoes VALUES (7,'v1'),(8,'secreto');
    INSERT INTO dados_usuario VALUES (7,'niko:a','ação 😄'),(7,'niko:b',repeat('x',1000000)),(7,'niko:c','excluir'),(8,'niko:segredo','privado');`);
  const sql = async (partes, ...valores) => {
    const consulta = partes.reduce((texto, parte, i) => texto + parte + (i < valores.length ? "'" + String(valores[i]).replaceAll("'", "''") + "'" : ""), "");
    return JSON.parse(executar(`SET search_path TO ${esquema}; SELECT COALESCE(json_agg(t),'[]'::json) FROM (${consulta}) t;`));
  };
  const s = servico(sql);
  const inicial = await s.lerMudancasDadosUsuario(7, {});
  assert.equal(Object.keys(inicial.dados).length, 3);
  assert.deepEqual(normal(s.resumosDosItensDados(inicial.dados)), normal(inicial.resumos));
  assert.equal(inicial.dados["niko:segredo"], undefined);
  const igual = await s.lerMudancasDadosUsuario(7, inicial.resumos);
  assert.deepEqual(normal(igual.dados), {}); assert.equal(igual.alterado, false);
  executar(`SET search_path TO ${esquema}; BEGIN;
    UPDATE dados_usuario SET valor='novo' WHERE usuario_id=7 AND chave='niko:a';
    DELETE FROM dados_usuario WHERE usuario_id=7 AND chave='niko:c';
    UPDATE dados_usuario_revisoes SET versao='v2' WHERE usuario_id=7; COMMIT;`);
  const mudou = await s.lerMudancasDadosUsuario(7, inicial.resumos);
  assert.deepEqual(normal(mudou.dados), { "niko:a": "novo" });
  assert.deepEqual(normal(mudou.removidas), ["niko:c"]); assert.equal(mudou.versao, "v2");
  assert.ok(JSON.stringify(mudou).length < 1000);
  executar(`SET search_path TO ${esquema}; DELETE FROM dados_usuario WHERE usuario_id=7;`);
  const vazio = await s.lerMudancasDadosUsuario(7, mudou.resumos);
  assert.deepEqual(normal(vazio.resumos), {}); assert.equal(vazio.removidas.length, 2);
  executar(`SET search_path TO ${esquema}; INSERT INTO dados_usuario VALUES (7,'niko:b','restaurado');`);
  const restaurado = await s.lerMudancasDadosUsuario(7, mudou.resumos);
  assert.deepEqual(normal(restaurado.dados), { "niko:b": "restaurado" });
});
