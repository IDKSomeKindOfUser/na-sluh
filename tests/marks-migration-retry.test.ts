import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { LEGACY_KEY, MIGRATED_KEY, SHELF_KEY } from "@/marks/store";

const harness = vi.hoisted(() => ({ cleanups: [] as Array<() => void> }));

vi.mock("react", () => ({
  useSyncExternalStore: (
    subscribe: (onChange: () => void) => () => void,
    getSnapshot: () => unknown,
  ) => {
    harness.cleanups.push(subscribe(() => {}));
    return getSnapshot();
  },
}));

const legacy = JSON.stringify({ Дюна: "want" });
const slugs = { Дюна: "dune" };

function makeStorage(initial: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(initial));
}

function okResponse(body: Record<string, string>): Response {
  return { ok: true, status: 200, json: async () => body } as unknown as Response;
}

async function settle(): Promise<void> {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
}

async function mountShelf() {
  const { useShelf } = await import("@/marks/use-shelf");
  // biome-ignore lint/correctness/useHookAtTopLevel: the hook is called through a test harness, not a component
  const state = useShelf();
  const cleanup = harness.cleanups.pop();
  if (cleanup === undefined) throw new Error("Подписка не создана");
  return { state, unmount: cleanup };
}

let data: Map<string, string>;

beforeEach(() => {
  vi.resetModules();
  harness.cleanups.length = 0;
  data = makeStorage({ [LEGACY_KEY]: legacy });
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => {
        data.set(key, value);
      },
    },
    addEventListener() {
      // The shelf listens for storage only.
    },
    removeEventListener() {
      // The shelf listens for storage only.
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  harness.cleanups.length = 0;
});

test("после сбоя загрузки адресов следующее монтирование снова запрашивает перенос", async () => {
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new Error("Нет связи"))
    .mockResolvedValue(okResponse(slugs));
  vi.stubGlobal("fetch", fetchMock);

  const first = await mountShelf();
  await settle();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(data.get(MIGRATED_KEY)).toBeUndefined();
  first.unmount();

  const second = await mountShelf();
  await settle();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(data.get(MIGRATED_KEY)).toBe("1");
  expect(JSON.parse(data.get(SHELF_KEY) ?? "{}").marks).toEqual({ dune: "want" });
  second.unmount();
});

test("после успешного переноса следующее монтирование не запрашивает адреса снова", async () => {
  const fetchMock = vi.fn(async () => okResponse(slugs));
  vi.stubGlobal("fetch", fetchMock);

  const first = await mountShelf();
  await settle();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(data.get(MIGRATED_KEY)).toBe("1");
  expect(JSON.parse(data.get(SHELF_KEY) ?? "{}").marks).toEqual({ dune: "want" });
  first.unmount();

  const second = await mountShelf();
  await settle();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  second.unmount();
});
