import { SITTING_LABELS } from "@/catalog/sitting-labels";
import { KIND_LABELS } from "@/home/format";
import { ACTIVITIES, TIME_LABELS } from "@/home/recommend";
import { SITE_DESCRIPTION, SITE_NAME } from "@/site";

type ActivityId = (typeof ACTIVITIES)[number]["id"];
type ActivityText = { name: string; short: string; heading: string };

const activities = Object.fromEntries(
  ACTIVITIES.map(({ id, name, short, heading }) => [id, { name, short, heading }]),
) as Record<ActivityId, ActivityText>;

const times: readonly string[] = TIME_LABELS;

export const ru = {
  site: {
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
  },
  format: {
    speed: (speed: number) => `${String(speed).replace(".", ",")}×`,
    dateLocale: "ru-RU",
  },
  kinds: KIND_LABELS,
  sittings: SITTING_LABELS,
  times,
  activities,
  skip: {
    toContent: "К содержимому",
  },
  nav: {
    sections: "Разделы",
    catalog: "Каталог",
    saved: "Отложенное",
    privacy: "Конфиденциальность",
    toCatalog: "В каталог",
  },
  catalog: {
    title: (site: string) => `Каталог — ${site}`,
    description:
      "Каталог аудиокниг, подкастов и YouTube-каналов: выберите, что послушать, пока заняты руки.",
    emptyTitle: "Ничего не найдено",
    emptyText: "Измените запрос или сбросьте фильтры.",
    pagesAria: "Страницы",
    prev: "Назад",
    pageOf: (page: number, pages: number) => `Страница ${page} из ${pages}`,
    next: "Дальше",
  },
  results: {
    heading: "Результаты",
    count: (total: number) => `Найдено · ${total}`,
  },
  error: {
    heading: "Что-то пошло не так. Обновите страницу чуть позже.",
    reload: "Обновить",
  },
  notFound: {
    heading: "Такой записи нет",
  },
  item: {
    missingTitle: (site: string) => `Такой записи нет — ${site}`,
    authorPick: "Выбор автора",
    whenListen: "Когда слушать",
    elsewhereHeading: "Где ещё",
    similarHeading: "Похожее",
  },
  record: {
    titleWithSite: (title: string, site: string) => `${title} — ${site}`,
    narratedBy: (narrator: string) => `читает ${narrator}`,
    paid: "платно",
    whereToListen: "Где слушать",
    listenHere: "Слушать здесь",
    allCatalog: "Весь каталог",
  },
  action: {
    search: "Искать",
  },
  a11y: {
    actionAria: (actionWord: string, source: string) =>
      `${actionWord} · ${source} (в новой вкладке)`,
    newTabName: (name: string) => `${name} (в новой вкладке)`,
  },
  privacy: {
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
      "Когда вы включаете книгу с YouTube, страница загружает скрипт с youtube.com и плеер с youtube-nocookie.com. Google получает запрос посетителя и может хранить данные в браузере.",
    librivox:
      "Звук книг LibriVox загружается с archive.org, а выпусков подкастов — с серверов их площадок. Эти сайты видят запрос посетителя. Ссылки на akniga открывают akniga.org, и этот сайт тоже видит запрос.",
    contact: {
      before: "Вопросы и жалобы можно оставить в ",
      after: ".",
    },
    issuesLink: "issues на GitHub",
    languageCookie: "Выбранный язык хранится в cookie lang.",
  },
  saved: {
    title: "Отложенное — На слух",
    noscript: "Отметки хранятся в браузере. Чтобы увидеть их, включите JavaScript.",
    loadFailed: "Не получилось загрузить записи",
    loadFailedText: "Отметки на месте. Проверьте интернет и попробуйте ещё раз.",
    retry: "Попробовать ещё",
    loading: "Загружаем…",
    filterDuration: "Длительность",
    filterAny: "Любая",
    nothingSaved: "Пока ничего не отложено",
  },
  search: {
    label: "Поиск",
    placeholder: "Название или автор",
  },
  filters: {
    reset: "Сбросить фильтры",
    submit: "Найти",
  },
  filter: {
    topic: "Тема",
    allTopics: "Все темы",
    format: "Формат",
    allFormats: "Все форматы",
    time: "Сколько времени",
    any: "Любое",
  },
  book: {
    chapters: (count: number) => `Главы: ${count}`,
    readBy: (name: string) => `Читает ${name}. `,
    librivoxNote: "Запись LibriVox, общественное достояние.",
    librivoxAria: "Страница книги на LibriVox (в новой вкладке)",
    librivoxLink: "Страница на LibriVox",
  },
  player: {
    pause: "Пауза",
    resume: "Продолжить",
    pauseOf: (title: string) => `Пауза: ${title}`,
    resumeOf: (title: string) => `Продолжить: ${title}`,
    listenOf: (title: string) => `Слушать: ${title}`,
    positionEpisode: "Позиция в выпуске",
    positionOf: (shown: string, length: string) => `${shown} из ${length}`,
    sleepOff: "Выключен",
    sleepEndEpisode: "До конца выпуска",
    sleepEndRecording: "До конца записи",
    play: "Играть",
    playing: "Играет",
    loading: "Загрузка…",
    region: "Плеер",
    back: "Назад",
    forward: "Вперёд",
    nextEpisode: "Следующий выпуск",
    close: "Закрыть плеер",
    jumpAria: (name: string, seconds: number) => `${name} на ${seconds} секунд`,
    speed: "Скорость",
    sleepTimer: "Таймер сна",
    minutesShort: (minutes: number) => `${minutes} мин`,
    untilEnd: "До конца",
    timer: "Таймер",
  },
  sleep: {
    min15: "15 минут",
    min30: "30 минут",
    min45: "45 минут",
  },
  deck: {
    playAgain: "Ещё раз",
    timerFired: "Таймер сработал",
    sourceDown: "Источник не отвечает",
    sourceDownLead: "Источник ",
    sourceDownRest: "не отвечает",
    asleepSaid: "Таймер сна остановил выпуск",
    episodeEnded: "Выпуск закончился",
    playingTrack: (title: string) => `В плеере: ${title}`,
    toSource: "На площадку",
    finished: "Выпуск дослушан",
    resumeAt: (time: string) => `Продолжить с ${time}`,
  },
  channel: {
    heading: "Свежие видео",
    youtubeList: "Список с YouTube.",
  },
  link: {
    youtubeTerms: "Условия YouTube",
  },
  cover: {
    detailsAria: (title: string) => `Подробнее о «${title}»`,
  },
  fresh: {
    heading: "Свежие выпуски",
  },
  home: {
    controlsAria: "Подбор",
    question: "Что делаете?",
    timePrefix: "Время · ",
    actionListen: "Слушать",
    emptyTitle: "Пока пусто",
    emptyText: "Под это дело записей ещё нет.",
    fallback: "Под такое время ничего нет, вот ближайшее.",
    another: "Другое",
  },
  mark: {
    stem: "Отлож",
    off: "ить",
    on: "ено",
    done: "Дослушано",
    unsaved: "Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.",
    listening: "Слушаю",
    notForMe: "Не зашло",
  },
  shelf: {
    fileError: "Файл не подошёл. Отметки не изменены.",
    full: "Полка заполнена. Уберите часть ссылок.",
    duplicate: "Такая ссылка уже есть",
    removed: "Ссылка убрана.",
    undoAria: (title: string) => `Вернуть «${title}»`,
    undo: "Вернуть",
    removeAria: (title: string) => `Убрать «${title}»`,
    remove: "Убрать",
    removedStatus: (title: string) => `Ссылка убрана: ${title}`,
    urlError: "Нужен адрес, начинающийся с http:// или https://",
    imported: "Отметки из файла добавлены.",
    heading: "Моя полка",
    note: "Свои ссылки на то, что слушаете. Они хранятся только в этом браузере.",
    address: "Адрес",
    titleLabel: "Название",
    titlePlaceholder: "Необязательно",
    add: "Добавить",
    fileHeading: "Файл с отметками",
    download: "Скачать файл",
    upload: "Загрузить из файла",
    fileHint: "Подходит файл .json, скачанный с этого сайта, до 1 МБ.",
    downloadName: "na-sluh-otmetki.json",
  },
  signs: {
    noCover: "Без обложки",
  },
  tangle: {
    reset: "Сбросить",
  },
  video: {
    region: "Плеер YouTube",
    nowPlaying: "Сейчас играет",
    collapse: "Свернуть",
    channel: "Канал АРДИС",
    positionRecording: "Позиция в записи",
    unavailable: "Видео недоступно",
    retry: "Повторить",
    onYouTube: "На YouTube",
    back15: "Назад на 15 секунд",
    forward30: "Вперёд на 30 секунд",
    hiddenWarning: "Видео скрыто. Воспроизведение остановлено.",
    hideWarning: "Если скрыть видео, звук остановится.",
    ardisNote: "Видео с канала издательства АРДИС на YouTube. Если скрыть видео, звук остановится.",
    openAria: "Открыть на YouTube (в новой вкладке)",
    openLink: "Открыть на YouTube",
  },
};

export type Texts = typeof ru;
