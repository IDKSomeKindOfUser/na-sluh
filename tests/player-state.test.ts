import { expect, test } from "vitest";
import {
  currentTrack,
  initialState,
  type PlayerEvent,
  type PlayerState,
  reduce,
  SPEEDS,
  type Track,
} from "@/player/state";

function makeTrack(id: number, overrides: Partial<Track> = {}): Track {
  return {
    id,
    slug: `track-${id}`,
    show: `Шоу ${id}`,
    title: `Выпуск ${id}`,
    audioUrl: `https://example.test/${id}.mp3`,
    pageUrl: `https://example.test/${id}`,
    durationSeconds: id * 100,
    ...overrides,
  };
}

const first = makeTrack(1);
const second = makeTrack(2);

function play(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    ...initialState,
    status: "playing",
    queue: [first, second],
    index: 0,
    position: 0,
    duration: first.durationSeconds,
    ...overrides,
  };
}

test("начальное состояние плеера выключено и пусто", () => {
  expect(initialState).toEqual({
    status: "off",
    queue: [],
    index: 0,
    position: 0,
    duration: null,
    speed: 1,
    sleep: "off",
    sleepLeft: null,
    asleep: false,
  });
});

test("доступные скорости идут по возрастанию", () => {
  expect(SPEEDS).toEqual([0.75, 1, 1.25, 1.5, 1.75, 2]);
});

test("currentTrack берёт запись по номеру очереди или возвращает null", () => {
  expect(currentTrack(initialState)).toBeNull();
  expect(currentTrack(play({ index: 1 }))).toBe(second);
});

test("open включает запись и берёт длительность из очереди", () => {
  const cases = [makeTrack(3, { durationSeconds: 140 }), makeTrack(4, { durationSeconds: null })];
  for (const track of cases) {
    const state = reduce(initialState, {
      type: "open",
      queue: [track],
      index: 0,
      position: 12,
    });
    expect(state.status).toBe("loading");
    expect(state.queue).toEqual([track]);
    expect(state.index).toBe(0);
    expect(state.position).toBe(12);
    expect(state.duration).toBe(track.durationSeconds);
  }
});

test("open сохраняет скорость и идущий таймер сна и сбрасывает засыпание", () => {
  const state = play({ speed: 1.5, sleep: 30, sleepLeft: 700, asleep: true });
  const next = reduce(state, { type: "open", queue: [second], index: 0, position: 0 });
  expect(next.speed).toBe(1.5);
  expect(next.sleep).toBe(30);
  expect(next.sleepLeft).toBe(700);
  expect(next.asleep).toBe(false);
});

test("open с пустой очередью или чужим номером возвращает тот же объект", () => {
  const state = play();
  const events: PlayerEvent[] = [
    { type: "open", queue: [], index: 0, position: 0 },
    { type: "open", queue: [first, second], index: -1, position: 0 },
    { type: "open", queue: [first, second], index: 2, position: 0 },
  ];
  for (const event of events) {
    expect(reduce(state, event)).toBe(state);
  }
});

test("выключенный плеер не реагирует на waiting, playing и paused", () => {
  const events: PlayerEvent[] = [{ type: "waiting" }, { type: "playing" }, { type: "paused" }];
  for (const event of events) {
    expect(reduce(initialState, event)).toBe(initialState);
  }
});

test("playing переводит загрузку, паузу, конец и ошибку в воспроизведение", () => {
  for (const status of ["loading", "paused", "ended", "failed"] as const) {
    const state = play({ status, asleep: status === "paused" });
    const next = reduce(state, { type: "playing" });
    expect(next.status).toBe("playing");
    expect(next.asleep).toBe(false);
  }
});

test("waiting переводит воспроизведение в загрузку", () => {
  const next = reduce(play(), { type: "waiting" });
  expect(next.status).toBe("loading");
});

test("paused останавливает загрузку и воспроизведение", () => {
  for (const status of ["loading", "playing"] as const) {
    expect(reduce(play({ status }), { type: "paused" }).status).toBe("paused");
  }
});

test("progress обновляет позицию во время воспроизведения", () => {
  const next = reduce(play(), { type: "progress", position: 42, elapsed: 5 });
  expect(next.position).toBe(42);
  expect(next.status).toBe("playing");
  expect(next.sleepLeft).toBeNull();
});

test("progress на паузе обновляет позицию и не убавляет таймер сна", () => {
  const next = reduce(play({ status: "paused", sleep: 15, sleepLeft: 900 }), {
    type: "progress",
    position: 30,
    elapsed: 100,
  });
  expect(next.position).toBe(30);
  expect(next.status).toBe("paused");
  expect(next.sleepLeft).toBe(900);
});

