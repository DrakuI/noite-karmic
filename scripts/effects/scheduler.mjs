/**
 * Efeitos dos resultados (Efeito Menor, Efeito Maior e os dois contra) no tempo do Dice So Nice: o som toca
 * `soundLead` ms antes de o d20 parar, em cada cliente, no tempo da própria animação e com o próprio volume;
 * a macro roda quando o d20 para, uma vez, no cliente de quem fez a rolagem (macros.mjs). Som e macro vêm do
 * ator da rolagem ou do módulo (config.mjs); caminho ou macro vazios: nada.
 *
 * Como uma rolagem chega à animação:
 *  - pela mensagem: o Dice So Nice anima a rolagem de uma mensagem criada ou atualizada e marca a mensagem
 *    com `_dice3danimating` no mesmo gancho; a leitura é adiada para depois dos ganchos;
 *  - sem mensagem: `showForRoll` sem id de mensagem, como o midi-qol mostra o dado antes de pôr a rolagem no
 *    cartão. Só o cliente que joga recebe `diceSoNiceRollStart` com a rolagem; ele avisa os outros pelo
 *    socket do módulo (só os usuários da jogada, nunca para dados fantasmas). A mensagem que chega depois com
 *    a mesma rolagem não conta de novo: cada rolagem leva um id próprio nas opções do d20.
 * A espera então procura, neste cliente, a jogada 3D que contém a rolagem: o Dice So Nice 6 guarda na jogada
 * em reprodução os dados com as opções de cada termo (onde está o id) e o id da mensagem. Ele simula a física
 * inteira antes de reproduzir e reproduz no relógio de parede, então o fim é conhecido assim que a reprodução
 * começa: origem + (iterationsNeeded − iteration) × framerate / speed. Sem como ler a jogada, vale a primeira
 * que começar depois da rolagem; sem os campos de tempo (outra versão), o fim é estimado pela mediana das
 * animações medidas neste cliente. Se a mensagem for revelada antes, som e macro vão na revelação.
 * Sem animação (Dice So Nice ausente ou desligado, rolagem que ele não anima), os dois vão quando a mensagem
 * chega. Dois sons quase juntos não se sobrepõem: o mais forte vale. As macros não se anulam: cada efeito
 * roda a sua. Rolagem às cegas não roda macro.
 */

import { EFFECT_SOUNDS, MODULE_ID } from "../constants.mjs";
import { readRollResult } from "../dnd5e/result.mjs";
import { getSoundLead } from "../settings.mjs";
import { playEffectSound, preloadEffectSounds } from "./audio.mjs";
import { actorFromInfo, effectSetup } from "./config.mjs";
import { SOCKET, onMacroRequest, runEffectMacro } from "./macros.mjs";

const DSN = "dice-so-nice";

/** Duração presumida da animação (do início do gancho à revelação) antes de medir alguma, em ms. */
const DEFAULT_ANIMATION_MS = 3000;
/** Espera máxima pelo início da jogada de uma mensagem (jogadas interativas dependem do jogador), em ms. */
const WAIT_MESSAGE_MS = 30000;
/** Espera máxima pelo início de uma jogada sem mensagem, em ms. */
const WAIT_ROLL_MS = 10000;
/** Dentro desta janela depois de um som, outro efeito só toca se for mais forte, e substitui o anterior. */
const STACK_WINDOW_MS = 1500;
/** Quantas durações recentes entram na mediana. */
const HISTORY = 12;
/** Limite das tabelas de acompanhamento. */
const MAX_TRACKED = 300;

/** Chaves das rolagens já avaliadas: id da rolagem, ou `${messageId}:${índice}` sem id. */
const handled = new Set();
/**
 * Efeitos à espera da jogada: { level, sound, macro, fromModule, actor, uids, messageId, since, deadline,
 * latched, soundTimer, macroTimer, soundDone, macroDone }. `macro` só existe no cliente de quem fez a rolagem;
 * `fromModule`: a macro é a do módulo (sem permissão, vai para o GM).
 */
const entries = new Set();
/** messageId → início do gancho da animação (Date.now), para medir a duração. */
const starts = new Map();
const durations = [];
let watching = false;
/** Último som de efeito tocado: { level, at, sound }. */
let current = null;

const wallNow = () => Date.now();

function cap(collection) {
  while (collection.size > MAX_TRACKED) collection.delete(collection.keys().next().value);
}

function remember(key) {
  handled.add(key);
  cap(handled);
}

