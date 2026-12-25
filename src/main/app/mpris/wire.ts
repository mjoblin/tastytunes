/**
 * THE D-BUS WIRE (0.19.0, Linux's media controls): messages as the D-Bus specification lays them
 * out (dbus.freedesktop.org/doc/dbus-specification.html, "Message Protocol"), the few types the
 * media controls use and no others. Pure, so the layout is unit-tested against the specification's
 * own examples; the socket is mpris/bus, what is said over it mpris/player.
 *
 * Every value is aligned to its own size from the start of the message; a message is a header,
 * padded to 8, then its body. Written little-endian; read either way, as the sender says.
 */

/** A value with its own type along, where the protocol leaves the type to the sender. */
export interface Variant {
  sig: string;
  value: unknown;
}
export const variant = (sig: string, value: unknown): Variant => ({ sig, value });

export const CALL = 1;
export const RETURN = 2;
export const ERROR = 3;
export const SIGNAL = 4;
const NO_REPLY = 1;

export interface Message {
  type: number;
  serial: number;
  path?: string;
  iface?: string;
  member?: string;
  error?: string;
  replyTo?: number;
  destination?: string;
  sender?: string;
  signature?: string;
  body?: unknown[];
  /** The caller wants no answer. */
  noReply?: boolean;
}

/** A message past this is none of ours (the specification's own limit is 128 MiB). */
export const MAX_MESSAGE = 4 * 1024 * 1024;

const ALIGN: Record<string, number> = {
  y: 1,
  g: 1,
  v: 1,
  n: 2,
  q: 2,
  b: 4,
  i: 4,
  u: 4,
  s: 4,
  o: 4,
  a: 4,
  x: 8,
  t: 8,
  d: 8,
  "(": 8,
  "{": 8,
};

/** One complete type from the front of a signature: "a{sv}s" gives "a{sv}". */
function firstType(sig: string, at = 0): string {
  const c = sig[at];
  if (c === "a") return c + firstType(sig, at + 1);
  if (c === "(" || c === "{") {
    const close = c === "(" ? ")" : "}";
    let i = at + 1;
    while (i < sig.length && sig[i] !== close) i += firstType(sig, i).length;
    if (sig[i] !== close) throw new Error(`unclosed ${c} in "${sig}"`);
    return sig.slice(at, i + 1);
  }
  if (c === undefined || ALIGN[c] === undefined) throw new Error(`no such type in "${sig}"`);
  return c;
}

/** A signature's complete types, in order. */
export function typesOf(sig: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < sig.length;) {
    const t = firstType(sig, i);
    out.push(t);
    i += t.length;
  }
  return out;
}

const pad = (at: number, to: number): number => (to - (at % to)) % to;

class Writer {
  private parts: Buffer[] = [];
  at = 0;

  put(b: Buffer): void {
    this.parts.push(b);
    this.at += b.length;
  }
  align(to: number): void {
    const n = pad(this.at, to);
    if (n) this.put(Buffer.alloc(n));
  }
  u32(n: number): void {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0);
    this.put(b);
  }
  done(): Buffer {
    return Buffer.concat(this.parts);
  }

  write(type: string, value: unknown): void {
    this.align(ALIGN[type[0]]);
    switch (type[0]) {
      case "y":
        return this.put(Buffer.from([value as number]));
      case "b":
        return this.u32(value ? 1 : 0);
      case "i": {
        const b = Buffer.alloc(4);
        b.writeInt32LE(value as number);
        return this.put(b);
      }
      case "u":
        return this.u32(value as number);
      case "x": {
        const b = Buffer.alloc(8);
        b.writeBigInt64LE(BigInt(value as bigint | number));
        return this.put(b);
      }
      case "t": {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(BigInt(value as bigint | number));
        return this.put(b);
      }
      case "d": {
        const b = Buffer.alloc(8);
        b.writeDoubleLE(value as number);
        return this.put(b);
      }
      case "s":
      case "o": {
        // no string on the bus holds a NUL, and one that did would end the connection
        const b = Buffer.from((value as string).replaceAll("\0", ""), "utf8");
        this.u32(b.length);
        this.put(b);
        return this.put(Buffer.from([0]));
      }
      case "g": {
        const b = Buffer.from(value as string, "latin1");
        this.put(Buffer.from([b.length]));
        this.put(b);
        return this.put(Buffer.from([0]));
      }
      case "v": {
        const { sig, value: inner } = value as Variant;
        this.write("g", sig);
        return this.write(sig, inner);
      }
      case "a": {
        // the length counts the elements, never the padding before the first
        const of = type.slice(1);
        const inside = new Writer();
        const start = this.at + 4 + pad(this.at + 4, ALIGN[of[0]]);
        inside.at = start;
        const items =
          of[0] === "{" && !Array.isArray(value)
            ? Object.entries(value as Record<string, unknown>)
            : (value as unknown[]);
        for (const item of items) inside.write(of, item);
        this.u32(inside.at - start);
        this.align(ALIGN[of[0]]);
        return this.put(inside.done());
      }
      case "(":
      case "{": {
        const fields = typesOf(type.slice(1, -1));
        fields.forEach((f, i) => this.write(f, (value as unknown[])[i]));
        return;
      }
      default:
        throw new Error(`can't write ${type}`);
    }
  }
}

