# Translating Soffan

English and Swedish are complete. Every other language is welcome, also half done: from half of the texts the language
can be chosen in the app, and the rest is shown in English.

## On a web page

**[Soffan on Crowdin](https://crowdin.com/project/soffan)** shows the English text, and you write yours next to it. No
programming is needed, only a free account. Is your language not in the list? Ask for it in an [issue](../../issues).

Once a week the translations are brought here as a pull request, and they come with the next version of the app.

## Or directly in the files

1. Copy `lang/en.json` to a file named after your language, such as `lang/de.json` or `lang/pt-BR.json`.
2. Translate what is to the right of each colon. Leave out the lines that you do not translate.
3. Run `npm run build`. It tells what is wrong, and how much is done.
4. Send a pull request.

Your translation becomes part of Soffan, under the same [license](LICENSE) as the rest: GPL-3.0.

## Good to know

- `{{name}}` is replaced by something while the app runs. Keep it as it is, but put it where it belongs in the sentence.
- Texts ending in `_one` and `_other` are singular and plural. Other languages can have more forms: `_zero`, `_two`,
  `_few` and `_many`. Use `{{count}}` in the singular too if your language also uses it for 21 and 31.
- The texts are read from three meters away. Short is better, above all on buttons: `menu`, `filter`, `sort` and
  `details`.
- *Soffan*, *Jellyfin*, *Seerr* and *Quick Connect* are names. In `player.stillThere` a joke about the sofa is fine.
- The remote's buttons are called **OK** and **Back**. Use the word your TV uses for Back.
- `episodeCode` is the short form for season 1, episode 5: `S1:E5` in English and `S1:A5` in Swedish.
