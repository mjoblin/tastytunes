import { describe, expect, it } from "vitest";
import { isAnotherStreamer, streamerHost } from "./streamerHost";

describe("the streamer's address as typed", () => {
  it("is the host alone, however it was pasted", () => {
    for (const typed of [
      "192.168.1.42",
      " 192.168.1.42 ",
      "http://192.168.1.42",
      "HTTP://192.168.1.42/",
      "192.168.1.42/",
      "192.168.1.42:80",
      "http://192.168.1.42:80/index.html?x=1",
    ])
      expect(streamerHost(typed)).toBe("192.168.1.42");
    expect(streamerHost("http://streamer.local/")).toBe("streamer.local");
  });

  it("keeps a port of its own, and leaves what holds no host as it was typed", () => {
    expect(streamerHost("127.0.0.1:8123")).toBe("127.0.0.1:8123");
    expect(streamerHost("http://127.0.0.1:8080/")).toBe("127.0.0.1:8080");
    expect(streamerHost("http://")).toBe("http://");
  });
});

describe("the streamer that answers at an address", () => {
  it("is another one only when it says a different udn", () => {
    expect(isAnotherStreamer("bedroom", "kitchen")).toBe(true);
    expect(isAnotherStreamer("Kitchen", "kitchen")).toBe(false);
    expect(isAnotherStreamer("uuid:kitchen", "kitchen")).toBe(false);
  });

  it("is taken as the one meant when either udn isn't known", () => {
    for (const none of [undefined, null, ""]) {
      expect(isAnotherStreamer(none, "kitchen")).toBe(false);
      expect(isAnotherStreamer("bedroom", none)).toBe(false);
    }
  });
});
