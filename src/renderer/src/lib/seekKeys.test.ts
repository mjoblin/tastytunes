import { describe, expect, it } from "vitest";
import { SEEK_TARGET_MS, seekKeys } from "./seekKeys";

const at = (secs: number, track = "1|Song"): Parameters<ReturnType<typeof seekKeys>>[1] => ({
  track,
  secs,
  duration: 300,
});

describe("where a seek key lands", () => {
  it("steps from the playhead, and on from the last press while its seek is answered", () => {
    const step = seekKeys();
    expect(step(10, at(130), 0)).toBe(140);
    // nothing reported since, then the position of 0 a seek is answered with
    expect(step(10, at(130), 200)).toBe(150);
    expect(step(10, at(0), 400)).toBe(160);
    expect(step(-10, at(0), 600)).toBe(150);
  });

  it("steps from the playhead again once the last press is old, or another track plays", () => {
    const step = seekKeys();
    step(10, at(130), 0);
    expect(step(10, at(142), SEEK_TARGET_MS)).toBe(152);
    expect(step(10, at(3, "2|Next"), SEEK_TARGET_MS + 100)).toBe(13);
  });

  it("never goes before the start", () => {
    const step = seekKeys();
    expect(step(-10, at(4), 0)).toBe(0);
    expect(step(-10, at(4), 200)).toBe(0);
    expect(step(10, at(0), 400)).toBe(10);
  });

  it("asks for the next track once, however long the key is held at the end", () => {
    const step = seekKeys();
    expect(step(10, at(285), 0)).toBe(295);
    expect(step(10, at(285), 200)).toBe(305);
    for (let now = 400; now < 4000; now += 200) expect(step(10, at(285), now)).toBeNull();
    // the next track plays: the key goes on in it
    expect(step(10, at(0, "2|Next"), 4000)).toBe(10);
    // and back from the end is still a step back
    step(300, at(0, "2|Next"), 4200);
    expect(step(-20, at(0, "2|Next"), 4400)).toBe(290);
  });
});
