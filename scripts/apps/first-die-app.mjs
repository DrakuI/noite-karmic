/**
 * Variáveis do primeiro dado (FIRST_DIE_SPECS), com a prévia: o dado num nível e tipo de proficiência
 * escolhidos.
 */

import { MODULE_ID, FIRST_DIE_SPECS, FIRST_DIE_GROUPS } from "../constants.mjs";
import {
  PROFICIENCY_KINDS, firstDieDistribution, levelIndex, meanBounds, proficiencyBonus, summarize
} from "../engine/index.mjs";
import { DieConfigApp, drawBars, drawCells, formatDecimal, formatPercent } from "./config-app.mjs";

export class FirstDieApp extends DieConfigApp {
  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-first-die`,
    classes: ["noite-karmic-first-die"],
    window: { title: "NOITE_KARMIC.FirstDie.Title", icon: "fa-solid fa-dice-d20" }
  };

  static PARTS = {
    fields: { template: `modules/${MODULE_ID}/templates/config.hbs`, scrollable: [""] },
    preview: { template: `modules/${MODULE_ID}/templates/first-die-preview.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  static GROUPS = FIRST_DIE_GROUPS.map(([id, keys]) => ({ id, setting: "firstDie", specs: FIRST_DIE_SPECS, keys }));

  static LANG = "FirstDie";

  /** Nível e tipo de proficiência da prévia. */
  #preview = { nivel: 5, tipo: "proficiente" };

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      preview: this.#preview,
      kinds: Object.fromEntries(PROFICIENCY_KINDS.map((k) => [k, `NOITE_KARMIC.Kind.${k}`])),
      faces: Array.from({ length: 20 }, (_, i) => ({ face: i + 1, cls: i === 19 ? "high" : i === 0 ? "low" : "" }))
    };
  }

  /** Lê o nível e o tipo de proficiência da prévia. */
  #readPreview() {
    const nivel = Math.trunc(Number(this.element.querySelector('[data-preview="nivel"]')?.value));
    const tipo = this.element.querySelector('[data-preview="tipo"]')?.value;
    if (Number.isFinite(nivel)) this.#preview.nivel = Math.min(Math.max(nivel, 1), 20);
    if (PROFICIENCY_KINDS.includes(tipo)) this.#preview.tipo = tipo;
    return this.#preview;
  }

  /** @override */
  _refreshPreview(values) {
    const side = this.element.querySelector(".noite-karmic-die-preview");
    if (!side) return;
    const P = values.firstDie;
    const { nivel, tipo } = this.#readPreview();
    const indice = levelIndex({ level: nivel, pb: proficiencyBonus(nivel), kind: tipo, rules: P });
    const { pmf, row, ajustada } = firstDieDistribution(indice, P);

    side.querySelector(".noite-karmic-preview-head").textContent = tipo === "nenhuma"
      ? game.i18n.localize("NOITE_KARMIC.FirstDie.HeadNone")
      : game.i18n.format("NOITE_KARMIC.FirstDie.Head", { indice: formatDecimal(indice) });

    let top = 0;
    for (let f = 1; f <= 20; f++) top = Math.max(top, pmf[f]);
    drawBars(side.querySelector(".noite-karmic-face-chart"), Array.from({ length: 20 }, (_, i) => ({
      height: top > 0 ? (100 * pmf[i + 1]) / top : 0,
      cls: i === 19 ? "high" : i === 0 ? "low" : "mid",
      tooltip: `${i + 1}: ${formatPercent(pmf[i + 1])}`
    })));
    drawCells(side.querySelector(".noite-karmic-cells"), [
      ["NOITE_KARMIC.Simulator.Mean", formatDecimal(summarize(pmf).mean), ""],
      ["NOITE_KARMIC.Simulator.Crit", formatPercent(pmf[20]), "high"],
      ["NOITE_KARMIC.Simulator.Fumble", formatPercent(pmf[1]), "low"]
    ]);
    const warn = side.querySelector(".noite-karmic-preview-warn");
    if (ajustada) {
      const { min, max } = meanBounds(row, P);
      warn.textContent = game.i18n.format("NOITE_KARMIC.FirstDie.OutOfRange", {
        pedida: formatDecimal(row.media), media: formatDecimal(summarize(pmf).mean), min: formatDecimal(min), max: formatDecimal(max)
      });
    } else warn.textContent = "";
  }
}
