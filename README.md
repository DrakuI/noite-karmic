[![Downloads](https://img.shields.io/github/downloads/DrakuI/noite-karmic/total?label=downloads&style=for-the-badge)](https://github.com/DrakuI/noite-karmic/releases)
[![Foundry Version](https://img.shields.io/badge/dynamic/json?label=Foundry&query=%24.compatibility.verified&url=https%3A%2F%2Fgithub.com%2FDrakuI%2Fnoite-karmic%2Freleases%2Flatest%2Fdownload%2Fmodule.json&color=orange&style=for-the-badge)](https://foundryvtt.com/packages/noite-karmic)
[![Patreon](https://img.shields.io/badge/Patreon-F96854?logo=patreon&logoColor=white&style=for-the-badge)](https://patreon.com/noiterpg?utm_medium=unknown&utm_source=join_link&utm_campaign=creatorshare_creator&utm_content=copyLink)
[![Discord](https://img.shields.io/badge/Discord-5865F2?logo=discord&logoColor=white&style=for-the-badge)](https://discord.gg/RNTmfrcmUC)

# Noite Karmic

Two dice in place of the D&D 5e d20: one shaped by your level, one hidden and moved by your ability score.

## Features

1. The first die follows the level. Ability modifier and proficiency leave d20 tests, and the d20 comes out of the die of the level the roll reaches: proficient uses the level (CR for NPCs), expertise the level plus the proficiency bonus, half proficiency half the level, and no proficiency has its own die. Other bonuses still add, and damage doesn't change.
2. A hidden die, rolled with the first one and moved only by the ability score: yang, neutral or yin. At 10, neutral is 90% and yin and yang 5% each; each point away from 10 gives room to yang above it and to yin below it.
3. Results on the chat card: Major Effect, Minor Effect, Yang, Yin, Minor Effect against and Major Effect against. With a known DC or AC, the badge shows the Luck ladder: Yes and · Yes, but · No, but · No and.
4. Advantage and disadvantage as in Shadow of the Demon Lord, on every d20 roll: each one is a d6, they cancel one for one before rolling, and only the highest d6 counts. Each different source counts once: the Advantage and Disadvantage conditions (with Status Icon Counters), midi-qol and Automated Conditions 5e sources, and a selector in the roll dialog.
5. Each roll type picks its dice: both, the first die only, the hidden die only, or the D&D d20. Initiative and concentration start on the D&D d20.
6. Every variable of both dice in the settings, with a live chart: mean at level 1 and 20, curve width, chances of 20 and 1, the die without proficiency and the hidden die's curves.
7. A sound and a macro for each effect, timed to the Dice So Nice animation, for the whole table or per actor.
8. A chance simulator for GM and players.

## Results

| First die | Hidden die | Result |
|---|---|---|
| 20 | yang | Major Effect |
| 20 | neutral or yin | Minor Effect |
| 2–19 | yang | Yang |
| 2–19 | neutral | — |
| 2–19 | yin | Yin |
| 1 | neutral or yang | Minor Effect against |
| 1 | yin | Major Effect against |

20 and 1 follow dnd5e's critical thresholds, and a 20 on the first die is still a critical hit.

## API

```js
const api = game.modules.get("noite-karmic").api;

api.simulador({ score: 16, nivel: 5, tipo: "proficiente", adv: 2, dis: 0 });
api.distribution({ atr: 4, nivel: 5, tipo: "especialista" });
api.resultOf(roll);
api.constants();
api.rolagens();
api.efeitos(actor);
api.primeiroDado();
api.dadoEscondido();
api.tocarEfeito(3, actor);
api.rodarEfeito(3, actor);
```

Effect macros get `actor`, `token`, `speaker` and `noiteKarmic` (`level`, `name`, `messageId`, `test`).