class Reader {
  at: number;
  constructor(
    private readonly b: Buffer,
    at: number,
    private readonly little: boolean,
  ) {
    this.at = at;
  }
  private take(n: number): number {
    const from = this.at;
    if (n < 0 || from + n > this.b.length) throw new Error("cut short");
    this.at += n;
    return from;
  }
  u32(): number {
    this.at += pad(this.at, 4);
    const at = this.take(4);
    return this.little ? this.b.readUInt32LE(at) : this.b.readUInt32BE(at);
  }
  read(type: string): unknown {
    this.at += pad(this.at, ALIGN[type[0]]);
    const le = this.little;
    switch (type[0]) {
      case "y":
        return this.b[this.take(1)];
      case "n": {
        const at = this.take(2);
        return le ? this.b.readInt16LE(at) : this.b.readInt16BE(at);
      }
      case "q": {
        const at = this.take(2);
        return le ? this.b.readUInt16LE(at) : this.b.readUInt16BE(at);
      }
      case "b":
        return this.u32() !== 0;
      case "i": {
        const at = this.take(4);
        return le ? this.b.readInt32LE(at) : this.b.readInt32BE(at);
      }
      case "u":
        return this.u32();
      case "x": {
        const at = this.take(8);
        return le ? this.b.readBigInt64LE(at) : this.b.readBigInt64BE(at);
      }
      case "t": {
        const at = this.take(8);
        return le ? this.b.readBigUInt64LE(at) : this.b.readBigUInt64BE(at);
      }
      case "d": {
        const at = this.take(8);
        return le ? this.b.readDoubleLE(at) : this.b.readDoubleBE(at);
      }
      case "s":
      case "o": {
        const n = this.u32();
        const at = this.take(n + 1);
        return this.b.toString("utf8", at, at + n);
      }
      case "g": {
        const n = this.b[this.take(1)];
        const at = this.take(n + 1);
        return this.b.toString("latin1", at, at + n);
      }
      case "v": {
        const sig = this.read("g") as string;
        return variant(sig, this.read(firstType(sig)));
      }
      case "a": {
        const of = type.slice(1);
        const n = this.u32();
        this.at += pad(this.at, ALIGN[of[0]]);
        const end = this.at + n;
        if (end > this.b.length) throw new Error("cut short");
        const items: unknown[] = [];
        while (this.at < end) items.push(this.read(of));
        return of[0] === "{" ? Object.fromEntries(items as Array<[string, unknown]>) : items;
      }
      case "(":
      case "{":
        return typesOf(type.slice(1, -1)).map((f) => this.read(f));
      default:
        throw new Error(`can't read ${type}`);
    }
  }
}

/** The header's fields: their number on the wire, and their type. */
const FIELDS = [
  ["path", 1, "o"],
  ["iface", 2, "s"],
  ["member", 3, "s"],
  ["error", 4, "s"],
  ["replyTo", 5, "u"],
  ["destination", 6, "s"],
  ["sender", 7, "s"],
  ["signature", 8, "g"],
] as const;

export function encodeMessage(m: Message): Buffer {
  const body = new Writer();
  typesOf(m.signature ?? "").forEach((t, i) => body.write(t, m.body?.[i]));
  const fields = FIELDS.filter(([k]) => m[k] !== undefined && m[k] !== "").map(([k, n, sig]) => [
    n,
    variant(sig, m[k]),
  ]);
  const w = new Writer();
  w.put(Buffer.from(["l".charCodeAt(0), m.type, m.noReply ? NO_REPLY : 0, 1]));
  w.u32(body.at);
  w.u32(m.serial);
  w.write("a(yv)", fields);
  w.align(8);
  return Buffer.concat([w.done(), body.done()]);
}

/** The first whole message in `b` and how many bytes it took; null while more is to come. Throws
 *  on bytes that are no message, after which the stream can't be followed. */
export function decodeMessage(b: Buffer): { message: Message; size: number } | null {
  if (b.length < 16) return null;
  const little = b[0] === "l".charCodeAt(0);
  if (!little && b[0] !== "B".charCodeAt(0)) throw new Error("not a D-Bus message");
  const head = new Reader(b, 4, little);
  const bodyLength = head.u32();
  const serial = head.u32();
  const fieldsLength = head.u32();
  const headerEnd = 16 + fieldsLength;
  const bodyAt = headerEnd + pad(headerEnd, 8);
  const size = bodyAt + bodyLength;
  if (size > MAX_MESSAGE) throw new Error("a message too large");
  if (b.length < size) return null;
  const whole = b.subarray(0, size);
  const message: Message = { type: b[1], serial, noReply: (b[2] & NO_REPLY) !== 0 };
  const fields = new Reader(whole, 12, little).read("a(yv)") as Array<[number, Variant]>;
  for (const [n, v] of fields) {
    const known = FIELDS.find(([, code]) => code === n);
    if (known) (message as unknown as Record<string, unknown>)[known[0]] = v.value;
  }
  const body = new Reader(whole, bodyAt, little);
  message.body = typesOf(message.signature ?? "").map((t) => body.read(t));
  return { message, size };
}
