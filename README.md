# Morse Trainer

Learn **Morse code with one button**, right in the browser, on a phone or a computer:
**[morse.gamestheory.org](https://morse.gamestheory.org)**

- **Send**: tap the big key (or hold the **Space** bar): short = dot, long = dash. Letters build themselves into
  words; the Morse tree lights up the path of every element as you key it.
- **Training**: short lessons of 10 varied tasks (new character with an animated path, key a character / word,
  "what do you hear?", listen and key it), a 60-second sprint and stars. New characters unlock only when the
  previous ones are solid (Koch-style); the path on the start screen shows what you know, what is new and what is
  still ahead. Gentle time pressure from lesson 4 on. In "what do you hear?" the keys **1** to **4** pick an answer.
- **Statistics**: accuracy and keying pace per character, characters worth practising, day streak, pace chart.
- **Alphabet**: the full table (letters, digits, Polish letters, punctuation); tap to hear.

The decoder **adapts to your speed**: it learns your dots, dashes *and* pauses (k-means on log gaps, Otsu split
for presses), so it never limits slow or fast senders (≈ 3–50 WPM).

English / Polish. Light ("paper") and dark themes: a tile in the header switches them, or the app follows the device.
Layouts for a computer, a tablet and a phone held upright or sideways.

Pure static HTML/CSS/JS, no dependencies, no build step, no
accounts, no tracking, strict Content-Security-Policy. Settings and progress live only in `localStorage`.
Part of [gamestheory.org](https://gamestheory.org). Also available as an
[Android app](https://github.com/caspar-11-code/morse-trainer/releases/latest) (APK, Android 8.0 or newer).

## On an iPhone or iPad

There is no App Store version. The page itself works like an app once it is on the Home Screen: open it in Safari,
**Share** → **Add to Home Screen** → leave **Open as Web App** on → **Add**. The same steps are in the page
([morse.gamestheory.org/#iphone](https://morse.gamestheory.org/#iphone)); on an iPhone or iPad a small note tells about it once,
later it is in Settings. Chrome on the iPhone can add the page as well.

- The icon keeps its own progress, separate from Safari, so add it before the first lesson.
- The tone also plays with the ring switch on silent; the sound switch is in Settings. After a phone call it comes back by itself
  or with the next press, and a code cut off in a lesson plays again.
- Works without the internet after it has been opened once online. This goes for every browser, not only on the iPhone.
- Safari gives web pages no access to vibration, so the haptic feedback works on Android only.

## Development

```
python -m http.server 8000      # then open http://localhost:8000
node test/core.test.mjs         # core logic tests (decoder, tree, trainer)
node test/audio.test.mjs        # sound: ring switch, phone call, background
node tools/check-ref.mjs        # checks the static alphabet table in index.html
node tools/check-versions.mjs   # checks the ?v= numbers and the list of files saved for offline use
```

Scripts and styles are cached by browsers for a few hours, so every release raises the `?v=` number: in `index.html`
in `404.html`, in the `import` lines of `js/*.js` and in `VERSION` in `sw.js`, everywhere the same (otherwise a browser could
mix modules of two releases). `node tools/check-versions.mjs --write` fills in `sw.js`: the number and the checksums of the code.

`sw.js` keeps a copy of the page on the device for use without the internet. Online the page always comes from the network first,
so a new release shows up at once; the copy opens only when there is no connection, the server fails or the answer takes longer
than 3 seconds. The copy is made only when every file matches its checksum, so it is never mixed from two releases. A new picture or font has
to be added to `FILES` in `sw.js`; `check-versions.mjs` fails if one is missing.
The copy is not made on `localhost`, so while working on the code every reload shows the edited file.

`404.html` (with `404.css` and `404.js`) is served for every address that does not exist.

Fonts: Noto Serif Bold and Cutive Mono (SIL Open Font License 1.1), subset to Latin + Polish.

## License

Made by Kacper (KWH), copyright 2026. License: [PolyForm Noncommercial 1.0.0](LICENSE).

You may use, change and share this project for any noncommercial purpose. Every copy you pass on has to come with the license
and with the `Required Notice` line that says who made it. Commercial use needs a license from the author:
[write to me](https://gamestheory.org/meczydupek/en/#contact) or open an issue here.
