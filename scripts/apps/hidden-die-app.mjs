/**
 * Variáveis do dado escondido: a conversão do valor de atributo (MAPPING_SPECS, com o VALOR_EXTRA) e as chances
 * de yin, neutro e yang (HIDDEN_DIE_SPECS), com a prévia: as chances num valor escolhido e as três chances em
 * cada valor de 1 a 30.
 */

import { MODULE_ID, HIDDEN_DIE_GROUPS, HIDDEN_DIE_SPECS, MAPPING_SPECS } from "../constants.mjs";
import { scoreToAtr, secondDieChances } from "../engine/index.mjs";
import { DieConfigApp, drawCells, formatDecimal, formatPercent } from "./config-app.mjs";

const SPECS = Object.freeze({ mapping: MAPPING_SPECS, hiddenDie: HIDDEN_DIE_SPECS });
const SCORES = Object.freeze(Array.from({ length: 30 }, (_, i) => i + 1));

export class HiddenDieApp extends DieConfigApp {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-hidden-die`,
    classes: ["noite-karmic-hidden-die"],
    window: { title: "NOITE_KARMIC.HiddenDie.Title", icon: "fa-solid fa-yin-yang" },
    position: { width: 860, height: 640 }
  };

  static PARTS = {
    fields: { template: `modules/${MODULE_ID}/templates/config.hbs`, scrollable: [""] },
    preview: { template: `modules/${MODULE_ID}/templates/hidden-die-preview.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  static GROUPS = HIDDEN_DIE_GROUPS.map(([id, setting, keys]) => ({ id, setting, specs: SPECS[setting], keys }));

  static LANG = "HiddenDie";

  /** Valor de atributo da prévia. */
  #score = 14;

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      preview: { score: this.#score },
      scores: SCORES.map((v) => ({ label: v === 1 || v % 5 === 0 ? String(v) : "" }))
    };
  }

  /** @override */
  _refreshPreview(values) {
    const side = this.element.querySelector(".noite-karmic-die-preview");
    if (!side) return;
    const score = Number(side.querySelector('[data-preview="score"]')?.value);
    if (Number.isFinite(score)) this.#score = score;
    const chancesAt = (v) => secondDieChances({ atr: scoreToAtr(v, values.mapping) }, values.hiddenDie);

    const atr = scoreToAtr(this.#score, values.mapping);
    const chances = chancesAt(this.#score);
    side.querySelector(".noite-karmic-preview-head").textContent = game.i18n.format("NOITE_KARMIC.HiddenDie.Head", { atr: formatDecimal(atr) });
    drawCells(side.querySelector(".noite-karmic-cells"), [
      ["NOITE_KARMIC.Second.yang", formatPercent(chances.yang), "yang"],
      ["NOITE_KARMIC.Second.neutral", formatPercent(chances.neutro), "neutral"],
      ["NOITE_KARMIC.Second.yin", formatPercent(chances.yin), "yin"]
    ]);

    // Uma coluna por valor: yang em cima, neutro no meio, yin embaixo.
    const chart = side.querySelector(".noite-karmic-stack-chart");
    chart.replaceChildren(...SCORES.map((v) => {
      const c = chancesAt(v);
      const column = document.createElement("div");
      column.className = `noite-karmic-stack${v === Math.round(this.#score) ? " focus" : ""}`;
      column.dataset.tooltipText = game.i18n.format("NOITE_KARMIC.HiddenDie.Bar", {
        valor: v, yang: formatPercent(c.yang), neutro: formatPercent(c.neutro), yin: formatPercent(c.yin)
      });
      for (const [key, cls] of [["yang", "yang"], ["neutro", "neutral"], ["yin", "yin"]]) {
        const part = document.createElement("span");
        part.className = cls;
        part.style.height = `${(100 * c[key]).toFixed(3)}%`;
        column.append(part);
      }
      return column;
    }));
  }
}
