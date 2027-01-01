<p align="center"><img src="docs/en-title.webp" width="380" alt="Na Sluh"></p>

<h3 align="center"><a href="https://na-sluh.vercel.app/en">▶ Open the site</a></h3>

<p align="center">Audiobooks, podcasts and YouTube channels in Russian · <a href="README.ru.md">Русский</a></p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Something to listen to while your hands are busy

[![The trailer: pick what you are doing, set the time, press play](docs/en-hero.webp)](https://cdn.jsdelivr.net/gh/IDKSomeKindOfUser/na-sluh@c3bbe31/docs/trailer-en.mp4)

[Watch the full trailer with sound](https://cdn.jsdelivr.net/gh/IDKSomeKindOfUser/na-sluh@c3bbe31/docs/trailer-en.mp4) (42 seconds).

Choosing a podcast can take longer than the chore it is for. So the front page asks two things: what you are doing and how much time you have. It answers with one recording. If you don't like it, press "Another one".

The interface comes in English and Russian. The recordings themselves are in Russian.

<p align="center"><img src="docs/en-desk-home.webp" width="100%" alt="Front page: one pick, what you are doing and how long you have"></p>
<p align="center">
<img src="docs/en-desk-catalog.webp" width="48%" alt="Catalog filtered to classics">&nbsp;&nbsp;<img src="docs/en-desk-play.webp" width="48%" alt="A Chekhov play running in the player">
</p>
<p align="center">
<img src="docs/en-phone-home.webp" width="31%" alt="Front page on a phone">&nbsp;&nbsp;<img src="docs/en-phone-item.webp" width="31%" alt="White Nights by Dostoevsky on a phone">&nbsp;&nbsp;<img src="docs/en-phone-play.webp" width="31%" alt="The player on a phone">
</p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## What it does

- Picks by activity (workout, cooking, cleaning, computer work, before bed) and by time, from 20 minutes to 2 hours.
- Has a catalog with search and filters by topic, format and length. The filters stay in the address, so you can send someone a link.
- Plays LibriVox audiobooks and podcast episodes on the site. The player looks like a tape deck and has speed, a sleep timer and 15/30 second skips.
- Links to the platform for everything else and says where that is.
- Remembers what you saved and finished. This stays in your browser, and there is no account.
- Installs on a phone as an app.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Running it

You need Node.js 24 or newer.

```bash
npm ci
npm run db:import
npm run dev
```

Without `DATABASE_URL` the site uses a local PGlite database in `.data/pglite`, so there is no server to set up. The other variables are described in [.env.example](.env.example).

## What's inside

Next.js, TypeScript and Drizzle over PostgreSQL. A scheduled job collects new podcast episodes and audiobooks every day, and doubtful ones wait in a queue until they are checked. Tests run on Vitest and Playwright.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Credits

The audiobooks that play on the site are public domain recordings from [LibriVox](https://librivox.org), served by the Internet Archive. The lettering is [Onest](https://fonts.google.com/specimen/Onest) ([OFL](https://openfontlicense.org)). The trailer music is "Funkorama" by Kevin MacLeod ([incompetech.com](https://incompetech.com)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), shortened.

## License

The code is under the [MIT license](LICENSE). The images in `covers/` belong to their owners and [are not part of it](covers/NOTICE.md).

## Contact

I'm Alisher, a full-stack developer. [Telegram](https://t.me/Akuma_ali) is the fastest way to reach me.
