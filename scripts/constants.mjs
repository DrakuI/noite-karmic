/**
 * Identificadores e valores padrão do módulo. Sem dependência do Foundry: o motor e os testes importam daqui.
 */

export const MODULE_ID = "noite-karmic";

/**
 * Tipos de rolagem d20 do dnd5e que o módulo pode moldar, na ordem do menu de rolagens. O teste contra
 * a morte fica sempre fora.
 */
export const ROLL_TYPES = Object.freeze(["check", "attack", "concentration", "initiative", "save", "skill", "tool"]);

/**
 * Modos de dado por tipo de rolagem:
 *  noite     — atributo e proficiência saem da fórmula; primeiro dado moldado e dado escondido;
 *  primeiro  — atributo e proficiência saem da fórmula; só o primeiro dado, sem dado escondido;
 *  escondido — fórmula e d20 do dnd5e intactos; só o dado escondido;
 *  off       — fórmula e d20 do dnd5e, sem os dados do Noite.
 * A vantagem e a desvantagem em d6 não dependem do modo: com a configuração `boonsEverywhere` (ligada por
 * padrão) valem em toda rolagem d20; sem ela, só nos modos com o primeiro dado.
 */
export const ROLL_MODES = Object.freeze(["noite", "primeiro", "escondido", "off"]);

/**
 * Tipo do teste contra a morte nas preparações gravadas. Não entra em `ROLL_TYPES`: nunca usa os dados do
 * Noite, só a vantagem e a desvantagem em d6.
 */
export const DEATH_TYPE = "death";

/** Modo padrão de cada tipo. Concentração e iniciativa começam fora. */
export const ROLL_TYPE_DEFAULTS = Object.freeze({
  check: "noite",
  attack: "noite",
  concentration: "off",
  initiative: "off",
  save: "noite",
  skill: "noite",
  tool: "noite"
});

/** Configuração do caminho de som de cada efeito, pelo nível do resultado relativo. */
export const EFFECT_SOUNDS = Object.freeze({
  "3": "soundMajor",
  "2": "soundMinor",
  "-2": "soundMinorNeg",
  "-3": "soundMajorNeg"
});

/** Configuração da macro de cada efeito (UUID ou id), pelo nível do resultado relativo. */
export const EFFECT_MACROS = Object.freeze({
  "3": "macroMajor",
  "2": "macroMinor",
  "-2": "macroMinorNeg",
  "-3": "macroMajorNeg"
});

/** Ordem dos efeitos nos menus: os do 20 primeiro, do maior para o menor. */
export const EFFECT_ORDER = Object.freeze(["3", "2", "-2", "-3"]);

/**
 * Flag do ator com os efeitos próprios: `flags.noite-karmic.efeitos = { "3": { som, macro }, ... }`. Campo
 * vazio usa o do módulo.
 */
export const ACTOR_EFFECTS_FLAG = "efeitos";

/**
 * Opção de rolagem em que outros módulos nomeiam fontes de vantagem e de desvantagem que não passam pelo
 * midi-qol nem pelo Automated Conditions 5e: `options.noiteFontes = { vantagens: string[], desvantagens:
 * string[] }`. Cada nome conta como uma fonte (sources.mjs).
 */
export const EXTRA_SOURCES = "noiteFontes";

/** Flag do ator que o tira do sistema: `flags.noite-karmic.ignorar`. */
export const IGNORE_FLAG = "ignorar";

/**
 * Condições genéricas de vantagem e de desvantagem. O contador da condição (Status Icon Counters) diz quantas
 * vantagens ou desvantagens ela dá; sem contador, uma.
 */
export const BOON_STATUSES = Object.freeze({
  boon: Object.freeze({ id: "vantagem", img: `modules/${MODULE_ID}/icons/vantagem.svg` }),
  bane: Object.freeze({ id: "desvantagem", img: `modules/${MODULE_ID}/icons/desvantagem.svg` })
});

/**
 * Máximo de vantagens e de desvantagens por rolagem, cada lado contado antes de se anularem. Shadow of the Demon
 * Lord não tem teto de quantidade; o limite existe para o seletor e o simulador, e com 6 dados o maior d6 já
 * fica em 5,56 de média (com 10, 5,82).
 */
