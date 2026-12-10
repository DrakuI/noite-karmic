/**
 * Testes fora do Foundry: motor do primeiro dado (variáveis por nível), nível no dado pela proficiência,
 * dado escondido, preparação das rolagens, vantagem em d6 ligada e desligada, contagem das fontes, termo dos dados
 * de vantagem, simulador e textos.
 * Uso: node --test dev/testes.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const ler = (...partes) => readFileSync(join(RAIZ, ...partes), "utf-8");

/* Dublês mínimos do Foundry para importar os módulos. */
class Termo {
  constructor(dados = {}) {
    Object.assign(this, dados);
    this.options = dados.options ?? {};
  }
}
class Die extends Termo {
  constructor(dados = {}) {
    super({ number: 1, faces: 6, modifiers: [], results: [], ...dados });
  }
  get expression() {
    return `${this.number}d${this.faces}${this.modifiers.join("")}`;
  }
  get total() {
    const ativos = this.results.filter((r) => r.active !== false);
    return ativos.length ? ativos.reduce((soma, r) => soma + r.result, 0) : undefined;
  }
}
class OperatorTerm extends Termo {}
class NumericTerm extends Termo {}

const configuracoes = new Map();
const expandir = (plano) => {
  const out = {};
  for (const [chave, valor] of Object.entries(plano)) {
    const partes = chave.split(".");
    let alvo = out;
    for (const parte of partes.slice(0, -1)) alvo = alvo[parte] ??= {};
    alvo[partes.at(-1)] = valor;
  }
  return out;
};
globalThis.foundry = {
  dice: { terms: { Die, OperatorTerm, NumericTerm, DiceTerm: Die } },
  utils: { getProperty: (o, c) => c.split(".").reduce((x, k) => x?.[k], o), expandObject: expandir, debounce: (f) => f },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (Base) => class extends Base {} } }
};
globalThis.Number.isNumeric ??= (v) => v !== "" && Number.isFinite(Number(v));
globalThis.game = {
  i18n: { lang: "pt-BR", localize: (k) => k, format: (k, d) => `${k} ${JSON.stringify(d)}` },
  settings: { get: (mod, chave) => { if (!configuracoes.has(chave)) throw new Error("não registrada"); return configuracoes.get(chave); } },
  modules: new Map(),
  system: { utils: { areKeysPressed: () => false } }
};
globalThis.fromUuidSync = () => null;
globalThis.CONFIG = { DND5E: { abilities: { str: { label: "Força", abbreviation: "for" } } } };

const constantes = await import("../scripts/constants.mjs");
const motor = await import("../scripts/engine/index.mjs");
const preparo = await import("../scripts/dnd5e/roll-config.mjs");
const vantagens = await import("../scripts/dnd5e/boons.mjs");
const fontes = await import("../scripts/dnd5e/sources.mjs");
const resultado = await import("../scripts/dnd5e/result.mjs");
const janelas = await import("../scripts/apps/config-app.mjs");
const simulador = await import("../scripts/apps/simulator-app.mjs");
const chat = await import("../scripts/chat/render.mjs");
const opcoes = await import("../scripts/settings.mjs");

const { MODULE_ID, EXTRA_SOURCES, DEATH_TYPE, FIRST_DIE_SPECS, HIDDEN_DIE_SPECS, specDefaults, sanitizeSpecs } = constantes;
const AC5E = "automated-conditions-5e";
const PADRAO = specDefaults(FIRST_DIE_SPECS);

/** Média, 20 e 1 do primeiro dado num nível, com as variáveis dadas. */
function media(indice, P = PADRAO) {
  const { pmf, ajustada, row } = motor.firstDieDistribution(indice, P);
  let soma = 0;
  for (let face = 1; face <= 20; face++) soma += face * pmf[face];
  return { media: soma, p20: pmf[20], p1: pmf[1], pmf, ajustada, row };
}

/** Média, 20 e 1 que as variáveis padrão dão em cada nível. */
function linhaPadrao(i) {
  const r2 = (x) => Math.round(x * 100) / 100;
  if (i <= 0) return { media: 7.48, d20: 0.37, d1: 6.46 };
  if (i > 20) return { media: r2(17 + 0.1 * (i - 20)), d20: 1.87, d1: 0.1 };
  const t = (i - 1) / 19;
  return { media: r2(9.98 + 7.02 * t), d20: r2(i >= 5 ? 1.87 : 1.5 + (0.37 * (i - 1)) / 4), d1: r2(2.29 * (0.1 / 2.29) ** t) };
}

/** Rolagem de mentira: d20 na frente, opções e o que `applyBoons` usa. */
function rolagemFalsa(opcoes = {}, extras = []) {
  const d20 = new Die({ faces: 20, modifiers: opcoes.modificadores ?? [] });
  const roll = { terms: [d20, ...extras], options: opcoes, resetFormula() { this.refeitas = (this.refeitas ?? 0) + 1; } };
  Object.defineProperty(roll, "d20", { get() { return this.terms[0]; } });
  return roll;
}

test("primeiro dado: as variáveis padrão dão a tabela padrão e cada nível sai com a média dele", () => {
  let anterior = -Infinity;
  for (let i = 0; i <= 26; i++) {
    const m = media(i);
    const padrao = linhaPadrao(i);
    for (const chave of ["media", "d20", "d1"]) {
      assert.ok(Math.abs(m.row[chave] - padrao[chave]) < 0.0051, `nível ${i}, ${chave}: ${m.row[chave]} × ${padrao[chave]}`);
    }
    assert.ok(Math.abs(m.media - m.row.media) < 1e-6, `nível ${i}: ${m.media}`);
    assert.ok(Math.abs(m.p20 - m.row.d20 / 100) < 1e-12 && Math.abs(m.p1 - m.row.d1 / 100) < 1e-12, `nível ${i}`);
    assert.equal(m.ajustada, false);
    let total = 0;
    for (let face = 1; face <= 20; face++) total += m.pmf[face];
    assert.ok(Math.abs(total - 1) < 1e-9);
    for (let face = 2; face <= 19; face++) assert.ok(m.pmf[face] >= PADRAO.PISO / 100 - 1e-12, `nível ${i}, face ${face}`);
    assert.ok(m.media > anterior, `nível ${i} sobe`);
    anterior = m.media;
  }
  assert.equal(media(1).row.media, 9.98);
  assert.equal(media(20).row.media, 17);
  for (let i = 2; i <= 20; i++) assert.ok(media(i).media - media(i - 1).media > 0.3, `nível ${i}`);
});

