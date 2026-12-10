/**
 * API pública em `game.modules.get("noite-karmic").api`, para macros e outros módulos.
 */

import * as engine from "./engine/index.mjs";
import { getFirstDie, getHiddenDieConstants } from "./settings.mjs";
import { classifyRoll, prepareRollConfig, usesBoonDice } from "./dnd5e/roll-config.mjs";
import { actorAllowed, actorFromSubject } from "./dnd5e/actor-data.mjs";
import { readRollResult, rollLadder } from "./dnd5e/result.mjs";
import { playEffectSound } from "./effects/audio.mjs";
import { effectSetup } from "./effects/config.mjs";
import { runEffectMacro } from "./effects/macros.mjs";
import { RollTypesApp } from "./apps/roll-types-app.mjs";
import { EffectsApp } from "./apps/effects-app.mjs";
import { FirstDieApp } from "./apps/first-die-app.mjs";
import { HiddenDieApp } from "./apps/hidden-die-app.mjs";
import { SimulatorApp, simulate } from "./apps/simulator-app.mjs";

export function buildApi() {
  return Object.freeze({
    /** Funções puras dos dois dados. */
    engine,

    /** Variáveis em uso: primeiro dado e dado escondido. */
    constants: () => ({ firstDie: getFirstDie(), hiddenDie: getHiddenDieConstants() }),

    /**
     * Distribuição do primeiro dado e chances do dado escondido. O primeiro dado vem do nível que entra nele
     * (`indice`), ou do nível de quem rola e do tipo de proficiência (nenhuma, metade, proficiente, especialista),
     * com as variáveis em uso; o dado escondido, do valor do atributo.
     * @param {{ score?: number, indice?: number, nivel?: number, tipo?: string }} params
     */
    distribution({ score = 10, indice, nivel = 1, tipo = "proficiente" } = {}) {
      const P = getFirstDie();
      const given = (x) => x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x));
      const linha = given(indice)
        ? Number(indice)
        : engine.levelIndex({ level: Number(nivel), pb: engine.proficiencyBonus(Number(nivel)), kind: tipo, rules: P });
      return {
        indice: linha,
        first: engine.firstDieDistribution(linha, P),
        hidden: engine.secondDieChances({ score }, getHiddenDieConstants())
      };
    },

    /** Resultado relativo (nível, dado escondido, escada) de uma rolagem avaliada; null se não foi moldada. */
    resultOf(roll) {
      const result = readRollResult(roll);
      return result ? { ...result, ladder: rollLadder(roll, result) } : null;
    },

    prepareRollConfig,
    simulate,

    /**
     * As vantagens e desvantagens desta rolagem vão virar d6? Para módulos que nomeiam fontes na rolagem
     * (`options.noiteFontes` em cada rolagem de `config.rolls`) em vez de ligar a vantagem do dnd5e: com
     * verdadeiro, cada nome conta como uma fonte; com falso, a rolagem é a do dnd5e e só a vantagem dele vale.
     * @param {object} config  Configuração do processo de rolagem do dnd5e (a dos ganchos `dnd5e.preRoll…`).
     * @returns {boolean}
     */
    usaVantagensEmD6(config) {
      if (!config || !usesBoonDice(classifyRoll(config.hookNames))) return false;
      return actorAllowed(actorFromSubject(config.subject));
    },

    /**
     * Abre o simulador; `state` aceita score (valor do atributo), nivel (1 a 20), tipo (nenhuma, metade,
     * proficiente, especialista), adv (vantagens) e dis (desvantagens).
     */
    simulador(state = {}) {
      return new SimulatorApp({ state }).render({ force: true });
    },

    /** Abre as variáveis do primeiro dado (GM). */
    primeiroDado() {
      return new FirstDieApp().render({ force: true });
    },

    /** Abre as variáveis do dado escondido (GM). */
    dadoEscondido() {
      return new HiddenDieApp().render({ force: true });
    },

    /** Abre o menu de rolagens (GM): modo de dado por tipo de rolagem e escopo de atores. */
    rolagens() {
      return new RollTypesApp().render({ force: true });
    },

    /** Abre o menu dos efeitos dos resultados: do módulo, ou de um ator. */
    efeitos(actor = null) {
      return actor ? EffectsApp.openFor(actor) : new EffectsApp().render({ force: true });
    },

    /** Toca neste cliente o som de um efeito (3, 2, −2 ou −3), o do ator se ele tiver um. */
    tocarEfeito(level, actor = null) {
      return playEffectSound(effectSetup(level, actor).sound);
    },

    /** Roda a macro de um efeito (3, 2, −2 ou −3), a do ator se ele tiver uma, como numa rolagem. */
    rodarEfeito(level, actor = null) {
      const setup = effectSetup(level, actor);
      return setup.macro ? runEffectMacro(setup.macro, level, { actor, fromModule: !setup.ownMacro }) : null;
    }
  });
}
