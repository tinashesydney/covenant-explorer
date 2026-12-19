import { expect, test } from "vitest";
import { createStudyLoadController } from "../src/lib/load-controller";

test("a newer study load aborts the previous one", () => {
  const loads = createStudyLoadController();
  const first = loads.start();
  const second = loads.start();
  expect(first.signal.aborted).toBe(true);
  expect(second.signal.aborted).toBe(false);
  expect(loads.isCurrent(first.id)).toBe(false);
  expect(loads.isCurrent(second.id)).toBe(true);
  loads.abort();
  expect(second.signal.aborted).toBe(true);
  expect(loads.isCurrent(second.id)).toBe(false);
});

test("only the latest study load commits", async () => {
  const loads = createStudyLoadController();
  const committed: string[] = [];

  async function load(name: string, delay: number) {
    const op = loads.start();
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (!loads.isCurrent(op.id) || op.signal.aborted) return;
    committed.push(name);
  }

  const slow = load("slow", 40);
  const fast = load("fast", 5);
  await Promise.all([slow, fast]);
  expect(committed).toEqual(["fast"]);
});