test("primeiro dado: cada variável mexe no que diz", () => {
  const com = (mudancas) => ({ ...PADRAO, ...mudancas });
  const nivel = (level, kind, rules = PADRAO, pb = motor.proficiencyBonus(level)) => motor.levelIndex({ level, pb, kind, rules });

  // Nível no dado.
  assert.deepEqual(["nenhuma", "metade", "proficiente", "especialista"].map((k) => nivel(5, k)), [0, 2.5, 5, 8]);
  const extra = com({ NIVEL_EXTRA: 2 });
  assert.deepEqual(["nenhuma", "metade", "proficiente", "especialista"].map((k) => nivel(5, k, extra)), [0, 3.5, 7, 10]);
  assert.equal(nivel(8, "metade", com({ FRACAO_METADE: 0.25 })), 2);
  assert.equal(nivel(5, "especialista", com({ PROF_ESPECIALISTA: 2 })), 11);
  assert.equal(nivel(5, "especialista", com({ PROF_ESPECIALISTA: 0 })), 5);
  assert.equal(nivel(1, "proficiente", com({ NIVEL_EXTRA: -3 })), 0, "abaixo de 0 fica no dado sem proficiência");

  // Média e curva.
  assert.ok(Math.abs(media(20, com({ MEDIA_NIVEL_20: 15 })).media - 15) < 1e-6);
  const curva = com({ CURVA_MEDIA: 2 });
  assert.ok(Math.abs(motor.rowAt(curva, 10.5).media - (9.98 + 7.02 * 0.25)) < 1e-9);
  assert.ok(Math.abs(motor.rowAt(com({ MEDIA_ACIMA_20: 0.3 }), 23).media - 17.9) < 1e-9);

  // Largura: mais larga, a face mais provável perde chance (gráfico mais gordo).
  const pico = (P) => Math.max(...Array.from({ length: 18 }, (_, i) => media(10, P).pmf[i + 2]));
  assert.ok(pico(com({ ESPALHAMENTO_NIVEL_1: 4, ESPALHAMENTO_NIVEL_20: 4 })) < pico(PADRAO) - 0.02);
  assert.ok(Math.abs(motor.rowAt(com({ ESPALHAMENTO_NIVEL_20: 4 }), 10.5).sigma - 3.05) < 1e-9);

  // 20 e 1.
  assert.equal(motor.rowAt(com({ CRITICO_ATE_NIVEL: 1 }), 1).d20, 1.87);
  assert.ok(Math.abs(motor.rowAt(PADRAO, 3).d20 - (1.5 + 0.37 / 2)) < 1e-9);
  assert.ok(Math.abs(motor.rowAt(PADRAO, 10.5).d1 - Math.sqrt(2.29 * 0.1)) < 1e-9);
  assert.equal(motor.rowAt(PADRAO, 24).d1, 0.1);

  // Piso.
  const piso = media(20, com({ PISO: 2 }));
  for (let face = 2; face <= 19; face++) assert.ok(piso.pmf[face] >= 0.02 - 1e-12);

  // Sem proficiência e o meio do caminho até o nível 1 (pau para toda obra no nível 1).
  const semProf = motor.rowAt(com({ SEM_PROF_MEDIA: 6, SEM_PROF_CRITICO: 0.5, SEM_PROF_FALHA: 8, SEM_PROF_ESPALHAMENTO: 3 }), 0);
  assert.deepEqual([semProf.media, semProf.d20, semProf.d1, semProf.sigma], [6, 0.5, 8, 3]);
  assert.ok(Math.abs(motor.rowAt(PADRAO, 0.5).media - (7.48 + 9.98) / 2) < 1e-9);

  // Média que não cabe fica no limite.
  const alta = media(20, com({ MEDIA_NIVEL_20: 19.5 }));
  assert.equal(alta.ajustada, true);
  assert.ok(Math.abs(alta.media - motor.meanBounds(alta.row, PADRAO).max) < 1e-6);

  // Variáveis salvas com lixo voltam aos limites e ao padrão.
  const limpa = sanitizeSpecs(FIRST_DIE_SPECS, { NIVEL_EXTRA: "x", CURVA_MEDIA: 99, PISO: null, MEDIA_NIVEL_1: "" });
  assert.deepEqual([limpa.NIVEL_EXTRA, limpa.CURVA_MEDIA, limpa.PISO, limpa.MEDIA_NIVEL_1], [0, 5, 0.725, 9.98]);
});

test("dado escondido: chances por valor de atributo", () => {
  const K = specDefaults(HIDDEN_DIE_SPECS);
  const chances = (score, mudancas = {}) => motor.secondDieChances({ score }, { ...K, ...mudancas });
  // [valor, yang, yin] em %, com as variáveis padrão.
  for (const [valor, yang, yin] of [[1, 2.03, 17.59], [8, 4.09, 8.14], [10, 5, 5], [12, 8.14, 4.09], [16, 13.79, 2.74], [20, 18.79, 1.84], [30, 29.32, 0.68]]) {
    const c = chances(valor);
    assert.ok(Math.abs(100 * c.yang - yang) < 0.006 && Math.abs(100 * c.yin - yin) < 0.006, `valor ${valor}: ${c.yang}, ${c.yin}`);
    assert.ok(Math.abs(c.yang + c.yin + c.neutro - 1) < 1e-12);
  }
  for (let v = -10; v < 40; v++) assert.ok(chances(v + 1).yang > chances(v).yang && chances(v + 1).yin < chances(v).yin, `valor ${v}`);
  assert.deepEqual(chances(14, { VALOR_EXTRA: 2 }), chances(16));
  assert.deepEqual(chances(14, { CENTRO: 14 }), chances(10));
  assert.deepEqual(chances(18, { LARGURA: 4 }), chances(14));
  // Sem valor de atributo: as chances do centro. Zero é um valor como os outros.
  for (const vazio of [null, undefined, "", NaN]) assert.deepEqual(chances(vazio), chances(10));
  assert.ok(chances(0).yin > chances(1).yin);
  assert.deepEqual(motor.secondDieChances(undefined, K), chances(10));
  assert.deepEqual([chances(Infinity).yang, chances(-Infinity).yin], [1, 1]);
});

