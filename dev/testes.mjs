/**
 * Testes fora do Foundry: motor do primeiro dado (variáveis por nível), nível no dado pela proficiência,
 * dado escondido, preparação das rolagens, contagem das fontes e termo dos dados de vantagem.
 * Uso: node --test dev/testes.mjs
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
  i18n: { localize: (k) => k, format: (k, d) => `${k} ${JSON.stringify(d)}` },
  settings: { get: (mod, chave) => { if (!configuracoes.has(chave)) throw new Error("não registrada"); return configuracoes.get(chave); } },
  modules: new Map(),
  system: { utils: { areKeysPressed: () => false } }
};
globalThis.fromUuidSync = () => null;

const constantes = await import("../scripts/constants.mjs");
const motor = await import("../scripts/engine/index.mjs");
const preparo = await import("../scripts/dnd5e/roll-config.mjs");
const vantagens = await import("../scripts/dnd5e/boons.mjs");
const fontes = await import("../scripts/dnd5e/sources.mjs");
const resultado = await import("../scripts/dnd5e/result.mjs");
const janelas = await import("../scripts/apps/config-app.mjs");

const { MODULE_ID, EXTRA_SOURCES, DEATH_TYPE, FIRST_DIE_SPECS, MAPPING_SPECS, HIDDEN_DIE_SPECS, specDefaults, sanitizeSpecs } = constantes;
const AC5E = "automated-conditions-5e";
const PADRAO = specDefaults(FIRST_DIE_SPECS);

/** Média, 20 e 1 do primeiro dado num nível, com as variáveis dadas. */
function media(indice, P = PADRAO) {
  const { pmf, ajustada, row } = motor.firstDieDistribution(indice, P);
  let soma = 0;
  for (let face = 1; face <= 20; face++) soma += face * pmf[face];
  return { media: soma, p20: pmf[20], p1: pmf[1], pmf, ajustada, row };
}

