# На слух ("By ear")

A web app that picks something to listen to while my hands are busy: working out, cooking, cleaning, working at the PC or falling asleep.

Try it: https://na-sluh.vercel.app/

![Three phone screens: the pick of the day, the first question of the picker, and the light theme](docs/screens.png)

Choosing a podcast can take longer than the chore it is for. So I collected 102 podcasts, YouTube channels, audiobooks and audio dramas in one place, and made a page that chooses for me. The interface and everything in the list are in Russian. The topics are games and their lore, movies, AI, science, history, business and fiction.

## What it does

Tap "Что включить сейчас" ("What to play now"), answer four questions, and it suggests three options. There is also one pick on the front page, which you can skip until something looks right.

You can mark things as want to listen, listening, finished or not for me. Those marks stay in your browser and shape the suggestions. The list itself is my taste, and I haven't tried to hide that.

There is no built-in player. Links open YouTube, Yandex Music, Yandex Books and similar sites, so you will need those apps or accounts for some of them.

You can install it on a phone as an app. After the first visit the page opens offline, but the audio itself still needs a connection.

## How it's built

All of the HTML, CSS and JavaScript is in one `index.html`, with no framework and no build step. The list is an array called `I` inside that file. A small service worker (`sw.js`) goes to the network first and falls back to a saved copy if the network is down or takes more than four seconds.

`tools/` has the scripts I used to fetch covers and check the data. The site doesn't need them to run.

## Run it locally

You need any static file server. With Python installed:

```sh
git clone https://github.com/IDKSomeKindOfUser/na-sluh.git
cd na-sluh
python -m http.server 8000
```

Then open http://localhost:8000. To check the list for mistakes after editing it, run `node tools/check.js index.html`.

## License

The code is under the [MIT license](LICENSE). The images in `covers/`, including the ones visible in the screenshot, belong to their owners and [are not part of it](covers/NOTICE.md).