test("janela do dado escondido: porcentagens e campos vazios", () => {
  const grupos = constantes.HIDDEN_DIE_GROUPS.map(([id, keys]) => ({ id, setting: "hiddenDie", specs: HIDDEN_DIE_SPECS, keys }));
  assert.deepEqual(grupos.flatMap((g) => g.keys).sort(), Object.keys(HIDDEN_DIE_SPECS).sort(), "toda variável está num grupo");
  const { hiddenDie } = janelas.valuesFromForm(grupos, { "hiddenDie.VALOR_EXTRA": 2, "hiddenDie.NEUTRO_CENTRO": 85, "hiddenDie.CENTRO": null });
  assert.deepEqual([hiddenDie.VALOR_EXTRA, hiddenDie.CENTRO, hiddenDie.LARGURA], [2, 10, 2]);
  assert.ok(Math.abs(hiddenDie.NEUTRO_CENTRO - 0.85) < 1e-12);
  const c = motor.secondDieChances({ score: 8 }, hiddenDie);
  assert.ok(Math.abs(c.neutro - 0.85) < 1e-12 && Math.abs(c.yang - 0.075) < 1e-12);
  const primeiro = constantes.FIRST_DIE_GROUPS.flatMap(([, keys]) => keys);
  assert.deepEqual(primeiro.sort(), Object.keys(FIRST_DIE_SPECS).sort());
});

test("nível no dado: tipo de proficiência, personagens e NPCs", () => {
  assert.equal(motor.proficiencyKind(0, 3), "nenhuma");
  assert.equal(motor.proficiencyKind(1, 3), "metade");
  assert.equal(motor.proficiencyKind(2, 3), "metade", "Atleta Notável arredonda para cima");
  assert.equal(motor.proficiencyKind(3, 3), "proficiente");
  assert.equal(motor.proficiencyKind(6, 3), "especialista");
  assert.equal(motor.levelIndex({ level: 20, pb: 6, kind: "especialista" }), 26);
  assert.equal(motor.levelIndex({ level: 0.25, pb: 2, kind: "proficiente" }), 1, "ND 1/4 vale nível 1");
  assert.equal(motor.levelIndex({ level: 30, pb: 9, kind: "especialista" }), 29, "ND 30 fica no 20, mais o bônus 9");
  assert.deepEqual([1, 4, 5, 9, 13, 17, 20].map(motor.proficiencyBonus), [2, 2, 3, 4, 5, 6, 6]);

  const personagem = (nivel, pb) => ({ type: "character", system: { details: { level: nivel }, attributes: { prof: pb } } });
  const npc = (cr, pb) => ({ type: "npc", system: { details: { cr }, attributes: { prof: pb } } });
  const resumo = (i) => [i.indice, i.tipo, i.nivel, i.nd];
  assert.deepEqual(resumo(preparo.levelInfo(personagem(5, 3), 3)), [5, "proficiente", 5, false]);
  assert.deepEqual(resumo(preparo.levelInfo(personagem(5, 3), 6)), [8, "especialista", 5, false]);
  assert.deepEqual(resumo(preparo.levelInfo(personagem(5, 3), 1)), [2.5, "metade", 5, false]);
  assert.deepEqual(resumo(preparo.levelInfo(personagem(5, 3), 0)), [0, "nenhuma", 5, false]);
  assert.deepEqual(resumo(preparo.levelInfo(personagem(5, 3), 3, { ...PADRAO, NIVEL_EXTRA: 1 })), [6, "proficiente", 5, false]);
  assert.equal(preparo.levelInfo(personagem(5, 3), 3, { ...PADRAO, NIVEL_EXTRA: 1 }).extra, 1);
  assert.deepEqual(resumo(preparo.levelInfo(npc(0.25, 2), 2)), [1, "proficiente", 1, true]);
  assert.deepEqual(resumo(preparo.levelInfo(npc(10, 4), 4)), [10, "proficiente", 10, true]);
  assert.equal(preparo.levelInfo(npc(0.25, 2), 2).bruto, 0.25);
  // Ator sem nível nem ND: o primeiro nível da faixa do bônus de proficiência dele (ou da rolagem).
  assert.deepEqual(resumo(preparo.levelInfo({ system: { attributes: { prof: 4 } } }, 4)), [9, "proficiente", 9, false]);
  assert.deepEqual(resumo(preparo.levelInfo(null, 2)), [1, "proficiente", 1, false]);
});

test("tipo da rolagem pelos nomes de gancho", () => {
  assert.equal(preparo.classifyRoll(["deathSave", "savingThrow", "d20Test"]), DEATH_TYPE);
  assert.equal(preparo.classifyRoll(["initiativeDialog", "abilityCheck", "d20Test"]), "initiative");
  assert.equal(preparo.classifyRoll(["concentration", "savingThrow", "d20Test"]), "concentration");
  assert.equal(preparo.classifyRoll(["attack", "d20Test"]), "attack");
  assert.equal(preparo.classifyRoll(["skill", "abilityCheck", "d20Test"]), "skill");
  assert.equal(preparo.classifyRoll(["damage"]), null);
  assert.equal(preparo.classifyRoll(undefined), null);
});

