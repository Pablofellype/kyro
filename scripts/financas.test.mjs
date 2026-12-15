import assert from "node:assert/strict";
import test, { after, beforeEach } from "node:test";
import { criarServidorDeTeste } from "./vite-para-testes.mjs";

globalThis.BroadcastChannel = undefined;
const memoria = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (chave) => memoria.get(chave) ?? null,
    setItem: (chave, valor) => memoria.set(chave, valor),
    removeItem: (chave) => memoria.delete(chave),
  },
});
const vite = await criarServidorDeTeste({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const {
  useFinancas, gastosDoMes, receitasDoMes, saldoDaConta, previsaoDoMes, faturasDoCartao, vencimentosDaRecorrencia,
} = await vite.ssrLoadModule("/src/estado/financas.ts");
const { serieDoSaldo } = await vite.ssrLoadModule("/src/utilitarios/serieDoSaldo.ts");
const estado = () => useFinancas.getState();
const hoje = "2026-12-15";
const conta = { id: "banco", nome: "Banco", tipo: "corrente", saldoInicial: 100_000, cor: "#333333", arquivada: false };
const cartao = { ...conta, id: "cartao", nome: "Cartão", saldoInicial: 0, tipo: "cartao", fechamentoDia: 10, vencimentoDia: 31 };
const compra = { tipo: "despesa", descricao: "Compra", valor: 30_000, contaId: cartao.id, data: hoje };
const contaAvulsa = { ...compra, descricao: "Conta avulsa", contaId: conta.id, data: hoje, prevista: true, vencimento: "2027-01-20" };
const salario = {
  tipo: "receita", descricao: "Salário", valor: 300_000, contaId: conta.id, dia: 31, frequencia: "mensal",
  ativa: true, inicio: hoje, confirmacao: "manual",
};

beforeEach((t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 15, 12) });
  estado().substituir({ contas: [conta, cartao], transacoes: [], recorrentes: [], categorias: [] });
});

test("a compra de dezembro aparece na fatura de janeiro sem diminuir o caixa de dezembro", () => {
  estado().lancar(compra);
  assert.equal(saldoDaConta(estado(), conta.id), 100_000);
  assert.equal(serieDoSaldo(estado(), new Date(2026, 11, 15), 7, 1).at(-1).valor, 100_000);
  assert.equal(gastosDoMes(estado(), "2026-12", "competencia").length, 1);
  assert.equal(gastosDoMes(estado(), "2026-12", "caixa").length, 0);
  assert.deepEqual(previsaoDoMes(estado(), "2026-12", hoje).movimentos, []);
  const janeiro = previsaoDoMes(estado(), "2027-01", hoje);
  assert.equal(janeiro.saidas, 30_000);
  assert.equal(janeiro.saldoProjetado, 70_000);
  assert.equal(janeiro.movimentos[0].data, "2027-01-31");
});

test("parcelas de uma conta prevista mantêm vencimentos próprios e só a confirmação muda o saldo", () => {
  const [primeira, segunda] = estado().lancar({ ...contaAvulsa, parcelas: 2 });
  assert.equal(primeira.vencimento, "2027-01-20");
  assert.equal(segunda.vencimento, "2027-02-20");
  assert.equal(previsaoDoMes(estado(), "2027-02", hoje).saldoProjetado, 70_000);
  assert.equal(saldoDaConta(estado(), conta.id, "2027-02-21"), 100_000);
  estado().confirmarTransacao(primeira.id, hoje);
  assert.throws(() => estado().confirmarTransacao(primeira.id, hoje));
  assert.equal(saldoDaConta(estado(), conta.id), 85_000);
  assert.equal(gastosDoMes(estado(), "2026-12", "caixa")[0].id, primeira.id);
  assert.equal(previsaoDoMes(estado(), "2027-02", hoje).saldoProjetado, 70_000);
});

test("salários e contas do último dia do mês entram na previsão do próprio mês", (t) => {
  estado().criarRecorrente(salario);
  estado().criarRecorrente({ ...salario, tipo: "despesa", descricao: "Assinatura", valor: 80_000 });
  const dezembro = previsaoDoMes(estado(), "2026-12", hoje);
  assert.deepEqual(dezembro.movimentos.map((m) => [m.data, m.impacto]), [["2026-12-31", 300_000], ["2026-12-31", -80_000]]);
  assert.equal(dezembro.saldoProjetado, 320_000);
  const fevereiro = previsaoDoMes(estado(), "2027-02", hoje);
  assert.deepEqual(fevereiro.movimentos.map((m) => m.data), ["2027-02-28", "2027-02-28"]);
  assert.equal(fevereiro.saldoProjetado, 760_000);

  const recorrencia = estado().recorrentes[0];
  t.mock.timers.setTime(new Date(2026, 11, 31, 12).getTime());
  assert.equal(estado().gerarRecorrentes(), 2);
  assert.equal(estado().gerarRecorrentes(), 0);
  assert.equal(saldoDaConta(estado(), conta.id), 100_000);
  const transacao = estado().transacoes.find((item) => item.recorrenteId === recorrencia.id);
  estado().confirmarTransacao(transacao.id, "2026-12-31");
  assert.equal(receitasDoMes(estado(), "2026-12", "caixa")[0].id, transacao.id);
  assert.equal(receitasDoMes(estado(), "2027-01", "caixa").length, 0);
  assert.equal(saldoDaConta(estado(), conta.id), 400_000);
});