function dsnSetting(key) {
  try {
    return game.settings.get(DSN, key);
  } catch (err) {
    return undefined;
  }
}

/** Dice So Nice presente e animando neste cliente. */
function dsnActive() {
  const dice3d = game.dice3d;
  if (!dice3d) return false;
  try {
    return dice3d.isEnabled?.() !== false;
  } catch (err) {
    return true;
  }
}

const immediateDisplay = () => dsnSetting("immediatelyDisplayChatMessages") === true;

/**
 * Motor da jogada 3D (o `throwEngine` do Dice So Nice 6, ou a própria caixa nas versões em que os campos
 * ficam nela), se tiver os campos usados; senão null.
 */
function throwEngine() {
  const box = game.dice3d?.box;
  const te = box?.throwEngine ?? box;
  if (!te || typeof te.rolling !== "boolean") return null;
  if (!Number.isFinite(Number(te.iterationsNeeded)) || !(Number(te.framerate) > 0)) return null;
  return { te, box };
}

/**
 * Instante (Date.now) em que termina a jogada em reprodução, ou null fora de uma reprodução.
 * `last_time` é o instante que corresponde à iteração atual (a reprodução recupera atrasos de quadro);
 * antes do primeiro quadro vale o início da reprodução (`running`), com a iteração em 0.
 */
function playbackEnd({ te, box }) {
  const started = Number(te.running);
  const needed = Number(te.iterationsNeeded);
  if (!te.rolling || !(started > 0) || !(needed > 0)) return null;
  const frameMs = (Number(te.framerate) * 1000) / Math.max(Number(te.speed) || 1, 1);
  const last = Number(box?.last_time);
  const origin = last >= started ? last : started;
  return origin + Math.max(needed - (Number(te.iteration) || 0), 0) * frameMs;
}

/**
 * A jogada em reprodução é a desta espera? Pela mensagem ou pelo id de alguma rolagem nos dados da jogada;
 * null quando a jogada não dá para ler.
 */
function playbackHas(te, entry) {
  if (!Array.isArray(te.throws)) return null;
  let readable = false;
  for (const group of te.throws) {
    if (entry.messageId && group?.messageId === entry.messageId) return true;
    for (const die of group?.dice ?? []) {
      if (!die?.options) continue;
      readable = true;
      const uid = die.options[MODULE_ID]?.uid;
      if (uid && entry.uids.has(uid)) return true;
    }
  }
  return readable ? false : null;
}