/** Tabela padrão da 1.9.0 (médias, 20 e 1 por linha), que as variáveis padrão reproduzem. */
function linhaDa190(i) {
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

test("primeiro dado: as variáveis padrão dão o dado da 1.9 e cada nível sai com a média dele", () => {
  let anterior = -Infinity;
  for (let i = 0; i <= 26; i++) {
    const m = media(i);
    const antiga = linhaDa190(i);
    for (const chave of ["media", "d20", "d1"]) {
      assert.ok(Math.abs(m.row[chave] - antiga[chave]) < 0.0051, `nível ${i}, ${chave}: ${m.row[chave]} × ${antiga[chave]}`);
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

test("dado escondido: somado ao valor e porcentagens da janela", () => {
  const mapa = specDefaults(MAPPING_SPECS);
  assert.equal(motor.scoreToAtr(14, { ...mapa, VALOR_EXTRA: 2 }), motor.scoreToAtr(16, mapa));
  assert.equal(motor.scoreToAtr(10, mapa), 1);
  const grupos = [
    { id: "a", setting: "mapping", specs: MAPPING_SPECS, keys: ["VALOR_EXTRA"] },
    { id: "b", setting: "hiddenDie", specs: HIDDEN_DIE_SPECS, keys: ["NEUTRO_CENTRO"] }
  ];
  const valores = janelas.valuesFromForm(grupos, { "mapping.VALOR_EXTRA": 2, "hiddenDie.NEUTRO_CENTRO": 85, "hiddenDie.CENTRO": null });
  assert.equal(valores.mapping.VALOR_EXTRA, 2);
  assert.equal(valores.mapping.VALOR_REF, 10);
  assert.ok(Math.abs(valores.hiddenDie.NEUTRO_CENTRO - 0.85) < 1e-12);
  assert.equal(valores.hiddenDie.CENTRO, 1);
  const chances = motor.secondDieChances({ atr: 1 }, valores.hiddenDie);
  assert.ok(Math.abs(chances.neutro - 0.85) < 1e-12 && Math.abs(chances.yang - 0.075) < 1e-12);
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
  assert.deepEqual([0, 3, 4.5, 9, 18].map(motor.legacyIndex), [0, 1, 5, 17, 26]);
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

test("id anterior: opções das rolagens antigas, configurações de cliente e do mundo", async () => {
  const { LEGACY_ID, aliasLegacyRoll, migrateClientSettings, migrateWorldSettings } = await import("../scripts/legacy.mjs");

  // Rolagem gravada sob o id anterior: opções na rolagem, no d20 e num termo dentro de um PoolTerm.
  const antiga = { level: 2, yy: 1 };
  const roll = {
    options: { [LEGACY_ID]: antiga },
    terms: [{ options: { [LEGACY_ID]: { uid: "a" } } }, { options: {}, rolls: [{ options: {}, terms: [{ options: { [LEGACY_ID]: { boon: 1 } } }] }] }]
  };
  aliasLegacyRoll(roll);
  assert.equal(roll.options[MODULE_ID], antiga);
  assert.deepEqual(roll.terms[0].options[MODULE_ID], { uid: "a" });
  assert.deepEqual(roll.terms[1].rolls[0].terms[0].options[MODULE_ID], { boon: 1 });
  assert.equal(Object.hasOwn(roll.terms[1].options, MODULE_ID), false);
  const atual = { options: { [LEGACY_ID]: { level: 1 }, [MODULE_ID]: { level: 3 } } };
  aliasLegacyRoll(atual);
  assert.equal(atual.options[MODULE_ID].level, 3, "o id atual não é sobrescrito");

  // Configurações: só as do módulo, só o que o id atual ainda não tem.
  const registrada = (key, scope, namespace = MODULE_ID) => [`${namespace}.${key}`, { key, namespace, scope }];
  const registradas = new Map([
    registrada("soundVolume", "client"), registrada("tooltipDetails", "client"),
    registrada("boonLimit", "world"), registrada("soundMajor", "world"), registrada("ladder", "world"),
    registrada("enabled", "world", "outro")
  ]);
  const local = new Map([[`${LEGACY_ID}.soundVolume`, "1"], [`${LEGACY_ID}.tooltipDetails`, "false"], [`${MODULE_ID}.tooltipDetails`, "true"]]);
  const cliente = { getItem: (k) => (local.has(k) ? local.get(k) : null), setItem: (k, v) => local.set(k, v) };
  const doc = (key, value, user = null) => ({ key, user, _source: { value: JSON.stringify(value) } });
  const mundo = [
    doc(`${LEGACY_ID}.boonLimit`, 4), doc(`${LEGACY_ID}.soundMajor`, "sons/maior.mp3"), doc(`${LEGACY_ID}.ladder`, false),
    doc(`${MODULE_ID}.ladder`, true), doc(`${LEGACY_ID}.enabled`, false)
  ];
  const gravadas = [];
  const antes = { settings: game.settings, users: game.users };
  game.settings = {
    ...antes.settings,
    settings: registradas,
    storage: new Map([["client", cliente], ["world", mundo]]),
    set: async (ns, chave, valor) => { gravadas.push([ns, chave, valor]); }
  };
  try {
    migrateClientSettings();
    assert.equal(local.get(`${MODULE_ID}.soundVolume`), "1");
    assert.equal(local.get(`${MODULE_ID}.tooltipDetails`), "true", "o valor do id atual fica");

    game.users = { activeGM: { isSelf: false } };
    await migrateWorldSettings();
    assert.deepEqual(gravadas, [], "só o GM ativo grava");

    game.users = { activeGM: { isSelf: true } };
    await migrateWorldSettings();
    assert.deepEqual(gravadas, [[MODULE_ID, "boonLimit", 4], [MODULE_ID, "soundMajor", "sons/maior.mp3"]]);
  } finally {
    game.settings = antes.settings;
    game.users = antes.users;
  }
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
  assert.deepEqual(info.params, { atr: 4, indice: 1 });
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

  // Com a configuração desligada: só as rolagens com o primeiro dado têm vantagens em d6.
  configuracoes.set("boonsEverywhere", false);
  assert.equal(preparo.prepareRollConfig({ parts: ["@mod"], data: dados(), options: {} }, { type: "initiative", actor: ator }), null);
  assert.equal(preparo.prepareRollConfig({ parts: ["5"], data: dados(), options: {} }, { type: "attack", actor: ator }), null);
  assert.equal(preparo.prepareRollConfig({ parts: [], data: dados(), options: {} }, { type: DEATH_TYPE, actor: ator }), null);
  info = preparo.prepareRollConfig({ parts: ["@mod", "@prof"], data: dados(), options: {} }, { type: "skill", actor: ator });
  assert.deepEqual({ first: info.first, hidden: info.hidden, boons: info.boons }, { first: false, hidden: true, boons: false });
  info = preparo.prepareRollConfig({ parts: ["@mod", "@prof"], data: dados(), options: {} }, { type: "save", actor: ator });
  assert.deepEqual({ first: info.first, boons: info.boons }, { first: true, boons: true });
  assert.equal(preparo.usesBoonDice("initiative"), false);
  assert.equal(preparo.usesBoonDice("save"), true);
  configuracoes.delete("boonsEverywhere");
  configuracoes.delete("rollTypes");
  assert.equal(preparo.usesBoonDice("initiative"), true);
  assert.equal(preparo.usesBoonDice(DEATH_TYPE), true);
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

test("preparações de versões anteriores: as vantagens em d6 seguem o primeiro dado", () => {
  assert.equal(vantagens.usesBoons({ first: true, hidden: true, params: { atr: 1, mst: 3 } }), true);
  assert.equal(vantagens.usesBoons({ first: false, hidden: true, params: { atr: 1, mst: 3 } }), false);
  assert.equal(vantagens.usesBoons({ first: true }), false);
  assert.equal(vantagens.usesBoons({ first: false, boons: true }), true);
  assert.equal(vantagens.usesBoons({ first: true, boons: false, params: {} }), false);
  assert.equal(vantagens.usesBoons(null), false);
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
  const workflow = { attackRollModifierTracker: { attribution: { ADV: { "noite-condicoes.flanco.1": "Flanco 1", "noite-condicoes.flanco.2": "Flanco 2", keyPress: "Keypress" }, DIS: {} } } };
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
  assert.deepEqual(lido.sources, { vantagens: [], desvantagens: ["Core flags", "Cego"], renuncias: [] });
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

test("idiomas: as mesmas chaves, e as do código existem", () => {
  const plano = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? plano(v, `${p}${k}.`) : [`${p}${k}`]));
  const pt = plano(JSON.parse(ler("lang", "pt-BR.json")));
  const en = plano(JSON.parse(ler("lang", "en.json")));
  assert.deepEqual([...pt].sort(), [...en].sort());
  for (const chave of ["NOITE_KARMIC.Settings.BoonsEverywhere.Name", "NOITE_KARMIC.Settings.BoonsEverywhere.Hint", "NOITE_KARMIC.Boons.Unnamed", "NOITE_KARMIC.Details.Boons"]) {
    assert.ok(pt.includes(chave), chave);
  }
  const manifesto = JSON.parse(ler("module.json"));
  assert.equal(manifesto.id, MODULE_ID);
  assert.ok(manifesto.download.endsWith(`/releases/download/v${manifesto.version}/module.zip`), manifesto.download);
  for (const arquivo of [...manifesto.esmodules, ...manifesto.styles, ...manifesto.languages.map((l) => l.path), manifesto.license]) {
    assert.ok(ler(arquivo).length > 0, arquivo);
  }
  for (const chave of ["NOITE_KARMIC.FirstDie.Title", "NOITE_KARMIC.HiddenDie.Title", "NOITE_KARMIC.Kind.especialista", "NOITE_KARMIC.Details.LevelFraction", "NOITE_KARMIC.Settings.FirstDieMenu.Name", "NOITE_KARMIC.Settings.HiddenDieMenu.Name", "NOITE_KARMIC.Const.NIVEL_EXTRA.Label", "NOITE_KARMIC.Const.VALOR_EXTRA.Hint"]) {
    assert.ok(pt.includes(chave), chave);
  }
  for (const velha of ["NOITE_KARMIC.Const.T_PISO", "NOITE_KARMIC.Levels.Title", "NOITE_KARMIC.Settings.ConfigMenu.Name", "NOITE_KARMIC.Simulator.Prof"]) assert.ok(!pt.includes(velha), velha);
});