export const BOON_LIMIT = Object.freeze({ value: 6, min: 1, max: 10 });

/**
 * Primeiro dado: variáveis que montam o dado de cada nível (engine/level.mjs e engine/first-die.mjs).
 *
 * Nível que entra no dado (só nas rolagens com proficiência; sem proficiência o nível não conta):
 *  NIVEL_EXTRA        somado ao nível de quem rola (ao ND, num NPC) antes das regras abaixo;
 *  FRACAO_METADE      parte do nível com meia proficiência (pau para toda obra, Atleta Notável);
 *  PROF_ESPECIALISTA  vezes o bônus de proficiência somadas ao nível com especialização.
 * Dado num nível N (N pode ser fracionário; acima de 20 só especialistas chegam):
 *  média        MEDIA_NIVEL_1 a MEDIA_NIVEL_20, com t = (N − 1) / 19 elevado a CURVA_MEDIA; acima do 20 sobe
 *               MEDIA_ACIMA_20 por nível;
 *  largura      ESPALHAMENTO_NIVEL_1 a ESPALHAMENTO_NIVEL_20 em linha reta (desvio da curva em sino, em faces);
 *  chance de 20 CRITICO_NIVEL_1 até CRITICO_FINAL no nível CRITICO_ATE_NIVEL, em linha reta, e fica;
 *  chance de 1  FALHA_NIVEL_1 a FALHA_NIVEL_20, caindo pela mesma razão a cada nível, e fica;
 *  PISO         chance mínima de cada face de 2 a 19, em todos os níveis.
 * Sem proficiência: SEM_PROF_MEDIA, SEM_PROF_ESPALHAMENTO, SEM_PROF_CRITICO e SEM_PROF_FALHA. Entre o nível 0 e o
 * 1 (pau para toda obra no nível 1) os valores ficam entre os dois dados.
 * Chances em %. Padrões: sem proficiência como a proficiência 0 das versões anteriores; nível 1 como a
 * proficiência +2 (9,98); nível 20 com média 17.
 */
export const FIRST_DIE_SPECS = Object.freeze({
  NIVEL_EXTRA:           { value: 0,     min: -20, max: 20,  step: 0.5 },
  FRACAO_METADE:         { value: 0.5,   min: 0,   max: 1,   step: 0.05 },
  PROF_ESPECIALISTA:     { value: 1,     min: 0,   max: 3,   step: 0.5 },
  MEDIA_NIVEL_1:         { value: 9.98,  min: 1,   max: 20,  step: 0.01 },
  MEDIA_NIVEL_20:        { value: 17,    min: 1,   max: 20,  step: 0.01 },
  CURVA_MEDIA:           { value: 1,     min: 0.2, max: 5,   step: 0.05 },
  MEDIA_ACIMA_20:        { value: 0.1,   min: 0,   max: 2,   step: 0.01 },
  ESPALHAMENTO_NIVEL_1:  { value: 2.1,   min: 0.3, max: 10,  step: 0.1 },
  ESPALHAMENTO_NIVEL_20: { value: 2.1,   min: 0.3, max: 10,  step: 0.1 },
  PISO:                  { value: 0.725, min: 0,   max: 5.5, step: 0.005 },
  CRITICO_NIVEL_1:       { value: 1.5,   min: 0,   max: 100, step: 0.01 },
  CRITICO_FINAL:         { value: 1.87,  min: 0,   max: 100, step: 0.01 },
  CRITICO_ATE_NIVEL:     { value: 5,     min: 1,   max: 20,  step: 1 },
  FALHA_NIVEL_1:         { value: 2.29,  min: 0,   max: 100, step: 0.01 },
  FALHA_NIVEL_20:        { value: 0.1,   min: 0,   max: 100, step: 0.01 },
  SEM_PROF_MEDIA:        { value: 7.48,  min: 1,   max: 20,  step: 0.01 },
  SEM_PROF_ESPALHAMENTO: { value: 2.1,   min: 0.3, max: 10,  step: 0.1 },
  SEM_PROF_CRITICO:      { value: 0.37,  min: 0,   max: 100, step: 0.01 },
  SEM_PROF_FALHA:        { value: 6.46,  min: 0,   max: 100, step: 0.01 }
});

