import { createConnection, type Socket } from "node:net";
import { CALL, decodeMessage, encodeMessage, ERROR, RETURN, SIGNAL, type Message } from "./wire";

/**
 * THE SESSION BUS (0.19.0): a connection to the desktop's own message bus, where Linux's media
 * controls find what is playing (mpris/player). Said who we are (EXTERNAL: the user's own id, which
 * the bus checks against the socket), then Hello, then messages both ways. No bus here (a bare
 * console, a container) is an ordinary answer: `open` rejects and the caller goes without.
 */

const BUS = "org.freedesktop.DBus";
const BUS_PATH = "/org/freedesktop/DBus";
/** How long the bus may take over anything asked of it. */
const ANSWER_MS = 5_000;

/** What another program asked of us, and its answer: the values with their types, or an error. */
export type Answer =
  { signature?: string; body?: unknown[] } | { error: string; text: string } | null;

/** The sockets the session's bus may be listening on, from its address (the specification's
 *  "Server Addresses"), or its usual place where no address is given. */
export function busSockets(env: Record<string, string | undefined>): string[] {
  const address =
    env["DBUS_SESSION_BUS_ADDRESS"] ||
    (env["XDG_RUNTIME_DIR"] ? `unix:path=${env["XDG_RUNTIME_DIR"]}/bus` : "");
  return address.split(";").flatMap((one) => {
    if (!one.startsWith("unix:")) return [];
    const parts = new Map(
      one
        .slice("unix:".length)
        .split(",")
        .map((p) => {
          const at = p.indexOf("=");
          return [p.slice(0, at), unescaped(p.slice(at + 1))] as const;
        }),
    );
    const path = parts.get("path");
    const abstract = parts.get("abstract");
    // an abstract socket has no file: its name starts with a NUL
    return path ? [path] : abstract ? [`\0${abstract}`] : [];
  });
}

const unescaped = (v: string): string =>
  v.replace(/%([0-9a-f]{2})/gi, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)));

export class SessionBus {
  private serial = 0;
  private buffer: Buffer = Buffer.alloc(0);
  private waiting = new Map<number, (m: Message) => void>();
  private ended = false;
  /** Another program calls a method of ours: its answer, or null when it isn't one we have. */
  onCall: (m: Message) => Answer = () => null;
  /** The bus went away (a logout), or said something that couldn't be followed. */
  onEnd: (why: string) => void = () => {};

  private constructor(private readonly socket: Socket) {}

  /** Connects and says hello, trying each socket in turn. */
  static async open(sockets: readonly string[], uid: number): Promise<SessionBus> {
    let why = "no session bus here";
    for (const path of sockets) {
      try {
        const socket = await connect(path);
        try {
          await sayWho(socket, uid);
          const bus = new SessionBus(socket);
          bus.listen();
          await bus.ask("Hello");
          return bus;
        } catch (e) {
          socket.destroy();
          throw e;
        }
      } catch (e) {
        why = (e as Error).message;
      }
    }
    throw new Error(why);
  }

  /** Asks the bus itself something (its Hello, a name) and gives the answer's values. */
  async ask(member: string, signature = "", body: unknown[] = []): Promise<unknown[]> {
    const serial = this.next();
    const answer = new Promise<Message>((resolve, reject) => {
      const late = setTimeout(() => {
        this.waiting.delete(serial);
        reject(new Error(`the bus didn't answer ${member}`));
      }, ANSWER_MS);
      this.waiting.set(serial, (m) => {
        clearTimeout(late);
        resolve(m);
      });
    });
    this.send({
      type: CALL,
      serial,
      path: BUS_PATH,
      iface: BUS,
      member,
      destination: BUS,
      signature,
      body,
    });
    const m = await answer;
    if (m.type === ERROR)
      throw new Error(`${member}: ${typeof m.body?.[0] === "string" ? m.body[0] : m.error}`);
    return m.body ?? [];
  }

  /** Tells whoever listens that something changed. */
  signal(path: string, iface: string, member: string, signature: string, body: unknown[]): void {
    this.send({ type: SIGNAL, serial: this.next(), path, iface, member, signature, body });
  }

  close(): void {
    this.ended = true;
    this.socket.end();
    // a bus that never closes its side doesn't keep the socket
    this.socket.destroySoon();
  }

  private next(): number {
    this.serial = (this.serial % 0x7fffffff) + 1;
    return this.serial;
  }

  private send(m: Message): void {
    if (!this.ended && this.socket.writable) this.socket.write(encodeMessage(m));
  }

  private listen(): void {
    this.socket.on("data", (d: Buffer) => {
      if (this.ended) return;
      this.buffer = this.buffer.length ? Buffer.concat([this.buffer, d]) : d;
      try {
        for (;;) {
          const got = decodeMessage(this.buffer);
          if (!got) return;
          this.buffer = this.buffer.subarray(got.size);
          this.heard(got.message);
        }
      } catch (e) {
        this.end(`the bus said something unreadable: ${(e as Error).message}`);
      }
    });
    this.socket.on("error", (e) => this.end(e.message));
    this.socket.on("close", () => this.end("the bus closed"));
  }

  private end(why: string): void {
    if (this.ended) return;
    this.ended = true;
    this.socket.destroy();
    this.onEnd(why);
  }

  private heard(m: Message): void {
    if (m.type === RETURN || m.type === ERROR) {
      const waiting = m.replyTo === undefined ? undefined : this.waiting.get(m.replyTo);
      if (m.replyTo !== undefined) this.waiting.delete(m.replyTo);
      waiting?.(m);
      return;
    }
    if (m.type !== CALL) return;
    const answer = this.onCall(m) ?? {
      error: `${BUS}.Error.UnknownMethod`,
      text: `No ${m.member ?? "method"} here`,
    };
    if (m.noReply) return;
    const reply = { serial: this.next(), replyTo: m.serial, destination: m.sender };
    if ("error" in answer)
      this.send({
        ...reply,
        type: ERROR,
        error: answer.error,
        signature: "s",
        body: [answer.text],
      });
    else this.send({ ...reply, type: RETURN, ...answer });
  }
}

function connect(path: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ path });
    socket.once("error", reject);
    socket.once("connect", () => {
      socket.off("error", reject);
      resolve(socket);
    });
  });
}

/** The bus's own handshake, in lines of text, before the first message. */
function sayWho(socket: Socket, uid: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let said = "";
    const done = (e?: Error): void => {
      clearTimeout(late);
      socket.off("data", hear);
      socket.off("error", done);
      socket.off("close", closed);
      if (e) reject(e);
      else resolve();
    };
    const closed = (): void => done(new Error("the bus closed the connection"));
    const late = setTimeout(() => done(new Error("the bus didn't answer")), ANSWER_MS);
    const hear = (d: Buffer): void => {
      said += d.toString("latin1");
      if (!said.includes("\r\n")) return;
      if (!said.startsWith("OK ")) return done(new Error("the bus wouldn't have us"));
      socket.write("BEGIN\r\n");
      done();
    };
    socket.on("data", hear);
    socket.on("error", done);
    socket.on("close", closed);
    socket.write(`\0AUTH EXTERNAL ${Buffer.from(String(uid)).toString("hex")}\r\n`);
  });
}
