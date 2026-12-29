import { describe, expect, it } from "vitest";
import { allowed, localOnly, privateAddress, streamerCommand, v6Groups } from "./fetchGuard";

describe("v6Groups", () => {
  it("reads the compressed, dotted and expanded forms alike", () => {
    const mapped = [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1];
    expect(v6Groups("::ffff:7f00:1")).toEqual(mapped);
    expect(v6Groups("::ffff:127.0.0.1")).toEqual(mapped);
    expect(v6Groups("0:0:0:0:0:ffff:7f00:1")).toEqual(mapped);
    expect(v6Groups("::")).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(v6Groups("fe80::1%en0")).toEqual([0xfe80, 0, 0, 0, 0, 0, 0, 1]);
  });

  it("refuses what is not an address", () => {
    expect(v6Groups("1::2::3")).toBeNull();
    expect(v6Groups("gggg::1")).toBeNull();
    expect(v6Groups("1:2:3:4:5:6:7")).toBeNull();
    expect(v6Groups("::ffff:300.0.0.1")).toBeNull();
  });
});

describe("streamerCommand", () => {
  it("knows a StreamMagic command however its path is spelled", () => {
    for (const path of [
      "/smoip/zone/state?volume_percent=100",
      "/SMOIP/zone/state",
      "//smoip/zone/state",
      "/%73moip/zone/state",
      "/%2573moip/zone/state",
      "/a/../smoip/zone/state",
      "/x%2f..%2fsmoip/zone/state",
      "/smoip;a=1/zone/state",
    ])
      expect(streamerCommand(new URL(`http://192.168.1.5${path}`)), path).toBe(true);
  });

  it("is no picture's address, a cover named for it or one it can't decode included", () => {
    for (const path of ["/art/12.jpg", "/art/smoip.jpg", "/art?u=/smoip/zone", "/art/%zz.jpg"])
      expect(streamerCommand(new URL(`http://192.168.1.5${path}`)), path).toBe(false);
  });
});

describe("privateAddress", () => {
  it("judges IPv4 by its ranges", () => {
    expect(privateAddress("127.0.0.1")).toBe(true);
    expect(privateAddress("192.168.1.45")).toBe(true);
    expect(privateAddress("10.1.2.3")).toBe(true);
    expect(privateAddress("169.254.1.1")).toBe(true);
    expect(privateAddress("224.0.0.1")).toBe(true);
    expect(privateAddress("8.8.8.8")).toBe(false);
  });

  it("judges an IPv4 address carried in IPv6 as that address, in every spelling", () => {
    // a bypass: the URL parser writes [::ffff:127.0.0.1] this way
    expect(privateAddress("::ffff:7f00:1")).toBe(true);
    expect(privateAddress("::ffff:127.0.0.1")).toBe(true);
    expect(privateAddress("0:0:0:0:0:ffff:c0a8:322d")).toBe(true);
    expect(privateAddress("::7f00:1")).toBe(true);
    expect(privateAddress("64:ff9b::7f00:1")).toBe(true);
    expect(privateAddress("::ffff:808:808")).toBe(false);
    expect(privateAddress("64:ff9b::808:808")).toBe(false);
  });

  it("judges IPv6 by its ranges", () => {
    expect(privateAddress("::1")).toBe(true);
    expect(privateAddress("::")).toBe(true);
    expect(privateAddress("fd12:3456::1")).toBe(true);
    expect(privateAddress("fe80::1")).toBe(true);
    expect(privateAddress("ff02::1")).toBe(true);
    expect(privateAddress("2606:4700:4700::1111")).toBe(false);
  });

  it("counts an address it cannot read as private", () => {
    expect(privateAddress("not-an-address")).toBe(true);
  });
});

