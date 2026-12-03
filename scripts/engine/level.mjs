/**
 * Nível que entra no primeiro dado, a partir do nível de quem rola (ND nos NPCs) e do tipo de proficiência da
 * rolagem, com as variáveis NIVEL_EXTRA, FRACAO_METADE e PROF_ESPECIALISTA (padrões 0, 0,5 e 1):
 *  - sem proficiência: 0 (o nível não conta);
 *  - pau para toda obra (metade da proficiência): (nível + NIVEL_EXTRA) × FRACAO_METADE;
 *  - proficiente: nível + NIVEL_EXTRA;
 *  - especialista: nível + NIVEL_EXTRA + PROF_ESPECIALISTA × bônus de proficiência.
 * Acima de 20 só especialistas chegam (nível 20 + bônus 6 = 26 com os padrões).
 *
 * Funções puras: sem dependência do Foundry.
 */

import { MAX_INDEX } from "./first-die.mjs";

export const PROFICIENCY_KINDS = Object.freeze(["nenhuma", "metade", "proficiente", "especialista"]);

/** Nível máximo das rolagens de versões anteriores: nível 20 + bônus de proficiência 6. */
const LEGACY_MAX = 26;

/** Proficiência por nível nas versões anteriores (maestria = proficiência × 1,5). */
export const LEGACY_MST_SCALE = 1.5;

const num = (x, fallback = 0) => (Number.isFinite(Number(x)) ? Number(x) : fallback);
const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

/** Bônus de proficiência do D&D 5e para um nível (ou ND): +2 do 1 ao 4, +3 do 5 ao 8… */
export const proficiencyBonus = (level) => Math.floor((Math.max(num(level, 1), 1) + 7) / 4);

/**
 * Tipo de proficiência pela proficiência que a rolagem soma no D&D dividida pelo bônus de proficiência:
 * metade (pau para toda obra, Atleta Notável) abaixo de 0,75; proficiente até 1,5; especialista daí para cima.
 * @param {number} prof  Valor de @prof na rolagem (0 sem proficiência).
 * @param {number} pb    Bônus de proficiência do ator.
 * @returns {"nenhuma"|"metade"|"proficiente"|"especialista"}
 */
export function proficiencyKind(prof, pb) {
  const p = num(prof);
  if (p <= 0) return "nenhuma";
  const bonus = num(pb);
  if (bonus <= 0) return "proficiente";
  const ratio = p / bonus;
  if (ratio < 0.75) return "metade";
  if (ratio < 1.5) return "proficiente";
  return "especialista";
}

/**
 * Nível que entra no dado: o nível do personagem, ou o ND do NPC (abaixo de 1 vale 1, acima de 20 vale 20).
 * Rolagem com proficiência tem pelo menos nível 1.
 */
export const diceLevel = (level) => clamp(num(level, 1), 1, 20);

/**
 * Nível que entra no primeiro dado.
 * @param {{ level: number, pb: number, kind: string, rules?: Record<string, number> }} input
 *   `rules`: variáveis do primeiro dado (só NIVEL_EXTRA, FRACAO_METADE e PROF_ESPECIALISTA contam aqui).
 * @returns {number}  Entre 0 e MAX_INDEX; fracionário com meia proficiência e nível ímpar.
 */
export function levelIndex({ level = 1, pb = 2, kind = "proficiente", rules = {} } = {}) {
  if (!["metade", "proficiente", "especialista"].includes(kind)) return 0;
  const base = diceLevel(level) + num(rules.NIVEL_EXTRA, 0);
  let indice = base;
  if (kind === "metade") indice = base * num(rules.FRACAO_METADE, 0.5);
  else if (kind === "especialista") indice = base + num(rules.PROF_ESPECIALISTA, 1) * Math.max(num(pb), 0);
  return clamp(indice, 0, MAX_INDEX);
}

/**
 * Índice para a maestria gravada por versões anteriores (proficiência × 1,5): o primeiro nível de cada faixa de
 * proficiência (+2 → 1, +3 → 5, … +6 → 17).
 */
export function legacyIndex(mst) {
  const prof = num(mst) / LEGACY_MST_SCALE;
  return prof > 0 ? clamp(4 * prof - 7, 1, LEGACY_MAX) : 0;
}
