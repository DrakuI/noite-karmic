/**
 * Leitura do resultado relativo de uma rolagem já avaliada (de uma mensagem ou recém-rolada).
 */

import { MODULE_ID } from "../constants.mjs";
import { ladderKey, outcomeLevel } from "../engine/index.mjs";
import { boonTerm, usesBoons } from "./boons.mjs";

const firstFinite = (values, fallback) => {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
};

/**
 * Valor de um termo de dados como saiu. Quem troca o total depois de rolar (a Força Indomável do bárbaro, por
 * exemplo: o valor de Força no lugar do total) descarta todos os dados e soma o valor novo como número; o
 * total do termo cai para 0, mas a face continua a que saiu. Sem resultado ativo, vale o que o termo manteria:
 * o maior com `kh` (os d6 de vantagem), o menor com `kl`, senão o último que não foi rerrolado.
 * @param {DiceTerm} term
 * @returns {{ value: number, discarded: boolean }}
 */
export function rolledValue(term) {
  const results = (term?.results ?? []).filter((r) => Number.isFinite(r?.result));
  if (!results.length || results.some((r) => r.active !== false)) return { value: term?.total, discarded: false };
  const kept = results.filter((r) => !r.rerolled);
  const values = (kept.length ? kept : results).map((r) => r.result);
  const modifiers = (term.modifiers ?? []).map((m) => String(m).toLowerCase());
  const value = modifiers.some((m) => m.startsWith("kl")) ? Math.min(...values)
    : modifiers.some((m) => /^kh?\d*$/.test(m)) ? Math.max(...values)
      : values.at(-1);
  return { value, discarded: true };
}

/**
 * @typedef {object} NoiteRollResult
 * @property {object} info      Preparação gravada na rolagem (tipo, atributo, partes removidas, parâmetros).
 * @property {number} face      Face mantida do primeiro dado, depois de mínimo e máximo; com os dados
 *   descartados por uma troca do total, a face que saiu.
 * @property {boolean} replaced  Os dados foram descartados e o total veio de um valor posto no lugar deles.
 * @property {-1|0|1} first     −1 para o 1, +1 para o 20, 0 entre os dois (limiares de crítico do dnd5e).
 * @property {-1|0|1} yy        Dado escondido como saiu: yin, neutro ou yang.
 * @property {-1|0|1} effective Dado escondido depois da regra 4: yin com 20 no primeiro, ou yang com 1, vale neutro.
 * @property {{ yang: number, yin: number }} chances
 * @property {number} level     Nível de −3 a 3.
 * @property {string|null} uid  Id da avaliação, igual em cópias da rolagem; null em rolagens antigas.
 * @property {{ sign: number, count: number, value: number, vantagens: number, desvantagens: number }|null} boon
 *   Vantagens e desvantagens: quantas de cada lado e, depois de se anularem, o sinal (+1 sobram vantagens, −1
 *   desvantagens, 0 se anularam), quantos d6 rolaram e o maior; null sem nenhuma.
 * @property {{ vantagens: string[], desvantagens: string[], renuncias: string[] }|null} sources
 *   Fontes contadas de cada lado e as vantagens renunciadas ("Ataque Brutal −1").
 */

/**
 * @param {Roll} roll
 * @returns {NoiteRollResult|null}  null para rolagens que o módulo não moldou.
 */
export function readRollResult(roll) {
  if (!roll?._evaluated) return null;
  const info = roll.options?.[MODULE_ID];
  if (!info) return null;
  const die = roll.d20;
  const extra = die?.options?.[MODULE_ID];
  if (!die || !Number.isFinite(extra?.yy)) return null;

  const rolled = rolledValue(die);
  const face = rolled.value;
  const critical = firstFinite([die.options.criticalSuccess, roll.options.criticalSuccess], 20);
  const fumble = firstFinite([die.options.criticalFailure, roll.options.criticalFailure], 1);
  const first = face >= critical ? 1 : face <= fumble ? -1 : 0;
  const yy = Math.sign(extra.yy);
  const effective = first * yy < 0 ? 0 : yy;
  return {
    info, face, first, yy, effective,
    replaced: rolled.discarded,
    chances: extra.chances ?? null,
    level: outcomeLevel(first, yy),
    uid: typeof extra.uid === "string" && extra.uid ? extra.uid : null,
    boon: readBoon(roll, info),
    sources: readSources(info)
  };
}

/** Fontes contadas de cada lado e as vantagens renunciadas, como gravadas na preparação; null sem elas. */
function readSources(info) {
  if (!info?.fontes || (typeof info.fontes !== "object")) return null;
  return {
    vantagens: [...(info.fontes.vantagens ?? [])],
    desvantagens: [...(info.fontes.desvantagens ?? [])],
    renuncias: [...(info.fontes.renuncias ?? [])]
  };
}

/** Vantagens e desvantagens da rolagem: o termo dos d6 e as quantidades gravadas na preparação. */
function readBoon(roll, info) {
  const pool = boonTerm(roll)?.term ?? null;
  const own = pool?.options?.[MODULE_ID] ?? {};
  const count = (value) => (Number.isFinite(Number(value)) && (value !== null) ? Math.max(Math.trunc(Number(value)), 0) : null);
  const vantagens = count(own.vantagens) ?? count(info.vantagens);
  const desvantagens = count(own.desvantagens) ?? count(info.desvantagens);
  const rolled = pool ? rolledValue(pool) : null;
  if (pool && Number.isFinite(rolled.value)) {
    // O termo refeito da fórmula não traz o sinal: vale o da contagem.
    const sign = Math.sign(Number(own.boon)) || Math.sign((vantagens ?? 0) - (desvantagens ?? 0));
    return {
      sign,
      count: pool.number,
      value: rolled.value,
      vantagens: vantagens ?? (sign > 0 ? pool.number : 0),
      desvantagens: desvantagens ?? (sign < 0 ? pool.number : 0)
    };
  }
  return vantagens || desvantagens
    ? { sign: 0, count: 0, value: 0, vantagens: vantagens ?? 0, desvantagens: desvantagens ?? 0 }
    : null;
}

/**
 * Vantagens e desvantagens de uma rolagem avaliada que não usa os dados do Noite (tipo no d20 do D&D, ataque
 * com bônus fixo, teste contra a morte): só o que a linha das vantagens do chat mostra.
 * @param {Roll} roll
 * @returns {{ info: object, boon: object, sources: object|null }|null}  null sem vantagem nem desvantagem, e
 *   nas rolagens com os dados do Noite (ver `readRollResult`).
 */
export function readBoonOnly(roll) {
  if (!roll?._evaluated) return null;
  const info = roll.options?.[MODULE_ID];
  if (!usesBoons(info) || info.params || !roll.d20) return null;
  const boon = readBoon(roll, info);
  return boon ? { info, boon, sources: readSources(info) } : null;
}

/**
 * Sucesso da rolagem contra o alvo gravado nela, ou null sem alvo. Em ataques, 20 acerta e 1 erra,
 * como no dnd5e.
 * @param {Roll} roll
 * @param {NoiteRollResult} result
 * @returns {boolean|null}
 */
export function rollSuccess(roll, result) {
  const target = firstFinite([roll.options?.target], null);
  if (target === null) return null;
  if (result.info.type === "attack" && result.first !== 0) return result.first > 0;
  return roll.total >= target;
}

/** Chave da escada da Sorte, ou null sem alvo. */
export function rollLadder(roll, result) {
  const success = rollSuccess(roll, result);
  return success === null ? null : ladderKey(result.level, success);
}