/** Duração prevista do gancho de início à revelação neste cliente, em ms. */
export function expectedAnimationMs() {
  if (!durations.length) return DEFAULT_ANIMATION_MS;
  const sorted = [...durations].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function stopSound(sound) {
  try {
    sound?.stop?.();
  } catch (err) {
    /* já encerrado */
  }
}

/** Toca o som de um efeito, sem empilhar efeitos quase simultâneos. */
function play(src, level) {
  if (!src) return;
  const now = wallNow();
  if (current && now - current.at < STACK_WINDOW_MS) {
    if (Math.abs(level) <= Math.abs(current.level)) return;
    stopSound(current.sound);
  }
  const record = { level, at: now, sound: null };
  current = record;
  playEffectSound(src).then((sound) => {
    record.sound = sound;
    if (current !== record) stopSound(sound);
  });
}

function runMacro(entry) {
  if (!entry.macro || entry.macroDone) return;
  entry.macroDone = true;
  runEffectMacro(entry.macro, entry.level, { actor: entry.actor, messageId: entry.messageId, fromModule: entry.fromModule });
}

function playSound(entry) {
  if (!entry.sound || entry.soundDone) return;
  entry.soundDone = true;
  play(entry.sound, entry.level);
}

function settle(entry) {
  if ((!entry.sound || entry.soundDone) && (!entry.macro || entry.macroDone)) entries.delete(entry);
}

function clearTimers(entry) {
  clearTimeout(entry.soundTimer);
  clearTimeout(entry.macroTimer);
}

/** Revelação: o que ainda falta toca e roda agora. */
function fire(entry) {
  if (!entries.has(entry)) return;
  clearTimers(entry);
  playSound(entry);
  runMacro(entry);
  entries.delete(entry);
}

/** Sem jogada até o prazo: o som se perde, a macro roda assim mesmo. */
function drop(entry) {
  clearTimers(entry);
  entry.soundDone = true;
  runMacro(entry);
  entries.delete(entry);
}

/** Prende o efeito ao instante em que o d20 para (`end`, Date.now). */
function latch(entry, end) {
  entry.latched = true;
  clearTimers(entry);
  const now = wallNow();
  if (entry.sound && !entry.soundDone) {
    entry.soundTimer = setTimeout(() => {
      playSound(entry);
      settle(entry);
    }, Math.max(end - getSoundLead() - now, 0));
  }
  if (entry.macro && !entry.macroDone) {
    entry.macroTimer = setTimeout(() => {
      runMacro(entry);
      settle(entry);
    }, Math.max(end - now, 0));
  }
  settle(entry);
}

/** Prende cada efeito à espera na jogada da sua rolagem; roda a cada quadro enquanto houver espera. */
function watch() {
  watching = false;
  const now = wallNow();
  const engine = throwEngine();
  const end = engine ? playbackEnd(engine) : null;
  let waiting = false;
  for (const entry of entries) {
    if (entry.latched) continue;
    if (now > entry.deadline) {
      drop(entry);
      continue;
    }
    const has = end === null ? false : playbackHas(engine.te, entry);
    if (has === true || (has === null && Number(engine.te.running) >= entry.since)) latch(entry, end);
    else waiting = true;
  }
  if (waiting) {
    watching = true;
    requestAnimationFrame(watch);
  }
}

/**
 * Agenda o som e a macro de um efeito para a jogada 3D da rolagem.
 * @param {object} effect
 * @param {number} effect.level
 * @param {string} [effect.sound]          Caminho do som neste cliente.
 * @param {string|null} [effect.macro]     Macro a rodar (só no cliente de quem fez a rolagem).
 * @param {boolean} [effect.fromModule]    A macro é a do módulo, não a própria do ator.
 * @param {Actor|null} [effect.actor]
 * @param {Iterable<string>} [effect.uids] Ids das rolagens.
 * @param {string|null} [effect.messageId]
 * @param {number} [effect.since]          Instante a partir do qual uma jogada sem como ler pode ser a desta.
 */
function expect({ level, sound = "", macro = null, fromModule = false, actor = null, uids = [], messageId = null, since = wallNow() }) {
  const entry = {
    level, sound, macro, fromModule, actor, messageId, since,
    uids: new Set(uids),
    deadline: since + (messageId ? WAIT_MESSAGE_MS : WAIT_ROLL_MS),
    soundTimer: null,
    macroTimer: null,
    soundDone: false,
    macroDone: false,
    latched: false
  };
  entries.add(entry);
  cap(entries);
  if (!throwEngine()) {
    latch(entry, since + expectedAnimationMs());
    return;
  }
  if (!watching) {
    watching = true;
    requestAnimationFrame(watch);
  }
}

/** Som e macro agora, sem animação. */
function immediate({ level, sound, macro, fromModule, actor, messageId }) {
  play(sound, level);
  if (macro) runEffectMacro(macro, level, { actor, messageId, fromModule });
}

/**
 * Efeito mais forte entre as rolagens moldadas ainda não avaliadas; todas passam a contar como avaliadas.
 * @param {Roll[]} rolls
 * @param {(index: number) => string} keyOf  Chave das rolagens sem id.
 * @returns {{ level: number, uids: string[], info: object }|null}  Nível (−3, −2, 2 ou 3), ids das rolagens
 *   com efeito e a preparação da rolagem do efeito.
 */
function newEffect(rolls, keyOf) {
  let best = null;
  const uids = [];
  rolls.forEach((roll, index) => {
    const result = readRollResult(roll);
    if (!result) return;
    const key = result.uid ?? keyOf(index);
    if (handled.has(key)) return;
    remember(key);
    const level = result.level;
    if (Math.abs(level) < 2) return;
    if (result.uid) uids.push(result.uid);
    if (best === null || Math.abs(level) > Math.abs(best.level) || (Math.abs(level) === Math.abs(best.level) && level > best.level)) {
      best = { level, info: result.info };
    }
  });
  return best === null ? null : { level: best.level, uids, info: best.info };
}

/** Ator do efeito: o gravado na rolagem, senão o falante da mensagem. */
function effectActor(info, message = null) {
  const own = actorFromInfo(info);
  if (own) return own;
  try {
    return message ? ChatMessage.getSpeakerActor(message.speaker) ?? null : null;
  } catch (err) {
    return null;
  }
}

function onMessage(message) {
  const since = wallNow();
  // O Dice So Nice decide a animação no mesmo gancho; lê depois de todos os ganchos.
  queueMicrotask(() => {
    if (!message?.isContentVisible) return;
    const effect = newEffect(message.rolls ?? [], (index) => `${message.id}:${index}`);
    if (!effect) return;
    const actor = effectActor(effect.info, message);
    const setup = effectSetup(effect.level, actor);
    // A macro age para a mesa; numa rolagem às cegas ela entregaria o resultado.
    const mine = message.author?.id === game.user.id && !message.blind;
    const job = {
      level: effect.level,
      sound: setup.sound,
      macro: mine ? setup.macro || null : null,
      fromModule: !setup.ownMacro,
      actor,
      messageId: message.id
    };
    if (!job.sound && !job.macro) return;
    if (dsnActive() && message._dice3danimating) expect({ ...job, uids: effect.uids, since });
    else immediate(job);
  });
}

const userIds = (users) => (Array.isArray(users) && users.length ? users.map((u) => u?.id ?? u).filter(Boolean) : null);

function onRollStart(messageId, context) {
  if (messageId) {
    if (!starts.has(messageId)) starts.set(messageId, wallNow());
    cap(starts);
    return;
  }
  const roll = context?.roll;
  const result = readRollResult(roll);
  if (!result?.uid || handled.has(result.uid)) return;
  remember(result.uid);
  if (Math.abs(result.level) < 2 || roll.ghost || roll.secret) return;
  const actor = effectActor(result.info);
  const setup = effectSetup(result.level, actor);
  // Som e macro saem das configurações do mundo e das flags do ator, iguais em todos os clientes.
  if (setup.sound) {
    try {
      game.socket?.emit(SOCKET, {
        type: "effect",
        uid: result.uid,
        level: result.level,
        actor: typeof actor?.uuid === "string" ? actor.uuid : null,
        users: userIds(context.users)
      });
    } catch (err) {
      console.warn(`${MODULE_ID} | effect notice not sent`, err);
    }
  }
  // Rolagem às cegas: quem joga não vê o dado, e o efeito não aparece para ele.
  if (context.blind || (!setup.sound && !setup.macro)) return;
  expect({ level: result.level, sound: setup.sound, macro: setup.macro || null, fromModule: !setup.ownMacro, actor, uids: [result.uid] });
}

function onRollComplete(messageId) {
  if (!messageId) return;
  const start = starts.get(messageId);
  starts.delete(messageId);
  if (immediateDisplay()) return;
  if (start !== undefined) {
    const duration = wallNow() - start;
    if (duration > 0 && duration < WAIT_ROLL_MS) {
      durations.push(duration);
      if (durations.length > HISTORY) durations.shift();
    }
  }
  for (const entry of entries) if (entry.messageId === messageId) fire(entry);
}

/** Aviso de outro cliente: uma jogada sem mensagem com efeito vai aparecer aqui também (só o som). */
function onEffectNotice(data) {
  if (!data.uid || handled.has(data.uid)) return;
  if (Array.isArray(data.users) && !data.users.includes(game.user.id)) return;
  // Sem animação neste cliente, o som fica para a mensagem.
  if (!dsnActive()) return;
  const level = Number(data.level);
  if (!Object.hasOwn(EFFECT_SOUNDS, String(level))) return;
  remember(data.uid);
  let actor = null;
  try {
    const doc = data.actor ? fromUuidSync(data.actor) : null;
    actor = doc?.documentName === "Actor" ? doc : null;
  } catch (err) {
    actor = null;
  }
  const sound = effectSetup(level, actor).sound;
  if (sound) expect({ level, sound, uids: [data.uid] });
}

function onSocket(data) {
  if (data?.type === "effect") onEffectNotice(data);
  else if (data?.type === "macro") onMacroRequest(data);
}

function onReady() {
  preloadEffectSounds();
  game.socket?.on(SOCKET, onSocket);
}

/** Ganchos de mensagem, de animação, de configuração e o socket. Chamado no `init`. */
export function registerEffectHooks() {
  if (game.ready) onReady();
  else Hooks.once("ready", onReady);
  Hooks.on("createChatMessage", (message) => onMessage(message));
  Hooks.on("updateChatMessage", (message, changes) => {
    if (changes?.rolls) onMessage(message);
  });
  Hooks.on("diceSoNiceRollStart", onRollStart);
  Hooks.on("diceSoNiceRollComplete", onRollComplete);
  const soundKeys = new Set(Object.values(EFFECT_SOUNDS).map((k) => `${MODULE_ID}.${k}`));
  const onSetting = (setting) => {
    if (soundKeys.has(setting?.key)) preloadEffectSounds();
  };
  Hooks.on("createSetting", onSetting);
  Hooks.on("updateSetting", onSetting);
}
