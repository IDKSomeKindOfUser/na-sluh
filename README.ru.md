<p align="center"><img src="docs/ru-title.webp" width="380" alt="На слух"></p>

<h3 align="center"><a href="https://na-sluh.vercel.app">▶ Открыть сайт</a></h3>

<p align="center">Аудиокниги, подкасты и YouTube-каналы на русском · <a href="README.md">English</a></p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Что включить, пока заняты руки

[![Ролик: выбираешь занятие и время, нажимаешь «Слушать»](docs/ru-hero.webp)](https://cdn.jsdelivr.net/gh/IDKSomeKindOfUser/na-sluh@c3bbe31/docs/trailer-ru.mp4)

[Полный ролик со звуком](https://cdn.jsdelivr.net/gh/IDKSomeKindOfUser/na-sluh@c3bbe31/docs/trailer-ru.mp4) (42 секунды).

Выбирать подкаст иногда дольше, чем делать то, под что его включают. Поэтому на главной два вопроса: чем заняты и сколько есть времени. В ответ одна запись. Не то — кнопка «Другое».

<p align="center"><img src="docs/ru-desk-home.webp" width="100%" alt="Главная: одна запись, занятие и время"></p>
<p align="center">
<img src="docs/ru-desk-catalog.webp" width="48%" alt="Каталог с фильтром «Классика»">&nbsp;&nbsp;<img src="docs/ru-desk-play.webp" width="48%" alt="В плеере играет «Предложение» Чехова">
</p>
<p align="center">
<img src="docs/ru-phone-home.webp" width="31%" alt="Главная на телефоне">&nbsp;&nbsp;<img src="docs/ru-phone-item.webp" width="31%" alt="«Белые ночи» на телефоне">&nbsp;&nbsp;<img src="docs/ru-phone-play.webp" width="31%" alt="Плеер на телефоне">
</p>

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Что умеет

- Подбирает по занятию (тренировка, готовка, уборка, работа за компьютером, перед сном) и по времени, от 20 минут до 2 часов.
- В каталоге есть поиск и фильтры по теме, формату и длине. Фильтры остаются в адресе, ссылку можно переслать.
- Книги LibriVox и выпуски подкастов играют прямо на сайте. Плеер сделан как кассетная дека: скорость, таймер сна, перемотка на 15 и 30 секунд.
- Остальное открывается на своей площадке, и видно, на какой.
- Помнит отложенное и дослушанное. Отметки лежат в браузере, регистрации нет.
- Ставится на телефон как приложение.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Запуск

Нужен Node.js 24 или новее.

```bash
npm ci
npm run db:import
npm run dev
```

Без `DATABASE_URL` сайт берёт локальную базу PGlite в `.data/pglite`, сервер базы поднимать не нужно. Остальные переменные описаны в [.env.example](.env.example).

## Что внутри

Next.js, TypeScript и Drizzle поверх PostgreSQL. Задача по расписанию раз в день собирает новые выпуски подкастов и аудиокниги, спорные ждут проверки в очереди. Тесты на Vitest и Playwright.

<p align="center"><img src="docs/divider.svg" width="100%" alt=""></p>

## Благодарности

Книги, которые играют на сайте, — записи [LibriVox](https://librivox.org) в общественном достоянии, файлы отдаёт Internet Archive. Шрифт [Onest](https://fonts.google.com/specimen/Onest) ([OFL](https://openfontlicense.org)). Музыка в ролике: «Funkorama», Kevin MacLeod ([incompetech.com](https://incompetech.com)), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), сокращена.

## Лицензия

Код под [лицензией MIT](LICENSE). Картинки в `covers/` принадлежат их авторам и [в неё не входят](covers/NOTICE.md).

## Связь

Меня зовут Алишер, я фулстек-разработчик. Быстрее всего ответить смогу в [Telegram](https://t.me/Akuma_ali).
