import { describe, expect, it } from "vitest";
import { CALL, decodeMessage, encodeMessage, typesOf, variant, type Message } from "./wire";

// The D-Bus layout, against the specification's own words and examples: each value aligned to its
// size from the message's start, an array's length counting its elements and never the padding.
const call = (signature: string, body: unknown[]): Message => ({
  type: CALL,
  serial: 7,
  path: "/a",
  member: "M",
  signature,
  body,
});
const back = (m: Message): Message => decodeMessage(encodeMessage(m))!.message;
/** A message's body alone, as bytes. */
const bodyOf = (signature: string, body: unknown[]): number[] => {
  const b = encodeMessage(call(signature, body));
  return [...b.subarray(b.length - b.readUInt32LE(4))];
};

describe("a D-Bus message", () => {
  it("is laid out as the specification says", () => {
    const b = encodeMessage({ type: CALL, serial: 1, path: "/", member: "Hi" });
    // little-endian, a call, no flags, version 1; no body; serial 1; the fields' 25 bytes: the path
    // (1, "o"), the padding to 8, then the member (3, "s"); then the header's own padding to 8
    expect([...b]).toEqual([
      ...[0x6c, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 27, 0, 0, 0],
      ...[1, 1, 0x6f, 0, 1, 0, 0, 0, 0x2f, 0, 0, 0, 0, 0, 0, 0],
      ...[3, 1, 0x73, 0, 2, 0, 0, 0, 0x48, 0x69, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it("counts an array's elements in its length, never the padding before them", () => {
    // the specification's own example: an array of one 64-bit 5
    expect(bodyOf("ax", [[5n]])).toEqual([8, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0]);
    // and an empty one keeps the padding
    expect(bodyOf("ax", [[]])).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("comes back as it went, strings in any language and values of any type among them", () => {
    const body = [
      "org.mpris.MediaPlayer2.Player",
      {
        Metadata: variant("a{sv}", {
          "xesam:title": variant("s", "Três 音楽"),
          "xesam:artist": variant("as", ["The Cure", ""]),
          "mpris:length": variant("x", 156_000_000n),
        }),
        CanSeek: variant("b", true),
        Rate: variant("d", 1.5),
      },
      [],
    ];
    const m = back({ ...call("sa{sv}as", body), iface: "i.F", destination: ":1.2" });
    expect(m).toMatchObject({ type: CALL, serial: 7, iface: "i.F", destination: ":1.2" });
    expect(m.body).toEqual(body);
    expect(
      back(call("a(yv)yoxtiu", [[[3, variant("g", "a{sv}")]], 9, "/x", -5n, 6n, -7, 8])),
    ).toEqual(
      expect.objectContaining({ body: [[[3, variant("g", "a{sv}")]], 9, "/x", -5n, 6n, -7, 8] }),
    );
  });

  it("is read from a big-endian sender too", () => {
    const b = Buffer.from([
      ...[0x42, 2, 1, 1, 0, 0, 0, 4, 0, 0, 0, 9, 0, 0, 0, 15],
      ...[5, 1, 0x75, 0, 0, 0, 0, 3, 8, 1, 0x67, 0, 1, 0x75, 0, 0],
      ...[0, 0, 0, 42],
    ]);
    expect(decodeMessage(b)).toEqual({
      message: { type: 2, serial: 9, replyTo: 3, signature: "u", noReply: true, body: [42] },
      size: 36,
    });
  });

  it("waits for the rest of a message cut short, and takes two that come together one at a time", () => {
    const one = encodeMessage(call("s", ["one"]));
    const two = encodeMessage(call("s", ["two"]));
    for (let n = 0; n < one.length; n++) expect(decodeMessage(one.subarray(0, n))).toBeNull();
    const both = Buffer.concat([one, two]);
    const first = decodeMessage(both)!;
    expect(first.message.body).toEqual(["one"]);
    expect(decodeMessage(both.subarray(first.size))!.message.body).toEqual(["two"]);
  });

  it("is refused when it is no message, or larger than any of ours", () => {
    expect(() => decodeMessage(Buffer.alloc(16, 0x41))).toThrow("not a D-Bus message");
    const huge = encodeMessage(call("s", ["x"]));
    huge.writeUInt32LE(0x7000_0000, 4);
    expect(() => decodeMessage(huge)).toThrow("too large");
  });

  it("splits a signature into its types", () => {
    expect(typesOf("sa{sv}as(ix)")).toEqual(["s", "a{sv}", "as", "(ix)"]);
    expect(() => typesOf("a{sv")).toThrow();
  });
});
