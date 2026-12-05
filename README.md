# Morse Trainer — morse.gamestheory.org

Learn **Morse code with one button**, right in the browser — on a phone or a computer.

- **Send** — tap the big key (or hold the **Space** bar): short = dot, long = dash. Letters build themselves into
  words; the Morse tree lights up the path of every element as you key it.
- **Training** — short lessons of 10 varied tasks (new character with an animated path, key a character / word,
  "what do you hear?", listen and key it), a 60-second sprint and stars. New characters unlock only when the
  previous ones are solid (Koch-style). Gentle time pressure from lesson 4 on.
- **Statistics** — accuracy and keying pace per character, day streak, pace chart.
- **Alphabet** — the full table (letters, digits, Polish letters, punctuation); tap to hear.

The decoder **adapts to your speed** — it learns your dots, dashes *and* pauses (k-means on log gaps, Otsu split
for presses), so it never limits slow or fast senders (≈ 3–50 WPM).

English / Polish, light ("paper") and dark themes. Pure static HTML/CSS/JS, no dependencies, no build step, no
accounts, no tracking, strict Content-Security-Policy. Settings and progress live only in `localStorage`.
Part of [gamestheory.org](https://gamestheory.org). Also available as an Android app.

## Development

```
python -m http.server 8000      # then open http://localhost:8000
node test/core.test.mjs         # core logic tests (decoder, tree, trainer)
node tools/check-ref.mjs        # checks the static alphabet table in index.html
```

Fonts: Noto Serif Bold and Cutive Mono (SIL Open Font License 1.1), subset to Latin + Polish.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE) — Copyright Kacper (2026).
