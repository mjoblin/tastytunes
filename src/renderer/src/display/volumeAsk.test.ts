import { describe, expect, it } from "vitest";
import { VOLUME_COUNT_MAX, type DisplayControlAnswer } from "@shared/displayControl";
import { BUSY_MS, HOLD_MS, SEND_MS, volumeAsk } from "./volumeAsk";

/** A clock the test moves, timers that fire as it passes them, and posts it answers by hand. */
function rig(level: number | null = 20, limit: number | null = 40) {
  let t = 0;
  const timers: Array<{ at: number; fn: () => void; off: boolean }> = [];
  const posts: Array<{ up: boolean; count: number; answer(a: DisplayControlAnswer | null): void }> =
    [];
  const ask = volumeAsk(level, limit, {
    send: (up, count) =>
      new Promise((answer) => {
        posts.push({ up, count, answer });
      }),
    heard: () => {},
    now: () => t,
    later: (fn, ms) => {
      const timer = { at: t + ms, fn, off: false };
      timers.push(timer);
      return () => void (timer.off = true);
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const pass = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter((x) => !x.off && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = next.at;
      next.off = true;
      next.fn();
      await settle();
    }
    t = end;
  };
  const answer = async (a: DisplayControlAnswer | null = { done: true }) => {
    posts.find((p) => p.answer)!.answer(a);
    posts.splice(
      posts.findIndex((p) => p.answer),
      1,
    );
    await settle();
  };
  return { ask, posts, pass, answer };
}

describe("the volume a finger asks for", () => {
  it("draws the asked level at once, and sends what is owed in one post", () => {
    const { ask, posts } = rig();
    ask.press();
    ask.bump(3);
    expect(ask.asked()).toBe(23);
    expect(posts.map((p) => [p.up, p.count])).toEqual([[true, 3]]);
    // turned on while the post is on its way: drawn, owed, not sent yet
    ask.bump(4);
    expect(ask.asked()).toBe(27);
    expect(ask.owed()).toBe(4);
    expect(posts).toHaveLength(1);
  });

  it("sends at most every SEND_MS, the next once the last is answered, never more than the most in one", async () => {
    const { ask, posts, pass, answer } = rig(10, 100);
    ask.press();
    ask.bump(25);
    expect(posts[0].count).toBe(VOLUME_COUNT_MAX);
    await answer();
    expect(posts).toHaveLength(0);
    await pass(SEND_MS);
    expect(posts.map((p) => p.count)).toEqual([VOLUME_COUNT_MAX]);
    await answer();
    await pass(SEND_MS);
    expect(posts.map((p) => p.count)).toEqual([5]);
    await answer();
    expect(ask.owed()).toBe(0);
  });

  it("holds the asked level between nothing and the limit", () => {
    const { ask, posts } = rig(38, 40);
    ask.bump(9);
    expect(ask.asked()).toBe(40);
    expect(posts.map((p) => [p.up, p.count])).toEqual([[true, 2]]);
    const low = rig(2, 40);
    low.ask.bump(-9);
    expect(low.ask.asked()).toBe(0);
    expect(low.posts.map((p) => [p.up, p.count])).toEqual([[false, 2]]);
  });

  it("after the lift holds the asked level until the streamer reports exactly it, never stepping back", async () => {
    const { ask, answer } = rig(20, 40);
    ask.press();
    ask.bump(5);
    await answer();
    ask.lift();
    // a report of a step on the way is not the ask: the drawn level stays
    ask.report(23, 40);
    expect(ask.asked()).toBe(25);
    ask.report(25, 40);
    expect(ask.asked()).toBeNull();
  });

  it("lets the asked level go HOLD_MS after the lift when the streamer never reports it", async () => {
    const { ask, answer, pass } = rig(20, 40);
    ask.press();
    ask.bump(2);
    await answer();
    ask.lift();
    await pass(HOLD_MS - 1);
    expect(ask.asked()).toBe(22);
    await pass(1);
    expect(ask.asked()).toBeNull();
  });

  it("keeps the ask while a finger is down, whatever the streamer reports", async () => {
    const { ask, answer } = rig(20, 40);
    ask.press();
    ask.bump(2);
    await answer();
    ask.report(22, 40);
    expect(ask.asked()).toBe(22);
    expect(ask.held()).toBe(true);
  });

  it("waits out a busy answer and sends what is owed as it then stands", async () => {
    const { ask, posts, pass, answer } = rig(20, 40);
    ask.bump(3);
    await answer({ refused: "busy" });
    ask.bump(2);
    expect(posts).toHaveLength(0);
    await pass(BUSY_MS - 1);
    expect(posts).toHaveLength(0);
    await pass(1);
    expect(posts.map((p) => [p.up, p.count])).toEqual([[true, 5]]);
  });

  it("owes no more than went after an answer that isn't done", async () => {
    const { ask, answer } = rig(20, 40);
    ask.press();
    ask.bump(3);
    await answer({ refused: "volume" });
    expect(ask.owed()).toBe(0);
    expect(ask.asked()).toBe(20);
  });

  it("takes a step up never answered for done, and a step down for not, so it never ends louder than it says", async () => {
    // the app did the 8 steps and its answer was lost: the streamer is at 28
    const up = rig(20, 100);
    up.ask.press();
    up.ask.bump(8);
    await up.answer(null);
    expect(up.ask.asked()).toBe(28);
    expect(up.ask.owed()).toBe(0);
    // the finger pushes on by two: two more are sent, never the eight again
    up.ask.bump(2);
    await up.pass(SEND_MS);
    expect(up.posts.map((p) => [p.up, p.count])).toEqual([[true, 2]]);
    expect(up.ask.asked()).toBe(30);
    // down: said to be where it was, whether or not it went
    const down = rig(20, 100);
    down.ask.press();
    down.ask.bump(-8);
    await down.answer(null);
    expect(down.ask.asked()).toBe(20);
    expect(down.ask.owed()).toBe(0);
  });

  it("forgets an answer from before a close, and sends nothing more", async () => {
    const { ask, posts, answer, pass } = rig(20, 40);
    ask.press();
    ask.bump(3);
    ask.bump(4);
    ask.close();
    await answer();
    await pass(SEND_MS * 4);
    expect(posts).toHaveLength(0);
    expect(ask.asked()).toBeNull();
  });

  it("on Control Bus sends the steps as they are turned, drawing nothing in the report's place", () => {
    const { ask, posts } = rig(null, null);
    ask.press();
    ask.bump(2);
    expect(ask.asked()).toBeNull();
    expect(posts.map((p) => [p.up, p.count])).toEqual([[true, 2]]);
  });
});