test("progress убавляет таймер сна на реальные секунды без учёта скорости", () => {
  const cases: [15 | 30 | 45, number, number, number, number][] = [
    [15, 900, 1, 120, 780],
    [45, 2700, 2, 100, 2600],
  ];
  for (const [sleep, sleepLeft, speed, elapsed, expected] of cases) {
    const next = reduce(play({ sleep, sleepLeft, speed }), {
      type: "progress",
      position: 10,
      elapsed,
    });
    expect(next.sleepLeft).toBe(expected);
    expect(next.sleep).toBe(sleep);
    expect(next.status).toBe("playing");
  }
});

test("progress при остатке таймера ноль или меньше усыпляет плеер", () => {
  for (const elapsed of [900, 950]) {
    const next = reduce(play({ sleep: 15, sleepLeft: 900 }), {
      type: "progress",
      position: 25,
      elapsed,
    });
    expect(next.status).toBe("paused");
    expect(next.asleep).toBe(true);
    expect(next.sleep).toBe("off");
    expect(next.sleepLeft).toBeNull();
    expect(next.position).toBe(25);
  }
});

test("progress с таймером end не считает обратный отсчёт", () => {
  const next = reduce(play({ sleep: "end", sleepLeft: null }), {
    type: "progress",
    position: 50,
    elapsed: 500,
  });
  expect(next.sleep).toBe("end");
  expect(next.sleepLeft).toBeNull();
  expect(next.status).toBe("playing");
});

test("duration принимает положительное конечное число", () => {
  for (const duration of [120, 12.5]) {
    const next = reduce(play(), { type: "duration", duration });
    expect(next.duration).toBe(duration);
  }
});

test("duration игнорирует ноль, отрицательные значения, NaN и бесконечности", () => {
  const state = play({ duration: 100 });
  for (const duration of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    expect(reduce(state, { type: "duration", duration })).toBe(state);
  }
});

test("seek ограничивает позицию длительностью или началом записи", () => {
  const cases: [number, number | null, number][] = [
    [-30, 100, 0],
    [250, 100, 100],
    [5000, null, 5000],
  ];
  for (const [position, duration, expected] of cases) {
    const next = reduce(play({ duration }), { type: "seek", position });
    expect(next.position).toBe(expected);
    expect(next.status).toBe("playing");
  }
});

test("seek после ended снимает статус ended", () => {
  const next = reduce(play({ status: "ended", position: 0 }), { type: "seek", position: 40 });
  expect(next.position).toBe(40);
  expect(next.status).toBe("paused");
});

test("skip ограничивает позицию длительностью или началом записи", () => {
  const cases: [number, number, number][] = [
    [20, 50, 70],
    [-100, 20, 0],
    [500, 90, 100],
  ];
  for (const [by, start, expected] of cases) {
    const next = reduce(play({ position: start, duration: 100 }), { type: "skip", by });
    expect(next.position).toBe(expected);
    expect(next.status).toBe("playing");
  }
});

test("skip без известной длительности не ограничен сверху", () => {
  const next = reduce(play({ duration: null, position: 10 }), { type: "skip", by: 5000 });
  expect(next.position).toBe(5010);
  expect(next.status).toBe("playing");
});

test("skip после ended снимает статус ended", () => {
  const next = reduce(play({ status: "ended", position: 10 }), { type: "skip", by: -30 });
  expect(next.position).toBe(0);
  expect(next.status).toBe("paused");
});

test("speed принимает каждое значение из SPEEDS", () => {
  for (const speed of SPEEDS) {
    const next = reduce(play({ speed: 1.25 }), { type: "speed", speed });
    expect(next.speed).toBe(speed);
  }
});

