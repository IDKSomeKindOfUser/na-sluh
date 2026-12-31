import type { Lang } from "./lang";

// Only the server draws /privacy, so these texts stay out of the dictionary sent to the browser.
const ru = {
  title: "Конфиденциальность — На слух",
  description: "Что сайт «На слух» хранит в браузере и какие запросы уходят на другие сайты.",
  noAccounts: "У сайта нет учётных записей, аналитики и рекламы.",
  localStore:
    "Отметки записей, своя полка, скорость плеера и места прослушивания хранятся только в браузере, в localStorage. На сервере их нет.",
  serviceWorker:
    "Service worker хранит только страницу «Нет сети», чтобы показать её без интернета. Страницы сайта, звук и видео он не кеширует.",
  vercel: "Сайт размещён на Vercel. Vercel ведёт технические журналы запросов.",
  youtubeApi: {
    before:
      "Списки свежих видео на страницах каналов приходят из YouTube API Services. К ним применяются ",
    between: " и ",
    after: ".",
  },
  googlePolicy: "Политика конфиденциальности Google",
  youtubeTerms: "Условия использования YouTube",
  youtubeLoad:
    "Когда вы включаете книгу с YouTube, страница загружает скрипт с youtube.com и плеер с youtube-nocookie.com. Google получает запрос посетителя и может хранить данные в браузере. Если вы нажали «Войти в YouTube», сайт запоминает это в браузере, и дальше плеер загружается с youtube.com: ему доступен ваш вход.",
  librivox:
    "Звук книг LibriVox загружается с archive.org, а выпусков подкастов — с серверов их площадок. Эти сайты видят запрос посетителя. Ссылки на akniga открывают akniga.org, и этот сайт тоже видит запрос.",
  contact: {
    before: "Вопросы и жалобы можно оставить в ",
    after: ".",
  },
  issuesLink: "issues на GitHub",
  languageCookie: "Выбранный язык хранится в cookie lang.",
};

const en: typeof ru = {
  title: "Privacy — Na Sluh",
  description: "What the Na Sluh site stores in your browser and which requests go to other sites.",
  noAccounts: "The site has no accounts, analytics or ads.",
  localStore:
    "Marks, your shelf, player speed and listening positions are stored only in the browser, in localStorage. They are not on the server.",
  serviceWorker:
    "The service worker stores only the “No connection” page to show it offline. It does not cache site pages, audio or video.",
  vercel: "The site is hosted on Vercel. Vercel keeps technical request logs.",
  youtubeApi: {
    before: "Lists of latest videos on channel pages come from YouTube API Services. The ",
    between: " and ",
    after: " apply to them.",
  },
  googlePolicy: "Google Privacy Policy",
  youtubeTerms: "YouTube Terms of Service",
  youtubeLoad:
    "When you play a book from YouTube, the page loads a script from youtube.com and a player from youtube-nocookie.com. Google receives the visitor's request and may store data in the browser. If you have pressed “Sign in to YouTube”, the site remembers it in the browser and loads the player from youtube.com from then on, where your sign-in applies.",
  librivox:
    "Audio for LibriVox books is loaded from archive.org, and podcast episodes come from their hosts' servers. These sites see the visitor's request. Links to akniga open akniga.org, and that site also sees the request.",
  contact: {
    before: "You can leave questions and complaints in ",
    after: ".",
  },
  issuesLink: "issues on GitHub",
  languageCookie: "The chosen language is stored in the lang cookie.",
};

export function privacyTexts(lang: Lang): typeof ru {
  return lang === "en" ? en : ru;
}