test("preparação: os dados do Noite seguem o modo; a vantagem em d6 vale em toda rolagem d20", () => {
  configuracoes.clear();
  const ator = { uuid: "Actor.a", system: { abilities: { str: { value: 16 } } }, hasPlayerOwner: true };
  const dados = () => ({ mod: 3, prof: 2, abilities: { str: { value: 16 } }, roll: { ability: "str" } });

  // Ataque com atributo e proficiência: moldado, sem @mod e @prof, e com vantagens em d6.
  let config = { parts: ["@mod[Força]", "@prof", "@bonus"], data: dados(), options: {} };
  let info = preparo.prepareRollConfig(config, { type: "attack", actor: ator });
  assert.deepEqual(config.parts, ["@bonus"]);
  assert.deepEqual({ first: info.first, hidden: info.hidden, boons: info.boons, mode: info.mode }, { first: true, hidden: true, boons: true, mode: "noite" });
  assert.deepEqual(info.params, { score: 16, indice: 1 });
  assert.deepEqual([info.nivel.tipo, info.nivel.nivel], ["proficiente", 1]);
  assert.equal(config.options[MODULE_ID], info);
  // Idempotente: a mesma preparação de novo.
  assert.equal(preparo.prepareRollConfig(config, { type: "attack", actor: ator }), info);

  // Iniciativa e concentração no d20 do D&D, ataque com bônus fixo e teste contra a morte: fórmula intacta,
  // sem parâmetros dos dados, só as vantagens em d6.
  for (const [type, parts] of [["initiative", ["@mod", "0.14"]], ["concentration", ["@mod", "@prof"]], ["attack", ["5"]], [DEATH_TYPE, []]]) {
    config = { parts: [...parts], data: dados(), options: {} };
    info = preparo.prepareRollConfig(config, { type, actor: ator });
    assert.deepEqual(config.parts, parts, type);
    assert.deepEqual(info, { type, mode: type === "attack" ? "noite" : "off", first: false, hidden: false, boons: true, actorUuid: "Actor.a" }, type);
    assert.equal(vantagens.usesBoons(info), true);
  }

  // Só o dado escondido: fórmula intacta, dado escondido e vantagens em d6.
  configuracoes.set("rollTypes", { skill: "escondido" });
  config = { parts: ["@mod", "@prof"], data: dados(), options: {} };
  info = preparo.prepareRollConfig(config, { type: "skill", actor: ator });
  assert.deepEqual(config.parts, ["@mod", "@prof"]);
  assert.deepEqual({ first: info.first, hidden: info.hidden, boons: info.boons }, { first: false, hidden: true, boons: true });

  configuracoes.delete("rollTypes");
  for (const type of ["initiative", "save", DEATH_TYPE]) assert.equal(preparo.usesBoonDice(type), true, type);
  assert.equal(preparo.usesBoonDice(null), false);

  // Ficam como estão: iniciativa fixa, dado trocado, ator fora do sistema, módulo desligado, rolagem que não é d20.
  const intacta = (config2, contexto) => {
    assert.equal(preparo.prepareRollConfig(config2, contexto), null);
    assert.equal(config2.options?.[MODULE_ID], undefined);
  };
  intacta({ parts: ["@mod"], data: dados(), options: { fixed: 12 } }, { type: "initiative", actor: ator });
  intacta({ parts: ["@mod"], data: dados(), options: { customDie: "2d10" } }, { type: "check", actor: ator });
  intacta({ parts: ["@mod"], data: dados(), options: {} }, { type: "check", actor: { ...ator, flags: { [MODULE_ID]: { ignorar: true } } } });
  intacta({ parts: ["@mod"], data: dados(), options: {} }, { type: null, actor: ator });
  configuracoes.set("actorScope", "npcs");
  intacta({ parts: ["@mod"], data: dados(), options: {} }, { type: "initiative", actor: ator });
  configuracoes.delete("actorScope");
  configuracoes.set("enabled", false);
  intacta({ parts: ["@mod", "@prof"], data: dados(), options: {} }, { type: "attack", actor: ator });
  configuracoes.delete("enabled");
});

test("vantagem em d6 desligada: nenhuma rolagem usa d6 e os dados do Noite continuam", () => {
  configuracoes.clear();
  assert.equal(opcoes.boonDice(), true, "ligada por padrão");
  assert.equal(opcoes.useBoonStatuses(), true);
  configuracoes.set("boonDice", false);
  assert.equal(opcoes.useBoonStatuses(), false, "sem d6, as condições não entram");
  const ator = { uuid: "Actor.a", system: { abilities: { str: { value: 16 } } }, hasPlayerOwner: true };
  const dados = () => ({ mod: 3, prof: 2, abilities: { str: { value: 16 } }, roll: { ability: "str" } });

  // Rolagens sem os dados do Noite ficam intactas, sem preparação.
  for (const [type, parts] of [["initiative", ["@mod"]], ["concentration", ["@mod", "@prof"]], ["attack", ["5"]], [DEATH_TYPE, []]]) {
    const config = { parts: [...parts], data: dados(), options: {} };
    assert.equal(preparo.prepareRollConfig(config, { type, actor: ator }), null, type);
    assert.deepEqual([config.parts, config.options], [parts, {}], type);
    assert.equal(preparo.usesBoonDice(type), false, type);
  }
  // As outras são moldadas, mas a vantagem é a do dnd5e: nada é contado e a tecla não abre a janela.
  const config = { parts: ["@mod", "@prof"], data: dados(), options: { advantage: true } };
  const info = preparo.prepareRollConfig(config, { type: "save", actor: ator });
  assert.deepEqual([config.parts, info.first, info.hidden, info.boons, vantagens.usesBoons(info)], [[], true, true, false, false]);
  vantagens.assignBoons(info, { config, actor: ator });
  vantagens.deferBoons(info, ator);
  assert.equal("vantagens" in info || "tardia" in info, false);
  const dialogo = {};
  game.system.utils.areKeysPressed = (evento, acao) => acao === "skipDialogAdvantage";
  preparo.markBoonKey({ hookNames: ["savingThrow", "d20Test"], subject: ator }, dialogo);
  assert.deepEqual(dialogo, {});
  configuracoes.delete("boonDice");
  preparo.markBoonKey({ hookNames: ["savingThrow", "d20Test"], subject: ator }, dialogo);
  assert.deepEqual(dialogo, { configure: true });
  game.system.utils.areKeysPressed = () => false;

  // Os dois d20 da vantagem do dnd5e: o que ficou é o que conta, sem linha de vantagens.
  const d20 = new Die({ number: 2, faces: 20, modifiers: ["kh"], results: [{ result: 4, active: false, discarded: true }, { result: 20, active: true }], options: { [MODULE_ID]: { yy: 1, chances: {} } } });
  const lido = resultado.readRollResult({ _evaluated: true, terms: [d20], d20, options: { [MODULE_ID]: info } });
  assert.deepEqual([lido.face, lido.level, lido.boon], [20, 3, null]);
  for (const outro of [null, {}, { boons: false }, { first: true, params: {} }]) assert.equal(vantagens.usesBoons(outro), false);
  assert.equal(vantagens.usesBoons({ first: false, boons: true }), true);
});