/** Grupos das variáveis do primeiro dado, na ordem da janela. */
export const FIRST_DIE_GROUPS = Object.freeze([
  ["nivel", ["NIVEL_EXTRA", "FRACAO_METADE", "PROF_ESPECIALISTA"]],
  ["media", ["MEDIA_NIVEL_1", "MEDIA_NIVEL_20", "CURVA_MEDIA", "MEDIA_ACIMA_20"]],
  ["forma", ["ESPALHAMENTO_NIVEL_1", "ESPALHAMENTO_NIVEL_20", "PISO"]],
  ["extremos", ["CRITICO_NIVEL_1", "CRITICO_FINAL", "CRITICO_ATE_NIVEL", "FALHA_NIVEL_1", "FALHA_NIVEL_20"]],
  ["semProf", ["SEM_PROF_MEDIA", "SEM_PROF_ESPALHAMENTO", "SEM_PROF_CRITICO", "SEM_PROF_FALHA"]]
]);

/**
 * Dado escondido: três resultados, como as faces 20, 2–19 e 1 de um d20. Só o atributo entra.
 * No CENTRO o neutro vale NEUTRO_CENTRO e yin e yang dividem o resto. A cada ponto longe do centro o neutro
 * cai um pouco, até NEUTRO_LONGE a 10 de atr (valor 30 acima, −10 abaixo); o que ele perde vai para o yang
 * acima do centro e para o yin abaixo. O lado contrário cai no ritmo QUEDA. Padrões: valor 10 → 5% / 90% / 5%;
 * valor 30 → 70% de neutro, quase todo o resto yang; valor 1 → 80% de neutro, quase todo o resto yin.
 */
export const HIDDEN_DIE_SPECS = Object.freeze({
  CENTRO:        { value: 1,    min: -20,    max: 40,     step: 0.5 },
  NEUTRO_CENTRO: { value: 0.90, min: 0.0001, max: 0.9999, step: 0.0001, percent: true },
  NEUTRO_LONGE:  { value: 0.70, min: 0.0001, max: 0.9999, step: 0.0001, percent: true },
  QUEDA:         { value: 0.2,  min: 0,      max: 5,      step: 0.01 }
});

/**
 * Conversão do valor de atributo do D&D para a escala do dado escondido:
 * atr = ATR_REF + (valor do atributo + VALOR_EXTRA − VALOR_REF) / VALOR_POR_ATR, na escala do r.d20$ (valor 10 →
 * atr 1). VALOR_POR_ATR alarga as curvas do dado escondido: com mais pontos por atr, elas mudam mais devagar.
 */
export const MAPPING_SPECS = Object.freeze({
  VALOR_EXTRA:   { value: 0,  min: -30, max: 30, step: 0.5 },
  VALOR_REF:     { value: 10, min: 0,   max: 30, step: 1 },
  ATR_REF:       { value: 1,  min: -10, max: 20, step: 0.5 },
  VALOR_POR_ATR: { value: 2,  min: 0.1, max: 10, step: 0.1 }
});

/** Grupos das variáveis do dado escondido, na ordem da janela: [configuração, specs, chaves]. */
export const HIDDEN_DIE_GROUPS = Object.freeze([
  ["atributo", "mapping", ["VALOR_EXTRA", "VALOR_POR_ATR", "VALOR_REF", "ATR_REF"]],
  ["chances", "hiddenDie", ["CENTRO", "NEUTRO_CENTRO", "NEUTRO_LONGE", "QUEDA"]]
]);

/** Valores padrão de uma tabela de constantes, no formato salvo nas configurações. */
export const specDefaults = (specs) => Object.fromEntries(Object.entries(specs).map(([k, s]) => [k, s.value]));

/**
 * Limita cada constante ao intervalo da sua especificação; ausentes ou inválidas voltam ao padrão.
 * @param {object} specs   Uma das tabelas *_SPECS.
 * @param {object} [input] Valores salvos.
 * @returns {Record<string, number>}
 */
export function sanitizeSpecs(specs, input = {}) {
  const out = {};
  for (const [key, spec] of Object.entries(specs)) {
    const raw = input?.[key];
    const n = raw === null || raw === undefined || raw === "" ? NaN : Number(raw);
    out[key] = Number.isFinite(n) ? Math.min(Math.max(n, spec.min), spec.max) : spec.value;
  }
  return out;
}