test("speed игнорирует значения вне SPEEDS", () => {
  const state = play({ speed: 1 });
  for (const speed of [0, 1.1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(reduce(state, { type: "speed", speed })).toBe(state);
  }
});

test("sleep ставит таймер на 15, 30 и 45 минут и снимает засыпание", () => {
  const cases: [15 | 30 | 45, number][] = [
    [15, 900],
    [30, 1800],
    [45, 2700],
  ];
  for (const [option, left] of cases) {
    const next = reduce(play({ asleep: true }), { type: "sleep", option });
    expect(next.sleep).toBe(option);
    expect(next.sleepLeft).toBe(left);
    expect(next.asleep).toBe(false);
  }
});

test("sleep off и end выключают таймер сна", () => {
  for (const option of ["off", "end"] as const) {
    const next = reduce(play({ sleep: 15, sleepLeft: 500, asleep: true }), {
      type: "sleep",
      option,
    });
    expect(next.sleep).toBe(option);
    expect(next.sleepLeft).toBeNull();
    expect(next.asleep).toBe(false);
  }
});

test("failed переводит любой статус кроме off в ошибку и хранит позицию", () => {
  for (const status of ["loading", "playing", "paused", "ended"] as const) {
    const next = reduce(play({ status, position: 37 }), { type: "failed" });
    expect(next.status).toBe("failed");
    expect(next.position).toBe(37);
  }
});

test("failed не трогает выключенный плеер", () => {
  expect(reduce(initialState, { type: "failed" }).status).toBe("off");
});

test("retry возвращает ошибку в загрузку на той же позиции", () => {
  const next = reduce(play({ status: "failed", position: 63 }), { type: "retry" });
  expect(next.status).toBe("loading");
  expect(next.position).toBe(63);
});

test("ended с таймером end усыпляет плеер в конце записи", () => {
  const cases: [number | null, number, number][] = [
    [100, 20, 100],
    [null, 42, 42],
  ];
  for (const [duration, position, expected] of cases) {
    const state = play({ sleep: "end", sleepLeft: null, duration, position });
    const next = reduce(state, { type: "ended" });
    expect(next.status).toBe("paused");
    expect(next.asleep).toBe(true);
    expect(next.sleep).toBe("off");
    expect(next.position).toBe(expected);
  }
});

test("ended открывает следующую запись очереди с начала", () => {
  const state = play({
    index: 0,
    position: 100,
    duration: 100,
    speed: 1.5,
    sleep: 30,
    sleepLeft: 600,
  });
  const next = reduce(state, { type: "ended" });
  expect(next.index).toBe(1);
  expect(next.status).toBe("loading");
  expect(next.position).toBe(0);
  expect(next.duration).toBe(200);
  expect(next.queue).toEqual([first, second]);
  expect(next.speed).toBe(1.5);
  expect(next.sleep).toBe(30);
  expect(next.sleepLeft).toBe(600);
  expect(next.asleep).toBe(false);
});

test("ended на последней записи переводит плеер в ended", () => {
  const state = play({ index: 1, duration: 200, position: 190 });
  const next = reduce(state, { type: "ended" });
  expect(next.status).toBe("ended");
  expect(next.index).toBe(1);
});

test("next включает следующую запись с нуля", () => {
  const state = play({ index: 0, position: 55 });
  const next = reduce(state, { type: "next" });
  expect(next.index).toBe(1);
  expect(next.position).toBe(0);
  expect(currentTrack(next)).toBe(second);
});

test("next на последней записи возвращает тот же объект", () => {
  const state = play({ index: 1, duration: 200 });
  expect(reduce(state, { type: "next" })).toBe(state);
});

test("previous при позиции больше трёх секунд перематывает в начало с тем же статусом", () => {
  const state = play({ index: 1, duration: 200, position: 10, status: "paused" });
  const next = reduce(state, { type: "previous" });
  expect(next.index).toBe(1);
  expect(next.position).toBe(0);
  expect(next.status).toBe("paused");
});

test("previous при позиции до трёх секунд включает предыдущую запись с начала", () => {
  for (const position of [3, 1]) {
    const state = play({ index: 1, duration: 200, position });
    const next = reduce(state, { type: "previous" });
    expect(next.index).toBe(0);
    expect(next.position).toBe(0);
    expect(currentTrack(next)).toBe(first);
  }
});

test("previous на первой записи ставит позицию в ноль", () => {
  const state = play({ index: 0, position: 2 });
  const next = reduce(state, { type: "previous" });
  expect(next.index).toBe(0);
  expect(next.position).toBe(0);
});

test("close сбрасывает плеер и сохраняет скорость", () => {
  const state = play({ speed: 1.75, index: 1, position: 40, sleep: 15, sleepLeft: 400 });
  const next = reduce(state, { type: "close" });
  expect(next).toEqual({ ...initialState, speed: 1.75 });
});

test("reduce не меняет исходное состояние", () => {
  const state = play({ position: 20, sleep: 15, sleepLeft: 900 });
  const snapshot = structuredClone(state);
  reduce(state, { type: "progress", position: 60, elapsed: 100 });
  reduce(state, { type: "open", queue: [second], index: 0, position: 0 });
  reduce(state, { type: "close" });
  expect(state).toEqual(snapshot);
});

test("конец выпуска после сработавшего таймера не включает следующий", () => {
  const ending = play({ index: 0, duration: 900, position: 899, sleep: 15, sleepLeft: 1 });
  const slept = reduce(ending, { type: "progress", position: 900, elapsed: 1 });
  const next = reduce(slept, { type: "ended" });
  expect(next.index).toBe(0);
  expect(next.status).toBe("paused");
  expect(next.asleep).toBe(true);
});

test("ended на паузе ничего не меняет: так Firefox отвечает на перемотку в конец", () => {
  const paused = play({ status: "paused", sleep: "end", position: 100, duration: 100 });
  expect(reduce(paused, { type: "ended" })).toBe(paused);
});