test("patches do d20: em d6 a vantagem sai do dado; sem d6 ela fica, e cada d20 sai moldado", async () => {
  configuracoes.clear();
  const { registerDicePatches } = await import("../scripts/dnd5e/dice.mjs");
  const patches = new Map();
  globalThis.libWrapper = { register: (modulo, alvo, fn) => patches.set(alvo.split(".").at(-1), fn) };
  registerDicePatches();
  assert.deepEqual([...patches.keys()], ["configureModifiers", "mapRandomFace", "evaluate"]);
  const montar = (extra) => {
    const roll = rolagemFalsa({ advantageMode: 1, [MODULE_ID]: { first: true, hidden: true, params: { score: 20, indice: 20 }, ...extra } });
    patches.get("configureModifiers").call(roll, () => roll.d20.modifiers.push("adv"));
    return roll;
  };
  const comD6 = montar({ boons: true, vantagens: 2, desvantagens: 1 });
  assert.deepEqual([comD6.d20.modifiers, comD6.terms[1].operator, comD6.terms[2].number, comD6.terms[2].faces], [[], "+", 1, 6]);
  const semD6 = montar({ boons: false });
  assert.deepEqual([semD6.d20.modifiers, semD6.terms.length, semD6.options.advantageMode], [["adv"], 1, 1]);

  // Toda face sorteada no d20 passa pela curva do nível; um d20 sem preparação fica com a face do Foundry.
  const face = (die, u) => patches.get("mapRandomFace").call(die, (x) => Math.ceil((1 - x) * 20), u);
  for (const roll of [comD6, semD6]) {
    let altas = 0;
    for (let i = 0; i < 2000; i++) altas += face(roll.d20, (i + 0.5) / 2000) >= 15 ? 1 : 0;
    assert.ok(Math.abs(altas / 2000 - motor.chanceAtLeast(media(20).pmf, [15])[0].chance) < 0.002, String(altas));
  }
  assert.equal(face(new Die({ faces: 20 }), 0.5), 10);
  assert.equal(face(new Die({ faces: 20, options: { [MODULE_ID]: { first: false, params: {} } } }), 0.5), 10);

  // O dado escondido sai na avaliação, com as chances do valor do atributo, uma vez por avaliação.
  foundry.utils.randomID = () => "id";
  for (const [u, yy] of [[0, -1], [0.5, 0], [0.999, 1]]) {
    CONFIG.Dice = { randomUniform: () => u };
    for (const roll of [comD6, semD6]) {
      roll._evaluated = true;
      await patches.get("evaluate").call(roll, async () => roll, {});
      const gravado = roll.d20.options[MODULE_ID];
      assert.equal(gravado.yy, yy, `u ${u}`);
      assert.ok(Math.abs(gravado.chances.yang - 0.1879) < 1e-4);
    }
  }
});

test("d20 que fica entre dois: o maior, o menor ou ele mesmo", () => {
  const liso = new Float64Array(21).fill(0.05); liso[0] = 0;
  const maior = motor.keptDistribution(liso, 1);
  const menor = motor.keptDistribution(liso, -1);
  for (let f = 1; f <= 20; f++) {
    assert.ok(Math.abs(maior[f] - (2 * f - 1) / 400) < 1e-12, `face ${f}`);
    assert.ok(Math.abs(menor[f] - (2 * (21 - f) - 1) / 400) < 1e-12, `face ${f}`);
  }
  assert.equal(motor.keptDistribution(liso, 0), liso);
  const { pmf } = motor.firstDieDistribution(5, PADRAO);
  for (const lado of [1, -1]) assert.ok(Math.abs([...motor.keptDistribution(pmf, lado)].reduce((s, x) => s + x, 0) - 1) < 1e-9);
});

