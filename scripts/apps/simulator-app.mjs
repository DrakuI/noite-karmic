/**
 * Simulador de chances: com o valor do atributo, o nível, o tipo de proficiência, as vantagens e as
 * desvantagens, mostra a distribuição do primeiro dado (pelo nível, com as variáveis do primeiro dado), as
 * chances do dado escondido (atributo), a chance contra CD com a vantagem e o resultado relativo.
 * Com a vantagem em d6, vantagens e desvantagens vão de 0 ao máximo configurado, se anulam uma a uma, e a diferença
 * rola em d6 e vale o maior. Sem ela, vale a regra do dnd5e: uma de cada lado no máximo, e o maior ou o menor de dois
 * d20. Os resultados se refazem enquanto os números são digitados.
 */

import { MODULE_ID } from "../constants.mjs";
import {
  PROFICIENCY_KINDS, boonMean, chanceAtLeast, firstDieDistribution, keptDistribution, levelDistribution, levelIndex,
  netBoons, proficiencyBonus, secondDieChances, summarize
} from "../engine/index.mjs";
import { boonDice, getBoonLimit, getFirstDie, getHiddenDieConstants } from "../settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const RESULTS_TEMPLATE = `modules/${MODULE_ID}/templates/simulator-results.hbs`;
const DC_TABLE = Object.freeze([5, 10, 15, 20]);
const LEVEL_ORDER = Object.freeze(["-3", "-2", "-1", "0", "1", "2", "3"]);
const DEFAULT_STATE = Object.freeze({ score: 10, nivel: 1, tipo: "proficiente", adv: 0, dis: 0 });

const num = (x, fallback) => (x !== "" && x !== null && Number.isFinite(Number(x)) ? Number(x) : fallback);
const escapeHTML = (text) => String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);

/** Máximo de vantagens e de desvantagens no simulador. */
const boonLimit = () => (boonDice() ? getBoonLimit() : 1);

function sanitizeState(input = {}, previous = DEFAULT_STATE) {
  const limit = boonLimit();
  const count = (x, fallback) => Math.min(Math.max(Math.trunc(num(x, fallback)), 0), limit);
  const nivel = input.nivel ?? previous.nivel ?? DEFAULT_STATE.nivel;
  const tipo = input.tipo ?? previous.tipo ?? DEFAULT_STATE.tipo;
  return {
    score: num(input.score, previous.score ?? DEFAULT_STATE.score),
    nivel: Math.min(Math.max(Math.trunc(num(nivel, DEFAULT_STATE.nivel)), 1), 20),
    tipo: PROFICIENCY_KINDS.includes(tipo) ? tipo : DEFAULT_STATE.tipo,
    adv: count(input.adv, previous.adv ?? 0),
    dis: count(input.dis, previous.dis ?? 0)
  };
}

const sameState = (a, b) => ["score", "nivel", "tipo", "adv", "dis"].every((k) => a[k] === b[k]);

/** Nível que entra no primeiro dado para o nível e o tipo de proficiência do simulador. */
const stateIndex = (state, P) => levelIndex({ level: state.nivel, pb: proficiencyBonus(state.nivel), kind: state.tipo, rules: P });

/** Texto da vantagem: quantos d6 e a média deles, ou qual dos dois d20 fica. */
function boonSummary(net, dice, dec) {
  if (!net) return game.i18n.localize("NOITE_KARMIC.Simulator.BoonNone");
  const side = net > 0 ? "Up" : "Down";
  if (!dice) return game.i18n.localize(`NOITE_KARMIC.Simulator.Boon${side}D20`);
  return game.i18n.format(`NOITE_KARMIC.Simulator.Boon${side}`, { count: Math.abs(net), mean: dec(boonMean(Math.abs(net))) });
}

/**
 * Contexto do simulador para um estado.
 * @param {{ score: number, nivel: number, tipo: string, adv?: number, dis?: number }} state  Valor do atributo,
 *   nível (1 a 20), tipo de proficiência (nenhuma, metade, proficiente, especialista), vantagens e desvantagens.
 */