describe("allowed", () => {
  const none = (): boolean => false;
  const resolveTo =
    (...addresses: string[]) =>
    (): Promise<{ address: string }[]> =>
      Promise.resolve(addresses.map((address) => ({ address })));

  it("refuses a loopback address written as IPv4-mapped IPv6", async () => {
    expect(await allowed(new URL("http://[::ffff:127.0.0.1]:8123/art"), none)).toBe(false);
    expect(await allowed(new URL("http://[::ffff:7f00:1]/"), none)).toBe(false);
    expect(await allowed(new URL("http://[::1]/"), none)).toBe(false);
  });

  it("lets a trusted host on the local network through, and no other", async () => {
    const nas = (h: string): boolean => h === "192.168.1.101";
    expect(await allowed(new URL("http://192.168.1.101:9790/aa/1/cover.jpg"), nas)).toBe(true);
    expect(await allowed(new URL("http://192.168.1.102/x.jpg"), nas)).toBe(false);
  });

  it("refuses other schemes and local names", async () => {
    expect(await allowed(new URL("file:///etc/passwd"), none)).toBe(false);
    expect(await allowed(new URL("ftp://example.com/x.jpg"), none)).toBe(false);
    expect(await allowed(new URL("http://localhost/x.jpg"), none)).toBe(false);
    expect(await allowed(new URL("http://nas.local/x.jpg"), none)).toBe(false);
    expect(await allowed(new URL("http://nas/x.jpg"), none)).toBe(false);
  });

  it("checks what a name resolves to", async () => {
    const url = new URL("https://art.example.com/cover.jpg");
    expect(await allowed(url, none, resolveTo("93.184.216.34"))).toBe(true);
    expect(await allowed(url, none, resolveTo("10.0.0.5"))).toBe(false);
    expect(await allowed(url, none, resolveTo("93.184.216.34", "::ffff:7f00:1"))).toBe(false);
    expect(await allowed(url, none, resolveTo())).toBe(false);
  });
});

describe("localOnly", () => {
  it("is a private address or a name only the local network has", () => {
    expect(localOnly("192.168.1.101")).toBe(true);
    expect(localOnly("10.0.0.4")).toBe(true);
    expect(localOnly("localhost")).toBe(true);
    expect(localOnly("nas.local")).toBe(true);
    expect(localOnly("minimserver")).toBe(true);
  });
  it("is not a public address or a dotted public name", () => {
    expect(localOnly("8.8.8.8")).toBe(false);
    expect(localOnly("upload.wikimedia.org")).toBe(false);
  });
});

describe("the edges of what is private", () => {
  // each range by its first and last address, and the public ones either side of it
  it.each([
    ["0.0.0.0", "0.255.255.255", null, "1.0.0.0"],
    ["10.0.0.0", "10.255.255.255", "9.255.255.255", "11.0.0.0"],
    ["100.64.0.0", "100.127.255.255", "100.63.255.255", "100.128.0.0"],
    ["127.0.0.0", "127.255.255.255", "126.255.255.255", "128.0.0.0"],
    ["169.254.0.0", "169.254.255.255", "169.253.255.255", "169.255.0.0"],
    ["172.16.0.0", "172.31.255.255", "172.15.255.255", "172.32.0.0"],
    ["192.168.0.0", "192.168.255.255", "192.167.255.255", "192.169.0.0"],
    ["224.0.0.0", "255.255.255.255", "223.255.255.255", null],
  ])("%s to %s, and no further", (first, last, before, after) => {
    expect([first, last].map(privateAddress)).toEqual([true, true]);
    for (const ip of [before, after]) if (ip) expect(privateAddress(ip), ip).toBe(false);
  });

  it("and of IPv6's own", () => {
    for (const ip of ["fc00::", "fdff::1", "fe80::", "febf::1", "fec0::1", "feff::1", "ff00::"])
      expect(privateAddress(ip), ip).toBe(true);
    for (const ip of ["fbff::1", "fe7f::1", "2001:db8:ffff::1", "64:ff9c::7f00:1", "64:ff9b:1::1"])
      expect(privateAddress(ip), ip).toBe(false);
    // a zero group among the first six is no IPv4 address carried
    expect(privateAddress("0:0:0:0:1:0:7f00:1")).toBe(false);
    expect(privateAddress("0:0:0:0:0:1:7f00:1")).toBe(false);
  });
});

describe("a name that can't be looked up", () => {
  const none = (): boolean => false;
  it("is not fetched, and an address on the internet needs no looking up", async () => {
    const fail = (): Promise<never> => Promise.reject(new Error("no such name"));
    expect(await allowed(new URL("https://art.example.com/a.jpg"), none, fail)).toBe(false);
    expect(await allowed(new URL("https://8.8.8.8/a.jpg"), none, fail)).toBe(true);
    expect(await allowed(new URL("https://[2606:4700::1]/a.jpg"), none, fail)).toBe(true);
  });
  it("a trusted IPv6 host is asked about by its address, without its brackets", async () => {
    const asked: string[] = [];
    const trust = (h: string): boolean => (asked.push(h), true);
    expect(await allowed(new URL("http://[fd12::1]/a.jpg"), trust)).toBe(true);
    expect(asked).toEqual(["fd12::1"]);
  });
});
