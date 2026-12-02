import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebouncedSaver } from "./autosave";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A save whose completion the test controls. */
const controlledSave = () => {
  const releases: Array<() => void> = [];
  let running = 0;
  let maxRunning = 0;
  let calls = 0;
  const save = vi.fn(() => {
    calls++;
    running++;
    maxRunning = Math.max(maxRunning, running);
    return new Promise<void>((resolve) => {
      releases.push(() => {
        running--;
        resolve();
      });
    });
  });
  return { save, releases, calls: () => calls, maxRunning: () => maxRunning };
};

describe("createDebouncedSaver", () => {
  it("collapses rapid schedules into one save after the delay", async () => {
    const save = vi.fn(async () => {});
    const saver = createDebouncedSaver(save);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(500);
    saver.schedule();
    saver.schedule();
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush saves at once and the cancelled timer does not save again", async () => {
    const save = vi.fn(async () => {});
    const saver = createDebouncedSaver(save);
    saver.schedule();
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush resolves immediately when nothing is pending", async () => {
    const save = vi.fn(async () => {});
    await createDebouncedSaver(save).flush();
    expect(save).not.toHaveBeenCalled();
  });

  it("never runs two saves at once, and saves what changed while one was running", async () => {
    const control = controlledSave();
    const saver = createDebouncedSaver(control.save, { delayMs: 100 });
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(control.calls()).toBe(1);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(control.calls()).toBe(1); // still waiting on the first
    control.releases[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(control.calls()).toBe(2);
    control.releases[1]();
    await vi.advanceTimersByTimeAsync(0);
    expect(control.maxRunning()).toBe(1);
  });

  it("flush waits for a save that is already running", async () => {
    const control = controlledSave();
    const saver = createDebouncedSaver(control.save, { delayMs: 100 });
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    let flushed = false;
    void saver.flush().then(() => (flushed = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(flushed).toBe(false);
    control.releases[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(flushed).toBe(true);
  });

  it("reports a failed save and keeps working afterwards", async () => {
    const onError = vi.fn();
    const save = vi.fn().mockRejectedValueOnce(new Error("disk full")).mockResolvedValue(undefined);
    const saver = createDebouncedSaver(save, { delayMs: 100, onError });
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(onError).toHaveBeenCalledTimes(1);
    saver.schedule();
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("cancel drops a pending save", async () => {
    const save = vi.fn(async () => {});
    const saver = createDebouncedSaver(save);
    saver.schedule();
    saver.cancel();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
  });
});