export function simulate(state) {
  state = sanitizeState(state, DEFAULT_STATE);
  const P = getFirstDie();
  const indice = stateIndex(state, P);
  const dice = boonDice();
  const net = netBoons(state.adv, state.dis);
  // Em d6 a vantagem soma ao total e não mexe no d20; na regra do dnd5e ela escolhe entre dois d20.
  const first = firstDieDistribution(indice, P).pmf;
  const pmf = dice ? first : keptDistribution(first, net);
  const chances = secondDieChances({ score: state.score }, getHiddenDieConstants());
  const levels = levelDistribution(pmf, chances);

  const pct = (x) => new Intl.NumberFormat(game.i18n.lang, { style: "percent", maximumFractionDigits: 2 }).format(x);
  const dec = (x) => new Intl.NumberFormat(game.i18n.lang, { maximumFractionDigits: 2 }).format(x);

  let top = 0;
  for (let f = 1; f <= 20; f++) top = Math.max(top, pmf[f]);
  const atLeast = new Float64Array(22);
  for (let f = 20; f >= 1; f--) atLeast[f] = atLeast[f + 1] + pmf[f];

  const bars = [];
  for (let f = 1; f <= 20; f++) {
    bars.push({
      face: f,
      height: top > 0 ? ((100 * pmf[f]) / top).toFixed(2) : "0",
      cls: f === 20 ? "high" : f === 1 ? "low" : "mid",
      tooltip: game.i18n.format("NOITE_KARMIC.Simulator.BarTooltip", { face: f, chance: pct(pmf[f]), atLeast: pct(atLeast[f]) })
    });
  }

  return {
    state,
    head: state.tipo === "nenhuma"
      ? game.i18n.localize("NOITE_KARMIC.FirstDie.HeadNone")
      : game.i18n.format("NOITE_KARMIC.FirstDie.Head", { indice: dec(indice) }),
    kinds: Object.fromEntries(PROFICIENCY_KINDS.map((k) => [k, `NOITE_KARMIC.Kind.${k}`])),
    boons: boonSummary(net, dice, dec),
    boonsHint: dice ? "NOITE_KARMIC.Simulator.BoonsHint" : "",
    bars,
    first: [
      { label: "NOITE_KARMIC.Simulator.Mean", value: dec(summarize(pmf).mean) },
      { label: "NOITE_KARMIC.Simulator.Crit", value: pct(pmf[20]), cls: "high" },
      { label: "NOITE_KARMIC.Simulator.Fumble", value: pct(pmf[1]), cls: "low" }
    ],
    hidden: [
      { label: "NOITE_KARMIC.Second.yang", value: pct(chances.yang), cls: "yang" },
      { label: "NOITE_KARMIC.Second.neutral", value: pct(chances.neutro), cls: "neutral" },
      { label: "NOITE_KARMIC.Second.yin", value: pct(chances.yin), cls: "yin" }
    ],
    dcs: chanceAtLeast(pmf, DC_TABLE, 0, dice ? net : 0).map(({ target, chance }) => ({
      target, value: pct(chance), cls: chance >= 0.65 ? "good" : chance >= 0.35 ? "fair" : "poor"
    })),
    levels: LEVEL_ORDER.map((key) => ({
      label: `NOITE_KARMIC.Level.${key}`,
      value: pct(levels[key]),
      cls: Math.abs(Number(key)) >= 2 ? "effect" : Number(key) > 0 ? "yang" : Number(key) < 0 ? "yin" : "neutral"
    }))
  };
}

export class SimulatorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-simulator`,
    tag: "form",
    classes: ["noite-karmic-app", "noite-karmic-simulator"],
    window: { title: "NOITE_KARMIC.Simulator.Title", icon: "fa-solid fa-chart-column", resizable: true },
    position: { width: 640, height: "auto" },
    form: { handler: SimulatorApp.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: { toChat: SimulatorApp.#onToChat }
  };

  static PARTS = {
    inputs: { template: `modules/${MODULE_ID}/templates/simulator-inputs.hbs` },
    results: { template: RESULTS_TEMPLATE }
  };

  /** Último estado usado, compartilhado entre aberturas do simulador nesta sessão. */
  static lastState = { ...DEFAULT_STATE };

  /** Valores do formulário. `state` já é usado pelo ApplicationV2 para o estado de renderização. */
  #values;

  /** Atualização adiada enquanto um número é digitado. */
  #onInput = foundry.utils.debounce(() => this.#apply(new foundry.applications.ux.FormDataExtended(this.element).object), 150);

  constructor(options = {}) {
    super(options);
    this.#values = sanitizeState(options.state ?? {}, SimulatorApp.lastState);
  }

  /** Valores atuais do simulador. */
  get values() {
    return { ...this.#values };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return { ...context, ...simulate(this.#values), maxBoons: boonLimit() };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === "number") this.#onInput();
    });
  }

  /** Aplica valores do formulário; só os resultados são refeitos, sem mexer no campo em edição. */
  async #apply(object) {
    if (!this.rendered) return;
    const next = sanitizeState(object, this.#values);
    if (sameState(next, this.#values)) return;
    this.#values = next;
    SimulatorApp.lastState = { ...next };
    await this.render({ parts: ["results"] });
  }

  static async #onChange(event, form, formData) {
    await this.#apply(formData.object);
  }

  /** Publica o resultado atual no chat. */
  static async #onToChat() {
    const body = await foundry.applications.handlebars.renderTemplate(RESULTS_TEMPLATE, simulate(this.#values));
    const title = game.i18n.format("NOITE_KARMIC.Simulator.ChatTitle", {
      score: this.#values.score,
      nivel: this.#values.nivel,
      tipo: game.i18n.localize(`NOITE_KARMIC.Kind.${this.#values.tipo}`),
      adv: this.#values.adv,
      dis: this.#values.dis
    });
    await ChatMessage.create({
      content: `<div class="noite-karmic-sim-chat"><h3>${escapeHTML(title)}</h3>${body}</div>`,
      speaker: ChatMessage.getSpeaker()
    });
  }
}
