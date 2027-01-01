# Translating Soffan

English and Swedish are complete. Every other language is welcome, also half done: from half of the texts the language
can be chosen in the app, and the rest is shown in English.

## On a web page

The translations are done on [Weblate](https://weblate.org), where you see the English text and write yours next to it.
No programming is needed. The project there is being set up, and the link will be here.

## Or directly in the files

1. Copy `lang/en.json` to a file named after your language, such as `lang/de.json` or `lang/pt-BR.json`.
2. Translate what is to the right of each colon. Leave out the lines that you do not translate.
3. Run `npm run build`. It tells what is wrong, and how much is done.
4. Send a pull request.

Your translation becomes part of Soffan, under the same [license](LICENSE) as the rest: GPL-3.0.

## Good to know

- `{{name}}` is replaced by something while the app runs. Keep it as it is, but put it where it belongs in the sentence.
- Texts ending in `_one` and `_other` are singular and plural. Other languages can have more forms (`_zero`, `_two`,
  `_few`, `_many`), and Weblate shows the ones yours needs. Use `{{count}}` in the singular too if your language also
  uses it for 21 and 31.
- The texts are read from three meters away. Short is better, above all on buttons: `menu`, `filter`, `sort` and
  `details`.
- *Soffan*, *Jellyfin*, *Seerr* and *Quick Connect* are names. In `player.stillThere` a joke about the sofa is fine.
- The remote's buttons are called **OK** and **Back**. Use the word your TV uses for Back.
- `episodeCode` is the short form for season 1, episode 5: `S1:E5` in English and `S1:A5` in Swedish.

## For the one who looks after the project

The settings in Weblate:

| Setting | Value |
|---|---|
| File format | i18next JSON file v4 |
| File mask | `lang/*.json` |
| Monolingual base language file | `lang/en.json` |
| Edit base file | off |
| Template for new translations | empty |
| Adding new translation | Create new language file |
| Language code style | BCP style using hyphen as a separator |
| Version control system | GitHub pull request |

With pull requests the tests check every translation before it gets into the app.
