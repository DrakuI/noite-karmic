/**
 * Configurações do módulo e leitura já sanitizada.
 */

import {
  MODULE_ID, ROLL_TYPES, ROLL_MODES, ROLL_TYPE_DEFAULTS, EFFECT_SOUNDS, EFFECT_MACROS, BOON_LIMIT,
  FIRST_DIE_SPECS, HIDDEN_DIE_SPECS, MAPPING_SPECS, specDefaults, sanitizeSpecs
} from "./constants.mjs";

export const ACTOR_SCOPES = Object.freeze(["all", "players", "npcs"]);

/** Antecipação padrão do som, em ms antes de o dado parar. */
export const DEFAULT_SOUND_LEAD = 800;

/**
 * Registra configurações e menus. Chamado no `init`.
 * @param {Record<string, typeof foundry.applications.api.ApplicationV2>} apps
 */
export function registerSettings({ RollTypesApp, EffectsApp, FirstDieApp, HiddenDieApp, SimulatorApp }) {
  const register = (key, data) => game.settings.register(MODULE_ID, key, data);

  register("enabled", {
    name: "NOITE_KARMIC.Settings.Enabled.Name",
    hint: "NOITE_KARMIC.Settings.Enabled.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  register("ladder", {
    name: "NOITE_KARMIC.Settings.Ladder.Name",
    hint: "NOITE_KARMIC.Settings.Ladder.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  register("boonLimit", {
    name: "NOITE_KARMIC.Settings.BoonLimit.Name",
    hint: "NOITE_KARMIC.Settings.BoonLimit.Hint",
    scope: "world",
    config: true,
    type: Number,
    range: { min: BOON_LIMIT.min, max: BOON_LIMIT.max, step: 1 },
    default: BOON_LIMIT.value
  });

  register("boonsEverywhere", {
    name: "NOITE_KARMIC.Settings.BoonsEverywhere.Name",
    hint: "NOITE_KARMIC.Settings.BoonsEverywhere.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true
  });

  register("boonStatuses", {
    name: "NOITE_KARMIC.Settings.BoonStatuses.Name",
    hint: "NOITE_KARMIC.Settings.BoonStatuses.Hint",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true
  });

  register("tooltipDetails", {
    name: "NOITE_KARMIC.Settings.Tooltip.Name",
    hint: "NOITE_KARMIC.Settings.Tooltip.Hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  // Editadas pelos menus, fora da lista padrão.
  register("rollTypes", { scope: "world", config: false, type: Object, default: { ...ROLL_TYPE_DEFAULTS } });
  register("actorScope", { scope: "world", config: false, type: String, default: "all" });
  register("mapping", { scope: "world", config: false, type: Object, default: specDefaults(MAPPING_SPECS) });
  register("firstDie", { scope: "world", config: false, type: Object, default: specDefaults(FIRST_DIE_SPECS) });
  register("hiddenDie", { scope: "world", config: false, type: Object, default: specDefaults(HIDDEN_DIE_SPECS) });
  for (const key of Object.values(EFFECT_SOUNDS)) register(key, { scope: "world", config: false, type: String, default: "" });
  for (const key of Object.values(EFFECT_MACROS)) register(key, { scope: "world", config: false, type: String, default: "" });
  register("soundLead", { scope: "world", config: false, type: Number, default: DEFAULT_SOUND_LEAD });
  register("soundVolume", { scope: "client", config: false, type: Number, default: 0.5 });

  const menu = (key, data) => game.settings.registerMenu(MODULE_ID, key, {
    name: `NOITE_KARMIC.Settings.${data.lang}.Name`,
    label: `NOITE_KARMIC.Settings.${data.lang}.Label`,
    hint: `NOITE_KARMIC.Settings.${data.lang}.Hint`,
    icon: data.icon,
    type: data.type,
    restricted: data.restricted
  });
  menu("rolls", { lang: "RollsMenu", icon: "fa-solid fa-dice-d20", type: RollTypesApp, restricted: true });
  menu("effects", { lang: "EffectsMenu", icon: "fa-solid fa-wand-magic-sparkles", type: EffectsApp, restricted: false });
  menu("firstDieMenu", { lang: "FirstDieMenu", icon: "fa-solid fa-dice-d20", type: FirstDieApp, restricted: true });
  menu("hiddenDieMenu", { lang: "HiddenDieMenu", icon: "fa-solid fa-yin-yang", type: HiddenDieApp, restricted: true });
  menu("simulator", { lang: "SimulatorMenu", icon: "fa-solid fa-chart-column", type: SimulatorApp, restricted: false });
}

const read = (key) => {
  try {
    return game.settings.get(MODULE_ID, key);
  } catch (err) {
    return undefined;
  }
};

export const isEnabled = () => read("enabled") !== false;

/**
 * Modo de dado de cada tipo de rolagem. Aceita o formato antigo (verdadeiro ou falso por tipo).
 * @returns {Record<string, "noite"|"primeiro"|"escondido"|"off">}
 */
export function getRollTypes() {
  const stored = read("rollTypes") ?? {};
  return Object.fromEntries(ROLL_TYPES.map((t) => {
    const value = stored[t];
    if (ROLL_MODES.includes(value)) return [t, value];
    if (value === true) return [t, "noite"];
    if (value === false) return [t, "off"];
    return [t, ROLL_TYPE_DEFAULTS[t]];
  }));
}

/** Modo de dado de um tipo; "off" para tipos desconhecidos. */
export const getRollMode = (type) => (ROLL_TYPES.includes(type) ? getRollTypes()[type] : "off");

export const isRollTypeEnabled = (type) => getRollMode(type) !== "off";

export function getActorScope() {
  const scope = read("actorScope");
  return ACTOR_SCOPES.includes(scope) ? scope : "all";
}

export const getMapping = () => sanitizeSpecs(MAPPING_SPECS, read("mapping"));
/** Variáveis do primeiro dado (sanitizadas). */
export const getFirstDie = () => sanitizeSpecs(FIRST_DIE_SPECS, read("firstDie"));
export const getHiddenDieConstants = () => sanitizeSpecs(HIDDEN_DIE_SPECS, read("hiddenDie"));

export const showLadder = () => read("ladder") !== false;
export const showTooltipDetails = () => read("tooltipDetails") !== false;

/** Caminho do som de um nível de efeito (−3, −2, 2, 3); vazio sem som. */
export const getEffectSound = (level) => String(read(EFFECT_SOUNDS[String(level)]) ?? "").trim();

/** Macro do módulo para um nível de efeito (UUID ou id), ou "". */
export const getEffectMacro = (level) => String(read(EFFECT_MACROS[String(level)]) ?? "").trim();

/** Volume dos sons de efeito neste cliente, entre 0 e 1. */
export function getSoundVolume() {
  const v = Number(read("soundVolume"));
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0.5;
}

/** Quanto antes de o dado parar o som começa, em ms. */
export function getSoundLead() {
  const v = Number(read("soundLead"));
  return Number.isFinite(v) ? Math.min(Math.max(v, 0), 10000) : DEFAULT_SOUND_LEAD;
}

/** Máximo de vantagens e de desvantagens por rolagem, de cada lado. */
export function getBoonLimit() {
  const n = Math.trunc(Number(read("boonLimit")));
  return Number.isFinite(n) ? Math.min(Math.max(n, BOON_LIMIT.min), BOON_LIMIT.max) : BOON_LIMIT.value;
}

/**
 * Vantagem e desvantagem em d6 em toda rolagem d20 do dnd5e, também nas que não usam o primeiro dado (tipo no
 * d20 do D&D, só o dado escondido, ataque com bônus fixo, teste contra a morte)?
 */
export const boonsEverywhere = () => read("boonsEverywhere") !== false;

/** O módulo acrescenta as condições Vantagem e Desvantagem? */
export const useBoonStatuses = () => read("boonStatuses") !== false;
