# Performance

Where the time goes when you use Atlas, what was done about it, and what was tried and left out, so
nobody measures the same idea twice. Figures are from December 2026 with 3 years of made-up data,
which is far more than there is today. "Phone" is a processor four times slower and 40 ms of network.

## Where the time goes

| You do | You wait for | What makes it fast |
| ------ | ------------ | ------------------ |
| Tick or untick a habit | Nothing: it shows on the next frame or two | The page shows it before the server answers ([frontend](frontend.md)) |
| Open another page | Nothing: 14–95 ms, most of it drawing | Pages and their data are read ahead, and remembered |
| Open Home again that day | The browser starting the app | The last Home is kept on the device |
| Open Home the first time that day | The app's code and one answer, side by side | `GET /views/home`, asked for by `index.html` itself |

`GET /views/home` gives eleven answers in one. They share one read of the quest items and one of the
habits' data, so it takes about half the time of the eleven, and one trip over the network. If it
fails, Home asks for each part on its own, so one broken part does not hide the others.

The answer alone did not help: it was there 450 ms sooner, but the page was drawn empty and then again
with its cards, and the second drawing took as long as the wait it saved. So the first drawing waits for
it, 400 ms at most (`readyToDraw` in `web/src/main.tsx`). On a phone the cards then show at 780 ms
instead of 1173.

What is left of opening the app is React building the page and the browser drawing it. No function
stands out: the largest takes a few milliseconds on a laptop.

## Tried and left out

| Idea | Result |
| ---- | ------ |
| A cache on the server | Helps only within the same minute ([decision 0032](../decisions/0032-rust-for-hot-calculations.md)) |
| A newer Python (3.14) | 3–14% on the server's part, inside the noise. It comes for free when 3.12 is retired |
| Another web server (Granian, uvloop) | No difference you can measure in a browser |
| SQLite's write-ahead log | A write takes 0.1 ms instead of 0.5. Worth having for safety, not for speed |
| Brotli instead of gzip | 149 kB instead of 190 for the largest file, but a browser downloads it once per update |
| The whole server in Rust | A few milliseconds per answer, for every rule written again ([Rust engine](native.md#next-candidates)) |
| Opening the app without asking the server for its page (a service worker) | Not tried. It would save one network trip on a phone, but show the old version once after each update |

## Measure before changing

Compare with `main` on the same machine in the same minute, more than once: the same build varies by
a third between runs. Use a few years of data, and look at what a person sees (when the cards show),
not only at the server's answer.
