/**
 * API pública em `game.modules.get("noite-karmic").api`, para macros e outros módulos.
 */

import * as engine from "./engine/index.mjs";
import { getFirstDie, getHiddenDieConstants, getMapping } from "./settings.mjs";
import { classifyRoll, prepareRollConfig, usesBoonDice } from "./dnd5e/roll-config.mjs";
import { actorAllowed, actorFromSubject } from "./dnd5e/actor-data.mjs";
import { readRollResult, rollLadder } from "./dnd5e/result.mjs";
import { attackBoons, waiveBoons } from "./dnd5e/boons.mjs";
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

    /** Variáveis em uso: primeiro dado, dado escondido e conversão do atributo. */
    constants: () => ({ firstDie: getFirstDie(), hiddenDie: getHiddenDieConstants(), mapping: getMapping() }),

    /**
     * Distribuição do primeiro dado e chances do dado escondido (atributo). O primeiro dado vem do nível que
     * entra nele (`indice`), ou do nível de quem rola e do tipo de proficiência (nenhuma, metade, proficiente,
     * especialista), com as variáveis em uso; `mst` (maestria das versões anteriores) vira o primeiro nível da
     * faixa daquela proficiência.
     * @param {{ atr?: number, indice?: number, nivel?: number, tipo?: string, mst?: number }} params
     */
    distribution({ atr = 0, indice, nivel, tipo = "proficiente", mst } = {}) {
      const P = getFirstDie();
      const given = (x) => x !== null && x !== undefined && x !== "" && Number.isFinite(Number(x));
      const linha = given(indice)
        ? Number(indice)
        : given(nivel)
          ? engine.levelIndex({ level: Number(nivel), pb: engine.proficiencyBonus(Number(nivel)), kind: tipo, rules: P })
          : engine.legacyIndex(mst);
      return {
        indice: linha,
        first: engine.firstDieDistribution(linha, P),
        hidden: engine.secondDieChances({ atr }, getHiddenDieConstants())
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
     * Vantagens e desvantagens de um ataque do midi-qol contadas como na rolagem, para macros que rodam antes
     * dela (passe preAttackRollConfig): uma por fonte do rastreador do midi-qol, mais os contadores das
     * condições Vantagem e Desvantagem de quem ataca. Sem renúncias, tecla e fontes que só o AC5e acrescenta.
     * @param {object} workflow  Workflow do midi-qol.
     * @returns {{ vantagens: number, desvantagens: number, fontes: { vantagens: string[], desvantagens: string[] } }}
     */
    vantagensDoAtaque(workflow) {
      return attackBoons(workflow);
    },

    /**
     * Quem ataca abre mão de vantagens neste ataque do midi-qol (Ataque Brutal): as rolagens de ataque do
     * workflow contam `quantidade` vantagens a menos e listam "motivo −N" nas fontes. O mesmo motivo de novo
     * troca a quantidade; 0 apaga. Devolve o total renunciado no workflow.
     * @param {object} workflow
     * @param {number} quantidade
     * @param {string} motivo
     */
    renunciarVantagens(workflow, quantidade, motivo) {
      return waiveBoons(workflow, quantidade, motivo);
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

    /** Mesmo que `primeiroDado()`. */
    configurar() {
      return new FirstDieApp().render({ force: true });
    },

    /** Abre o menu de rolagens (GM): modo de dado por tipo de rolagem e escopo de atores. */
    rolagens() {
      return new RollTypesApp().render({ force: true });
    },

    /** Abre o menu dos efeitos dos resultados: do módulo, ou de um ator. */
    efeitos(actor = null) {
      return actor ? EffectsApp.openFor(actor) : new EffectsApp().render({ force: true });
    },

    /** Mesmo que `efeitos()`, pelo nome antigo. */
    sons() {
      return new EffectsApp().render({ force: true });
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
