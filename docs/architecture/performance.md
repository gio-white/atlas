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

`GET /views/home` gives thirteen answers in one. They share one read of the quest items and one of the
habits' data, so it takes about half the time of asking for each, and one trip over the network. If it
fails, Home asks for each part on its own, so one broken part does not hide the others.

The answer alone did not help: it was there 450 ms sooner, but the page was drawn empty and then again
with its cards, and the second drawing took as long as the wait it saved. So the first drawing waits for
it, 400 ms at most (`readyToDraw` in `web/src/main.tsx`). On a phone the cards then show at 780 ms
instead of 1173.

What is left of opening the app is React building the page and the browser drawing it. No function
stands out: the largest takes a few milliseconds on a laptop.

## The server

One Rust program ([decision 0036](../decisions/0036-the-server-in-rust.md)). Against the Python server with
its Rust engine, same computer, 3 years of data, best and worst of three runs:

| | Python | Rust |
| - | ------ | ---- |
| Home, everything in one answer | 93–158 ms | 29–31 ms |
| Habits, a week | 28–50 ms | 20–21 ms |
| This week | 31–45 ms | 5–6 ms |
| Screen time, a month | 11–19 ms | 3 ms |
| Today's sessions | 22–34 ms | 3–4 ms |
| The quest map | 17–21 ms | 2–3 ms |
| Starting | 1.0–1.7 s | 0.01–0.02 s |
| Memory, after use | 107–111 MB | 19–20 MB |

Most of what is left of Habits is reading three years of days for the best streak. It is worked out from
your first day each time rather than stored, so it is never out of date.

## Speech

Turning speech into text is the slowest thing Atlas does, and none of it is Atlas's own code. For a
sentence of 6 seconds on four laptop-class cores the model (Parakeet, int8) takes about 0.4 s and for
20 seconds 1.1 to 1.6 s:

| Part | 6 s of speech | 20 s |
| ---- | ------------- | ---- |
| Sound to features | 7 ms | 30 ms |
| Features to meaning (the encoder) | 350–480 ms | 1.0–1.5 s |
| Meaning to words | 30–44 ms | 60–120 ms |
| Everything written in Python | about 1 ms | about 3 ms |

All but the last row runs inside onnxruntime, which is compiled C++. The same model called from Rust
would take the same time, so `tools/speech_server.py` stays: it is about 57 of the server's 1,040 MB,
the rest is the model. Turning off onnxruntime's "prepacking" saves 280 MB for 10 to 25% more time;
its memory arena costs 600 MB for none less. Neither is worth it.

What does make speaking feel quick: the models are woken when you press Speak, and everything around
them (receiving the recording, cutting the text into items, filing them) is the server's own, in 2 ms.

## Tried and left out

| Idea | Result |
| ---- | ------ |
| A cache on the server | Helps only within the same minute ([decision 0032](../decisions/0032-rust-for-hot-calculations.md)) |
| SQLite's write-ahead log | A write takes 0.1 ms instead of 0.5. Worth having for safety, not for speed |
| Brotli instead of gzip | 149 kB instead of 190 for the largest file, but a browser downloads it once per update |
| Opening the app without asking the server for its page (a service worker) | Not tried. It would save one network trip on a phone, but show the old version once after each update |

## Measure before changing

Compare with `main` on the same machine in the same minute, more than once: the same build varies by
a third between runs. Use a few years of data, and look at what a person sees (when the cards show),
not only at the server's answer.
