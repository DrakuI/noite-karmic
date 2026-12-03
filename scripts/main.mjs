/**
 * Noite Karmic: ponto de entrada.
 *
 * Ordem no `init`: configurações (com a migração do id anterior, legacy.mjs, e os atalhos das páginas do autor,
 * apoio.mjs), condições Vantagem e Desvantagem (e o clique na linha delas no HUD do token), patches do dado
 * (libWrapper), ganchos de preparação das rolagens (com a tecla de vantagem) e da janela de rolagem (seletor de
 * vantagens), ganchos de chat, dos efeitos dos resultados (som e macro) e da ficha de ator, e a API. O dnd5e já
 * definiu `CONFIG.Dice` e `CONFIG.DND5E` no `init` dele, que roda antes do dos módulos.
 */

import { MODULE_ID } from "./constants.mjs";
import { registerSettings } from "./settings.mjs";
import { aliasLegacyMessages, migrateClientSettings, migrateWorldSettings } from "./legacy.mjs";
import { atalhosNasConfiguracoes } from "./apoio.mjs";
import { registerDicePatches } from "./dnd5e/dice.mjs";
import { registerRollConfigHooks } from "./dnd5e/roll-config.mjs";
import { registerBoonHooks } from "./dnd5e/boons.mjs";
import { registerBoonStatuses } from "./dnd5e/statuses.mjs";
import { registerStatusPaletteForwarding } from "./dnd5e/status-palette.mjs";
import { registerChatHooks } from "./chat/render.mjs";
import { registerEffectHooks } from "./effects/scheduler.mjs";
import { registerEffectSheetControls } from "./effects/sheet.mjs";
import { RollTypesApp } from "./apps/roll-types-app.mjs";
import { EffectsApp } from "./apps/effects-app.mjs";
import { FirstDieApp } from "./apps/first-die-app.mjs";
import { HiddenDieApp } from "./apps/hidden-die-app.mjs";
import { SimulatorApp } from "./apps/simulator-app.mjs";
import { buildApi } from "./api.mjs";

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") {
    console.warn(`${MODULE_ID} | system ${game.system.id} is not supported; the module stays inactive.`);
    return;
  }
  registerSettings({ RollTypesApp, EffectsApp, FirstDieApp, HiddenDieApp, SimulatorApp });
  migrateClientSettings();
  Hooks.once("setup", aliasLegacyMessages);
  Hooks.once("ready", migrateWorldSettings);
  Hooks.on("renderSettingsConfig", atalhosNasConfiguracoes);
  registerBoonStatuses();
  registerStatusPaletteForwarding();

  if (!globalThis.libWrapper) {
    Hooks.once("ready", () => ui.notifications.error("NOITE_KARMIC.Errors.LibWrapper", { localize: true, permanent: true }));
    return;
  }
  if (!CONFIG.Dice.D20Roll || !CONFIG.Dice.D20Die) {
    Hooks.once("ready", () => ui.notifications.error("NOITE_KARMIC.Errors.Dnd5e", { localize: true, permanent: true }));
    return;
  }

  registerDicePatches();
  registerRollConfigHooks();
  registerBoonHooks();
  registerChatHooks();
  registerEffectHooks();
  registerEffectSheetControls(EffectsApp);
  game.modules.get(MODULE_ID).api = buildApi();
});