test("um lançamento recorrente confirmado antes do vencimento não é repetido pelo gerador", (t) => {
  estado().criarRecorrente(salario);
  const [r] = estado().recorrentes;
  estado().confirmarRecorrencia(r.id, "2026-12-31", hoje);
  assert.throws(() => estado().confirmarRecorrencia(r.id, "2026-12-31", hoje));
  t.mock.timers.setTime(new Date(2026, 11, 31, 12).getTime());
  assert.equal(estado().gerarRecorrentes(), 0);
  assert.equal(estado().transacoes.length, 1);
  assert.equal(saldoDaConta(estado(), conta.id), 400_000);
  assert.equal(previsaoDoMes(estado(), "2026-12", "2026-12-31").entradas, 0);
});

test("semanas e quinzenas mantêm a primeira data como referência ao trocar de mês", () => {
  const periodo = { ...salario, frequencia: "quinzenal", inicio: "2026-12-20" };
  assert.deepEqual(vencimentosDaRecorrencia(periodo, "2027-01-30", hoje), ["2026-12-20", "2027-01-03", "2027-01-17"]);
  assert.deepEqual(vencimentosDaRecorrencia({ ...periodo, frequencia: "semanal" }, "2027-01-08", hoje, "2027-01-01"), ["2027-01-03"]);
  estado().criarRecorrente(periodo);
  assert.equal(previsaoDoMes(estado(), "2027-01", hoje).entradas, 900_000);
});

test("o fim de fevereiro não adianta a recorrência automática de março", (t) => {
  const assinatura = { ...salario, tipo: undefined, inicio: undefined, geradoAte: "2027-02-28", confirmacao: undefined };
  assert.deepEqual(vencimentosDaRecorrencia(assinatura, "2027-03-29", "2027-03-29"), []);
  assert.deepEqual(vencimentosDaRecorrencia(assinatura, "2027-04-30", "2027-03-29"), ["2027-03-31", "2027-04-30"]);
  estado().criarRecorrente(assinatura);
  t.mock.timers.setTime(new Date(2027, 2, 31, 12).getTime());
  assert.equal(estado().gerarRecorrentes(), 1);
  assert.equal(saldoDaConta(estado(), conta.id), -200_000);
});

test("pagamento parcial reduz somente o saldo em aberto, e o pagamento integral impede duplicação", () => {
  estado().lancar(compra);
  estado().pagarFatura(cartao.id, "2027-01-31", conta.id, 10_000, hoje);
  assert.equal(faturasDoCartao(estado().transacoes, cartao, hoje).get("2027-01-31").pago, 10_000);
  assert.equal(previsaoDoMes(estado(), "2027-01", hoje).saidas, 20_000);
  estado().pagarFatura(cartao.id, "2027-01-31", conta.id, 20_000, hoje);
  assert.throws(() => estado().pagarFatura(cartao.id, "2027-01-31", conta.id, 1, hoje));
  assert.equal(saldoDaConta(estado(), conta.id), 70_000);
  assert.equal(gastosDoMes(estado(), "2026-12", "caixa").length, 2);
  assert.equal(previsaoDoMes(estado(), "2027-01", hoje).saidas, 0);
});

test("o extrato confirma previsão correspondente sem duplicar nem afetar outra conta", () => {
  const [prevista] = estado().lancar({ ...contaAvulsa, vencimento: hoje });
  const despesa = { tipo: "despesa", descricao: prevista.descricao, valor: prevista.valor, contaId: conta.id, data: hoje };
  assert.deepEqual(estado().importar([despesa, { ...despesa, contaId: cartao.id }]), { importados: 2, duplicados: 0 });
  assert.equal(estado().transacoes.length, 2);
  assert.equal(estado().transacoes[0].id, prevista.id);
  assert.equal(estado().transacoes[0].liquidadaEm, hoje);
  assert.equal(saldoDaConta(estado(), conta.id), 70_000);
  assert.deepEqual(estado().importar([despesa]), { importados: 0, duplicados: 1 });
});

test("o estado guardado preserva previsões, pagamentos e regras novas junto de dados antigos", async () => {
  const { validarEstadoSalvo } = await vite.ssrLoadModule("/src/utilitarios/backupValido.ts");
  estado().lancar(compra);
  estado().lancar(contaAvulsa);
  estado().criarRecorrente(salario);
  estado().criarRecorrente({ ...salario, tipo: undefined, inicio: undefined, confirmacao: undefined });
  estado().pagarFatura(cartao.id, "2027-01-31", conta.id, 10_000, hoje);
  const salvo = JSON.parse(memoria.get("niko:financas"));
  assert.doesNotThrow(() => validarEstadoSalvo("financas", salvo));
  assert.equal(salvo.state.transacoes[1].vencimento, "2027-01-20");
  assert.equal(salvo.state.transacoes[2].faturaVencimento, "2027-01-31");
  assert.equal(salvo.state.recorrentes[0].confirmacao, "manual");
});