test("simulador: vantagem em d6 e vantagem do dnd5e", () => {
  configuracoes.clear();
  const base = { score: 16, nivel: 5, tipo: "proficiente" };
  const cd = (estado, alvo) => Number.parseFloat(simulador.simulate({ ...base, ...estado }).dcs.find((x) => x.target === alvo).value.replace(",", "."));
  const { pmf } = motor.firstDieDistribution(5, PADRAO);
  const chance = (dist, alvo) => 100 * motor.chanceAtLeast(dist, [alvo])[0].chance;
  // Em d6: o limite é o configurado, e a diferença soma ao total sem mexer no d20.
  let s = simulador.simulate({ ...base, adv: 9, dis: 1 });
  assert.deepEqual([s.state.adv, s.state.dis, s.boonsHint], [6, 1, "NOITE_KARMIC.Simulator.BoonsHint"]);
  assert.match(s.boons, /BoonUp \{"count":5/);
  assert.equal(s.first[1].value, simulador.simulate(base).first[1].value);
  // Do dnd5e: uma de cada lado, e o 20 e o 1 mudam com a vantagem.
  configuracoes.set("boonDice", false);
  s = simulador.simulate({ ...base, adv: 9 });
  assert.deepEqual([s.state.adv, s.boons, s.boonsHint], [1, "NOITE_KARMIC.Simulator.BoonUpD20", ""]);
  assert.ok(Math.abs(cd({ adv: 1 }, 15) - chance(motor.keptDistribution(pmf, 1), 15)) < 0.006);
  assert.ok(Math.abs(cd({ dis: 1 }, 10) - chance(motor.keptDistribution(pmf, -1), 10)) < 0.006);
  assert.ok(Math.abs(cd({ adv: 1, dis: 1 }, 10) - chance(pmf, 10)) < 0.006);
  assert.notEqual(s.first[1].value, simulador.simulate(base).first[1].value);
  configuracoes.clear();
  assert.equal(simulador.simulate({ ...base, tipo: "nenhuma" }).head, "NOITE_KARMIC.FirstDie.HeadNone");
});

test("mouse em cima do selo: só o atributo e o nível", () => {
  const D = "NOITE_KARMIC.Details.";
  const textos = JSON.parse(ler("lang", "pt-BR.json")).NOITE_KARMIC.Details;
  const antes = game.i18n;
  const ler18n = (k) => (k.startsWith(D) ? textos[k.slice(D.length)] : k);
  game.i18n = { lang: "pt-BR", localize: ler18n, format: (k, d) => ler18n(k).replace(/\{(\w+)\}/g, (_, x) => d[x]) };
  const nivel = (extra) => ({ indice: 5, nivel: 5, bruto: 5, tipo: "proficiente", pb: 3, nd: false, extra: 0, fracao: 0.5, vezesProf: 1, ...extra });
  const texto = (extra) => chat.attributeText({ first: true, hidden: true, ability: "str", score: 16, nivel: nivel(), ...extra });
  try {
    assert.equal(texto(), "FOR 16, nível 5");
    assert.equal(texto({ nivel: nivel({ tipo: "especialista" }) }), "FOR 16, nível 5 + prof 3");
    assert.equal(texto({ nivel: nivel({ tipo: "metade" }) }), "FOR 16, nível 5 ÷ 2");
    assert.equal(texto({ nivel: nivel({ tipo: "nenhuma" }) }), "FOR 16, sem proficiência");
    assert.equal(texto({ nivel: nivel({ nd: true, bruto: 0.25, nivel: 1 }) }), "FOR 16, ND 1/4");
    assert.equal(texto({ first: false, nivel: null }), "FOR 16");
    assert.equal(texto({ hidden: false }), "nível 5");
    assert.equal(texto({ first: false, hidden: false, nivel: null }), "");

    // No selo, é o único texto que aparece.
    globalThis.document = { createElement: () => ({ dataset: {}, classList: { add() {} }, append() {} }) };
    const selo = chat.buildBadge({ level: 1, info: { first: true, hidden: true, ability: "str", score: 16, nivel: nivel() } }, null);
    assert.deepEqual({ ...selo.dataset }, { level: "1", tooltipText: "FOR 16, nível 5" });
  } finally {
    game.i18n = antes;
    delete globalThis.document;
  }
});

test("fontes: uma por nome, das listas do AC5e, do rastreador do midi-qol e das nomeadas na rolagem", () => {
  configuracoes.clear();
  // Fontes nomeadas por outro módulo, sem AC5e nem midi-qol: uma por nome, e a vantagem do dnd5e não soma outra.
  let s = fontes.rollSources({ config: { options: { advantage: true, [EXTRA_SOURCES]: { vantagens: ["Flanco 1", "Flanco 2", "Flanco 2"], desvantagens: ["Surdo: dia"] } } } });
  assert.deepEqual(s.boons, ["Flanco 1", "Flanco 2"]);
  assert.deepEqual(s.banes, ["Surdo: dia"]);
  // Sem nomes, a vantagem do dnd5e é uma fonte sem nome.
  s = fontes.rollSources({ config: { options: { advantage: true } } });
  assert.deepEqual([s.boons, s.banes], [["NOITE_KARMIC.Boons.Unnamed"], []]);
  s = fontes.rollSources({ config: { options: {} } });
  assert.deepEqual([s.boons, s.banes], [[], []]);

  // Iniciativa com o AC5e e o midi-qol: a desvantagem que o dnd5e junta chega como uma fonte ("Core flags").
  game.modules.set("midi-qol", { active: true });
  const ac5e = (lado) => ({ advantage: [], midiAdvantage: [], disadvantage: [], midiDisadvantage: [], noAdvantage: [], noDisadvantage: [], forcedAdvantage: [], forcedDisadvantage: [], ...lado });
  s = fontes.rollSources({ config: { options: { advantage: false, disadvantage: true, [AC5E]: { subject: ac5e({ disadvantage: ["Core flags"] }), opponent: ac5e({}) } } } });
  assert.deepEqual([s.boons, s.banes], [[], ["Core flags"]]);
  // Modo normal do AC5e (os dois lados marcados) sem listas: nenhuma fonte.
  s = fontes.rollSources({ config: { options: { advantage: true, disadvantage: true, [AC5E]: { subject: ac5e({}), opponent: ac5e({}) } } } });
  assert.deepEqual([s.boons, s.banes], [[], []]);
  // Ataque: cada nível do Flanco é uma atribuição do midi-qol que o AC5e recolhe.
  s = fontes.rollSources({ config: { options: { [AC5E]: { roller: "MidiQOL", subject: ac5e({ midiAdvantage: ["Flanco 1", "Flanco 2", "Flanco 3"], disadvantage: ["Heavy weapon"] }), opponent: ac5e({}) } } } });
  assert.deepEqual([s.boons, s.banes], [["Flanco 1", "Flanco 2", "Flanco 3"], ["Heavy weapon"]]);
  game.modules.delete("midi-qol");

  // Sem o AC5e, o rastreador do ataque do midi-qol.
  const workflow = { attackRollModifierTracker: { attribution: { ADV: { "outro-modulo.flanco.1": "Flanco 1", "outro-modulo.flanco.2": "Flanco 2", keyPress: "Keypress" }, DIS: {} } } };
  s = fontes.rollSources({ process: { workflow }, config: { options: {} } });
  assert.deepEqual([s.boons, s.banes], [["Flanco 1", "Flanco 2"], []]);

  // Condições Vantagem e Desvantagem: o contador de cada uma.
  const ator = { appliedEffects: [{ statuses: new Set(["vantagem"]), statusCounter: { displayValue: 3 } }, { statuses: new Set(["desvantagem"]) }] };
  s = fontes.rollSources({ config: { options: {} }, actor: ator });
  assert.deepEqual([s.boonStatus, s.baneStatus], [3, 1]);
});

test("contagem: do gancho, do seletor da janela e adiada até a rolagem ser montada", () => {
  configuracoes.clear();
  // Rolagem sem os dados do Noite também conta.
  let info = { type: "initiative", mode: "off", first: false, hidden: false, boons: true };
  vantagens.assignBoons(info, { config: { options: { [EXTRA_SOURCES]: { vantagens: ["a", "b"], desvantagens: ["c"] } } } });
  assert.deepEqual([info.vantagens, info.desvantagens, info.escolhidas], [2, 1, false]);
  assert.deepEqual(info.fontes, { vantagens: ["a", "b"], desvantagens: ["c"] });
  // O seletor da janela vale no lugar das detectadas.
  const formData = new Map([[vantagens.BOON_FIELDS.boons, "4"], [vantagens.BOON_FIELDS.banes, "0"]]);
  vantagens.assignBoons(info, { config: { options: {} }, formData });
  assert.deepEqual([info.vantagens, info.desvantagens, info.escolhidas], [4, 0, true]);
  // Preparação sem vantagens em d6: nada é gravado.
  info = { type: "skill", first: false, hidden: true, boons: false, params: {} };
  vantagens.assignBoons(info, { config: { options: { advantage: true } } });
  assert.equal("vantagens" in info, false);

  // Iniciativa do combate: a contagem espera as opções finais da rolagem.
  game.modules.set("midi-qol", { active: true });
  const ator = { appliedEffects: [{ statuses: new Set(["desvantagem"]), statusCounter: { displayValue: 2 } }] };
  info = { type: "initiative", mode: "off", first: false, hidden: false, boons: true };
  vantagens.deferBoons(info, ator);
  assert.equal(info.tardia, true);
  assert.equal("vantagens" in info, false);
  const opcoes = { disadvantage: true, [MODULE_ID]: info, [AC5E]: { subject: { disadvantage: ["Core flags"] }, opponent: {} } };
  vantagens.countDeferredBoons(info, opcoes);
  assert.deepEqual([info.vantagens, info.desvantagens], [0, 3]);
  assert.deepEqual(info.fontes.desvantagens, ["Core flags", 'NOITE_KARMIC.Boons.StatusSource {"name":"NOITE_KARMIC.Status.bane","count":2}']);
  assert.equal("tardia" in info, false);
  // Contada, não é contada de novo (as opções de uma rolagem refeita podem já não ter as listas).
  vantagens.countDeferredBoons(info, {});
  assert.deepEqual([info.vantagens, info.desvantagens], [0, 3]);
  // A contagem da janela (com tudo o que ela sabe) tira a espera.
  info = { type: "initiative", mode: "off", first: false, hidden: false, boons: true };
  vantagens.deferBoons(info, ator);
  vantagens.assignBoons(info, { config: { options: {} }, actor: ator });
  assert.equal("tardia" in info, false);
  // Preparação sem vantagens em d6 não espera nada.
  info = { type: "initiative", first: false, boons: false };
  vantagens.deferBoons(info, ator);
  assert.equal("tardia" in info, false);
  game.modules.delete("midi-qol");
});

test("termo dos dados de vantagem: Nd6kh depois do d20, no lugar do segundo d20", () => {
  configuracoes.clear();
  // Desvantagem do dnd5e numa rolagem sem os dados do Noite (a iniciativa): sai o modificador do d20 e entra o d6.
  let roll = rolagemFalsa({ advantageMode: -1, modificadores: ["dis"], [MODULE_ID]: { boons: true, first: false, vantagens: 0, desvantagens: 1 } }, [new OperatorTerm({ operator: "+" }), new NumericTerm({ number: 2 })]);
  vantagens.applyBoons(roll, roll.options[MODULE_ID]);
  assert.deepEqual(roll.terms.map((t) => t.constructor.name), ["Die", "OperatorTerm", "Die", "OperatorTerm", "NumericTerm"]);
  assert.deepEqual([roll.terms[0].number, roll.terms[0].modifiers], [1, []]);
  assert.equal(roll.terms[1].operator, "-");
  assert.deepEqual([roll.terms[2].number, roll.terms[2].faces, roll.terms[2].modifiers], [1, 6, ["kh"]]);
  assert.deepEqual(roll.terms[2].options[MODULE_ID], { boon: -1, vantagens: 0, desvantagens: 1 });
  assert.equal(roll.options.advantageMode, -1);
  // Aplicar de novo não acumula termos.
  vantagens.applyBoons(roll, roll.options[MODULE_ID]);
  assert.equal(roll.terms.length, 5);

  // Três níveis de Flanco e uma desvantagem: 2d6, somado.
  roll = rolagemFalsa({ advantageMode: 1, modificadores: ["adv"], [MODULE_ID]: { boons: true, first: true, params: {}, vantagens: 3, desvantagens: 1 } });
  vantagens.applyBoons(roll, roll.options[MODULE_ID]);
  assert.deepEqual([roll.terms[1].operator, roll.terms[2].number, roll.terms[2].modifiers], ["+", 2, ["kh"]]);
  assert.equal(roll.options.advantageMode, 1);
  // Anulam-se: nenhum dado, modo normal.
  roll = rolagemFalsa({ advantageMode: 1, modificadores: ["adv"], [MODULE_ID]: { boons: true, vantagens: 2, desvantagens: 2 } });
  vantagens.applyBoons(roll, roll.options[MODULE_ID]);
  assert.deepEqual([roll.terms.length, roll.terms[0].modifiers, roll.options.advantageMode], [1, [], 0]);
  // Sem contagem gravada: o modo do dnd5e, com um dado.
  roll = rolagemFalsa({ advantageMode: 1, modificadores: ["adv2"], [MODULE_ID]: { boons: true } });
  vantagens.applyBoons(roll, roll.options[MODULE_ID]);
  assert.deepEqual([roll.terms[1].operator, roll.terms[2].number, roll.terms[0].modifiers], ["+", 1, []]);
});

test("termo refeito da fórmula (Roll#clone): reconhecido pelo lugar e pela contagem", () => {
  configuracoes.clear();
  const info = { boons: true, first: false, vantagens: 0, desvantagens: 2, fontes: { vantagens: [], desvantagens: ["Core flags", "Cego"] } };
  const pool = new Die({ number: 2, faces: 6, modifiers: ["kh"], options: { flavor: "disadvantage" }, results: [{ result: 2, active: false, discarded: true }, { result: 5, active: true }] });
  const d20 = new Die({ faces: 20, results: [{ result: 13, active: true }] });
  const roll = { _evaluated: true, terms: [d20, new OperatorTerm({ operator: "-" }), pool, new OperatorTerm({ operator: "+" }), new NumericTerm({ number: 2 })], options: { [MODULE_ID]: info }, d20 };
  assert.deepEqual(vantagens.boonTerm(roll), { term: pool, index: 2 });
  const lido = resultado.readBoonOnly(roll);
  assert.deepEqual(lido.boon, { sign: -1, count: 2, value: 5, vantagens: 0, desvantagens: 2 });
  assert.deepEqual(lido.sources, { vantagens: [], desvantagens: ["Core flags", "Cego"] });
  // Outro dado no mesmo lugar não é confundido: sinal, quantidade, faces e modificador têm de bater.
  for (const outro of [
    [new OperatorTerm({ operator: "+" }), pool],
    [new OperatorTerm({ operator: "-" }), new Die({ number: 1, faces: 6, modifiers: ["kh"] })],
    [new OperatorTerm({ operator: "-" }), new Die({ number: 2, faces: 4, modifiers: ["kh"] })],
    [new OperatorTerm({ operator: "-" }), new Die({ number: 2, faces: 6, modifiers: [] })]
  ]) {
    assert.equal(vantagens.boonTerm({ terms: [d20, ...outro], options: { [MODULE_ID]: info } }), null);
  }
  // Sem contagem gravada, ou com as duas se anulando, não há termo a procurar.
  assert.equal(vantagens.boonTerm({ terms: [d20, new OperatorTerm({ operator: "-" }), pool], options: { [MODULE_ID]: { boons: true } } }), null);
  assert.equal(vantagens.boonTerm({ terms: [d20, new OperatorTerm({ operator: "-" }), pool], options: { [MODULE_ID]: { boons: true, vantagens: 2, desvantagens: 2 } } }), null);
  // O termo com a marca vem primeiro.
  const marcado = new Die({ number: 2, faces: 6, modifiers: ["kh"], options: { [MODULE_ID]: { boon: -1, vantagens: 0, desvantagens: 2 } } });
  assert.deepEqual(vantagens.boonTerm({ terms: [d20, new OperatorTerm({ operator: "-" }), marcado], options: { [MODULE_ID]: info } }), { term: marcado, index: 2 });

  // Rolagem sem vantagem nem desvantagem, e rolagem com os dados do Noite: sem a linha das vantagens só.
  assert.equal(resultado.readBoonOnly({ _evaluated: true, terms: [d20], d20, options: { [MODULE_ID]: { boons: true, first: false, vantagens: 0, desvantagens: 0 } } }), null);
  assert.equal(resultado.readBoonOnly({ _evaluated: true, terms: [d20], d20, options: { [MODULE_ID]: { boons: true, first: true, params: {}, vantagens: 1, desvantagens: 0 } } }), null);
  assert.equal(resultado.readBoonOnly({ _evaluated: true, terms: [d20], d20, options: {} }), null);
  // Vantagens que se anularam aparecem, sem dado.
  assert.deepEqual(resultado.readBoonOnly({ _evaluated: true, terms: [d20], d20, options: { [MODULE_ID]: { boons: true, first: false, vantagens: 1, desvantagens: 1 } } }).boon, { sign: 0, count: 0, value: 0, vantagens: 1, desvantagens: 1 });
});

test("cartão do midi-qol: a fórmula sem os rótulos dos termos ainda acha a rolagem", () => {
  const { bareFormula } = chat;
  assert.equal(bareFormula("1d20 + 1d6kh[vantagem] - 1[Exaustão]"), "1d20 + 1d6kh - 1");
  assert.equal(bareFormula("1d20 + 3[Força] + 3[Proficiência]"), bareFormula(" 1d20 +  3 + 3 "));
  assert.notEqual(bareFormula("1d20 + 1d6kh[vantagem]"), bareFormula("1d20 + 2d6kh[vantagem]"));
});

test("idiomas: as mesmas chaves, e as do código existem", () => {
  const plano = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? plano(v, `${p}${k}.`) : [`${p}${k}`]));
  const pt = plano(JSON.parse(ler("lang", "pt-BR.json")));
  const en = plano(JSON.parse(ler("lang", "en.json")));
  assert.deepEqual([...pt].sort(), [...en].sort());
  const manifesto = JSON.parse(ler("module.json"));
  assert.equal(manifesto.id, MODULE_ID);
  assert.ok(manifesto.download.endsWith(`/releases/download/v${manifesto.version}/module.zip`), manifesto.download);
  for (const arquivo of [...manifesto.esmodules, ...manifesto.styles, ...manifesto.languages.map((l) => l.path), manifesto.license]) {
    assert.ok(ler(arquivo).length > 0, arquivo);
  }

  // Chaves citadas no código: inteiras, ou até o primeiro `${...}`, que vale por qualquer final.
  const arquivos = (pasta) => readdirSync(join(RAIZ, pasta)).flatMap((nome) => {
    const caminho = join(pasta, nome);
    return statSync(join(RAIZ, caminho)).isDirectory() ? arquivos(caminho) : [caminho];
  });
  const citadas = new Set();
  for (const arquivo of [...arquivos("scripts"), ...arquivos("templates")]) {
    for (const [, chave] of ler(arquivo).matchAll(/["`](NOITE_KARMIC\.[^"`]*)["`]/g)) citadas.add(chave);
  }
  const usada = new Set();
  for (const chave of citadas) {
    const partes = chave.split(/\$\{[^}]*\}/).map((x) => x.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
    const padrao = new RegExp(`^${partes.join("[^.]+")}$`);
    const achadas = en.filter((k) => padrao.test(k));
    assert.ok(achadas.length, `o código cita ${chave}, que não existe`);
    for (const k of achadas) usada.add(k);
  }
  assert.deepEqual(en.filter((k) => !usada.has(k)), [], "textos que o código não usa");
});
