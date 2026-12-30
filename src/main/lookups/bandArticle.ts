import { nameKey } from "@shared/keys";

/**
 * WHO WAS IN A BAND, AS ITS WIKIPEDIA ARTICLE LISTS THEM (0.20.0, the Liner Notes band chart): the
 * members section of an article's own text, or of the separate list a long-lived band has ("List of
 * the Cure band members"), read as people with their years and instruments. An article keeps them as
 * a bulleted list ("Name – guitar, backing vocals (1988–2003, 2009–present)") or as a table with a
 * column each for the name, the years and the instruments; both are read here, pure, and what fits
 * neither is left out rather than guessed.
 *
 * Only the band is read: a heading for anyone beside it (touring, session, guests, collaborators),
 * or one that is about anything but its members, ends the reading until the next that is.
 */

/** A stretch of years someone was in the band, written as MusicBrainz writes dates, with what they
 *  played in it where the article says so apart. */
export interface ArticleStint {
  begin: string;
  end: string | null;
  roles: string[];
}

/** Someone the article lists as a member. */
export interface ArticleMember {
  name: string;
  /** The article their name links to, or null for a name in plain words. */
  article: string | null;
  /** What else they are called there: a stage name in quotes, the title of their own article. */
  aliases: string[];
  /** What they play, the main one first. */
  roles: string[];
  /** Their years in the band, in turn; empty when it gives none, or some it couldn't be sure of. */
  stints: ArticleStint[];
  /** Listed among the current members, or the former ones; null when the list doesn't say. */
  current: boolean | null;
}

/** A link while its text is worked on: its target and its words, held together through the
 *  templates, whose own parts are split at the same bar. */
const LINK = /\uE000([^\uE001]*)\uE001([^\uE002]*)\uE002/g;
const wordsOnly = (s: string): string => s.replace(LINK, "$2");

const DASHES = /^(?:snds?|spnd|spaced (?:en ?dash|ndash)|[nm]dash|e[nm] ?dash|–|—|dash)$/;
const LISTS =
  /^(?:h?list|hlist|flat ?list|plain ?list|ubl|ublist|unbulleted list|ulist|bulleted list|cslist|csv list)$/;
/** Templates that only dress their words: which of their parts the words are. */
const DRESSED: Array<readonly [RegExp, number]> = [
  [
    /^(?:small|smaller|nowrap|nobr|nobold|big|abbr|ill|interlanguage link|nihongo|korean|start date|end date|start|vanchor|visible anchor|resize)$/,
    0,
  ],
  // a sort's first part is its key alone
  [/^(?:lang|transl|transliteration|sort)$/, 1],
];

/** What a template says in words: a list its items, a dash a dash, a plain dressing its words, and
 *  any other (a reference, an image, a chart) nothing. */
function templateWords(body: string): string {
  const parts = body.split("|");
  const name = nameKey(parts[0]).replace(/_/g, " ");
  const said = parts
    .slice(1)
    .filter((p) => !/^\s*[\w -]+=/.test(p))
    .map((p) => p.trim());
  if (DASHES.test(name)) return " – ";
  if (LISTS.test(name))
    return said
      .flatMap((p) => p.split(/\n\s*\*+/))
      .map((p) => p.replace(/^\s*\*+/, "").trim())
      .filter(Boolean)
      .join(", ");
  if (name === "sortname") return `${said[0] ?? ""} ${said[1] ?? ""}`.trim();
  for (const [re, at] of DRESSED) if (re.test(name)) return said[at] ?? "";
  return "";
}

/** An article's text with its comments, references, pictures and templates read into words. */
function plainOf(wikitext: string): string {
  let t = wikitext
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[\s\S]*?<\/ref>/gi, "")
    .replace(/<(gallery|timeline)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/\[\[(?:File|Image):[^[\]]*(?:\[\[[^[\]]*\]\][^[\]]*)*\]\]/gi, "")
    .replace(
      /\[\[([^[\]|]*)(?:\|([^[\]]*))?\]\]/g,
      (_, to: string, words?: string) =>
        // a bar left in the words would read as the end of a table's cell
        `\uE000${to.trim()}\uE001${(words ?? to).replace(/\|/g, " ").trim()}\uE002`,
    )
    .replace(/&nbsp;|&thinsp;|&#160;|\u00a0|\u2009|\u202f/g, " ")
    .replace(/&ndash;|&#8211;/g, "–")
    .replace(/&mdash;|&#8212;/g, "—")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"');
  // from the innermost out; an article nests a handful deep
  for (let i = 0; i < 12; i++) {
    const next = t.replace(/\{\{([^{}]*)\}\}/g, (_, body: string) => templateWords(body));
    if (next === t) break;
    t = next;
  }
  return t.replace(/<br\s*\/?>/gi, ", ").replace(/<\/?[a-z][^>]*>/gi, "");
}

const MEMBERS = /\b(?:members?|membership|personnel|line-?ups?)\b/i;
/** Anyone beside the band, or no list of people at all, in a heading over the members' own. */
const BESIDE =
  /\b(?:tour\w*|live|session\w*|guests?|additional|support\w*|collaborat\w*|contribut\w*|histor\w*|discograph\w*|crew|related|associated)\b/i;
/** The words a heading of members is made of: whoever they are and what they play, or when. One with
 *  any other is about something else: a stretch of the band's story ("Line-up changes and decline"),
 *  a section of players with a name of their own, the bands before this one. */
const HEADING =
  /^(?:(?:the|a|of|and|or|in|band|group|musical|musicians?|members?|membership|personnel|line-?ups?|line up|current|present|active|former|past|previous|ex|early|original|found(?:ing|ers?)|principal|main|core|key|official|permanent|full-time|final|last|latest|recent|classic|years?|lead|rhythm|vocals?|vocalists?|singers?|rappers?|guitars?|guitarists?|bass|bassists?|drums?|drummers?|keyboards?|keyboardists?|percussion|percussionists?|\d{4}s?)(?:[\s,&/()–:-]+|$))+$/i;

/** Words that say some years were beside the band: a guest's, a tour's, a reunion's. */
const NOT_IN =
  /\b(?:tour\w*|session\w*|guests?|live|one-off|reunion\w*|appear\w*|hiatus\w*|substitut\w*|stand-?in|fill\w*|unofficial\w*|until|since|studio|concert|collaborat\w*|contribut\w*|recording\w*)\b/i;
/** Or are about their life. */
const LIFE = /\b(?:die[ds]?|death|deceased|born)\b/i;
/** What only narrows years they were in it ("not touring since 2023", "studio only"). */
const STILL_IN = /\bnot\b|\bonly\b/i;
const SEASON =
  "(?:(?:early|mid|late|spring|summer|autumn|fall|winter|c\\.|ca\\.|circa|\\d{1,2}|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?[\\s,-]+){0,3}";
const SPAN = new RegExp(
  `^${SEASON}(\\d{4})(?:\\s*(?:[–—-]+|to)\\s*(?:(present|now|current|today)|${SEASON}(\\d{4}|\\d{2})(?!\\d))?)?$`,
  "i",
);

/** Text split where `at` matches outside any parentheses. */
function splitOutside(s: string, at: RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const m = at.exec(s.slice(i, i + 6));
      if (m?.index === 0) {
        out.push(s.slice(from, i));
        i += m[0].length - 1;
        from = i + 1;
      }
    }
  }
  out.push(s.slice(from));
  return out;
}

/** A list of years ("1985–1996, 2006–2011, 2016, 2020–present") as stretches, in turn; null when
 *  some of it can't be read, so that none of it is half believed. A guest's or a session's years are
 *  passed over, and so is the year someone died. */
export function yearsIn(said: string): Array<{ begin: string; end: string | null }> | null {
  const out: Array<{ begin: string; end: string | null }> = [];
  const thisYear = new Date().getFullYear();
  // a colon after years starts words about them ("1985–present: touring hiatuses 2013–2015")
  for (const clause of splitOutside(said.replace(/(\d{4}|present)\s*:/gi, "$1;"), /^;/)) {
    // "guest 1971, 1995, 2008": a word before the years is about all of them; one after its own
    // years ("2018 touring, 2021–present") about those alone
    let beside = false;
    for (const token of splitOutside(clause, /^(?:[,/]|\sand\s|\s&\s)/)) {
      // words in parentheses with years of their own are about those years; without, about these
      const asides = [...token.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]);
      const text = token.replace(/\([^()]*\)/g, " ").trim();
      if (!/\d{4}/.test(text) || LIFE.test(text) || STILL_IN.test(text)) continue;
      beside ||= NOT_IN.test(text.split(/\d{4}/)[0]);
      if (beside || NOT_IN.test(text)) continue;
      if (asides.some((a) => !/\d{4}/.test(a) && NOT_IN.test(a) && !STILL_IN.test(a))) continue;
      const m = SPAN.exec(text);
      if (!m) return null;
      const begin = Number(m[1]);
      const open = /(?:[–—-]|to)\s*$/i.test(text);
      const end = m[3]
        ? Number(m[3].length === 2 ? `${m[1].slice(0, 2)}${m[3]}` : m[3])
        : m[2] || open
          ? null
          : begin;
      if (begin < 1900 || begin > thisYear + 1 || (end !== null && end < begin)) return null;
      out.push({ begin: String(begin), end: end === null ? null : String(end) });
    }
  }
  return out.sort((a, b) => a.begin.localeCompare(b.begin));
}

const VOCALS =
  /(?:\b(?:co-?)?(?:lead|backing|background|back-up|backup|harmony|occasional|additional|some|main|primary|principal|other|and|or|&)[\s,/]+)*\b(?:co-?lead\s+)?(?:vocals?|vocalist|voice|singer|singing)\b(?!\s+(?:arrang|produc|coach|effect|direct))/gi;
/** What is played, by a word of its name. Anything else an article puts there (a producer's work, a
 *  leader, another person's name) is no instrument. */
const PLAYED =
  /guitar|bass|drum|percussi|key(?:board|tar)|pian|organ|synth|mellotron|clavinet|celest|harpsichord|theremin|martenot|sampl|sequenc|loops|turntable|scratch|electronics|beat|sax|trumpet|trombone|tuba|cornet|flugel|euphoni|horn|bugle|brass|woodwind|flute|clarinet|oboe|bassoon|recorder|piccolo|ocarina|whistle|pipes|melodica|harmonica|accordion|concertina|violin|viol[ao]|cello|fiddle|strings|harp|zither|dulcimer|sitar|sarod|tabla|koto|shamisen|shakuhachi|erhu|oud|lute|bouzouki|mandol|banjo|ukulele|dobro|steel|tres|cuatro|charango|cavaquinho|balalaika|stick|vibraphone|xylophone|marimba|glockenspiel|bells|chimes|conga|bongo|timbale|timpani|triangle|tambourine|maracas|caj[oó]n|cowbell|washboard|spoons|didgeridoo|kazoo|omnichord|vocoder|bodhr[aá]n|djembe|\brap\b/;
/** Played now and then, not what they are in the band for. */
const NOW_AND_THEN =
  /\b(?:occasional\w*|additional|some|various|programm\w*|tech\w*|arrang\w*|produc\w*)\b/;
const GUITARS = /^(?:lead|rhythm|acoustic|electric|slide|bass|classical|nylon)$/;
const NAMED: Array<readonly [RegExp, string]> = [
  [/\bguitarist\b/, "guitar"],
  [/\bbass(?:ist| player)\b/, "bass"],
  [/\bdrummer\b/, "drums"],
  [/\bkeyboardist\b/, "keyboards"],
  [/\bpercussionist\b/, "percussion"],
  [/\bguitars\b/, "guitar"],
  [/\b(pedal|lap) steel\b(?! guitar)/, "$1 steel guitar"],
  [/\brapp(?:er|ing)\b|\braps?\b|\bmc\b/, "rap"],
];

/**
 * What someone plays, the main one first, in the words MusicBrainz uses where those matter: a voice
 * is lead vocals or background vocals. An article lists a singer's voice first and a player's after
 * their instrument, so "guitar, backing and lead vocals" is a guitarist; one named the lead outright
 * is a singer wherever it stands. A plain "bass, vocals" says neither, and stays "vocals" until the
 * whole band is known (voicesOf).
 */
export function rolesIn(said: string): string[] {
  const text = wordsOnly(said)
    .replace(/''+/g, "")
    .replace(/\([^()]*\)/g, " ")
    .toLowerCase()
    // "lead and rhythm guitars" are two instruments
    .replace(/\b(\w+)(?:,? (?:and|&) |, )(\w+) guitars?\b/g, (all, one: string, two: string) =>
      GUITARS.test(one) && GUITARS.test(two) ? `${one} guitar, ${two} guitar` : all,
    );
  const out: string[] = [];
  const add = (role: string): void => {
    if (role && !out.includes(role)) out.push(role);
  };
  // the voice's own phrase holds commas and "and"s ("lead and backing vocals"): read whole
  const marked = text.replace(VOCALS, (phrase: string, at: number) => {
    const before = text.slice(0, at).trim();
    const word =
      /\b(?:co-?)?(lead|main|primary|principal|backing|background|back-?up|harmony|occasional|additional|some)\b/.exec(
        phrase,
      )?.[1];
    const lead = word ? /lead|main|primary|principal/.test(word) : before === "";
    // a phrase that began at a word joining it to the one before leaves the join
    const kind = lead ? "l" : word ? "b" : "v";
    return `${/^(?:and|or|&)/.test(phrase.trim()) ? "," : ""}\uE003${kind}`;
  });
  for (const part of marked.split(/[,;/+•·]|\band\b|&/)) {
    const p = part
      .trim()
      .replace(/[.:]+$/, "")
      .trim();
    const voice = /\uE003([lbv])/.exec(p)?.[1];
    if (voice) {
      add(voice === "l" ? "lead vocals" : voice === "b" ? "background vocals" : "vocals");
      continue;
    }
    const role = NAMED.reduce((s, [re, to]) => s.replace(re, to), p);
    if (role.length <= 32 && !/\d/.test(role) && PLAYED.test(role) && !NOW_AND_THEN.test(role))
      add(role);
  }
  return out;
}

/** A name as an article writes it: the name, the article it links to, and what else they are called
 *  ("Charles "Black Francis" Thompson", "Toby Laing ("Tony Chang")"). */
function nameIn(said: string): Pick<ArticleMember, "name" | "article" | "aliases"> | null {
  const bare = said.replace(/'{2,}/g, "").trim();
  // the name's own link, never one in the parentheses after it (an instrument's)
  const link = [...bare.matchAll(LINK)].find((l) => {
    const before = wordsOnly(bare.slice(0, l.index));
    return before.split("(").length <= before.split(")").length;
  });
  // a link to a part of an article is no article of theirs
  const article = link?.[1] && !link[1].includes("#") ? titleOf(link[1]) : null;
  const text = wordsOnly(bare);
  const aliases: string[] = [];
  const also = (s: string): string => {
    for (const a of s.split(/[/,]/)) {
      const t = a
        .replace(/["“”]/g, "")
        .replace(/^\s*(?:a\.?k\.?a\.?|later|now|formerly|born|known as|né|née)\s+/i, "")
        .trim();
      // "Milan Borich (lead vocals, guitar)" says what he plays
      if (t.length > 1 && rolesIn(t).length === 0) aliases.push(t);
    }
    return " ";
  };
  const name = text
    .replace(/\(([^()]*)\)/g, (_, s: string) => also(s))
    .replace(/["“]([^"“”]+)["”]/g, (_, s: string) => also(s))
    .replace(/\s+/g, " ")
    .replace(/[\s,:;]+$/, "")
    .trim();
  if (article) aliases.push(article.replace(/\s*\([^()]*\)$/, ""));
  if (!name || name.length > 48 || !/\p{L}/u.test(name)) return null;
  return { name, article, aliases: [...new Set(aliases)].filter((a) => a !== name) };
}

/** An article's title as its address has it: spaces for underscores, its first letter a capital. */
const titleOf = (s: string): string => {
  const t = s.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** One line of a members list: "Name – instruments (years); more instruments (years)". */
function memberIn(line: string): Listed | null {
  const text = line.replace(/'{2,}/g, "").trim();
  // the dash after the name: spaced on a side, never the one inside a pair of years or a name
  const dash = /\s[–—-]{1,2}\s|\s[–—]|(?<!\d)[–—]\s/.exec(text);
  const years = /\((?=[^()]*\d{4})/.exec(text);
  const cut =
    dash && (!years || dash.index < years.index)
      ? { name: text.slice(0, dash.index), rest: text.slice(dash.index + dash[0].length) }
      : years
        ? { name: text.slice(0, years.index), rest: text.slice(years.index) }
        : { name: text, rest: "" };
  const who = nameIn(cut.name);
  if (!who) return null;
  // "Name (lead vocals, guitar)": what they play stands in the name's own parentheses
  const beside = /\(([^()]*)\)\s*$/.exec(wordsOnly(cut.name));
  const roles: string[] = !cut.rest && beside ? rolesIn(beside[1]) : [];
  const stints: ArticleStint[] = [];
  let last: string[] = [];
  let from = 0;
  let sure = true;
  const rest = cut.rest;
  for (const m of rest.matchAll(/\(((?:[^()]|\([^()]*\))*)\)/g)) {
    if (!/\d{4}/.test(m[1])) continue;
    const words = rest.slice(from, m.index);
    const said = rolesIn(words);
    from = (m.index ?? 0) + m[0].length;
    // a producer's or a manager's years aren't a player's
    if (!said.length && stints.length && OFF_STAGE.test(words)) continue;
    // years with no instrument before them go on from the last
    const playing = said.length ? said : last;
    last = playing;
    for (const r of said) if (!roles.includes(r)) roles.push(r);
    const read = yearsIn(m[1]);
    if (!read) sure = false;
    for (const y of read ?? []) stints.push({ ...y, roles: playing });
  }
  for (const r of rolesIn(rest.slice(from))) if (!roles.includes(r)) roles.push(r);
  // some of their years read and some not would have them leave when they didn't: none, then
  return { ...who, roles, stints: sure ? joined(stints) : [] };
}
/** Someone as their own line or row says it, before what the list over it adds. */
type Listed = Omit<ArticleMember, "current">;
const OFF_STAGE = /produc|manag|direct|engineer|mixing|writ|lyric|arrang/i;

/** Stretches with the same years as one, with what was played in each. */
function joined(stints: readonly ArticleStint[]): ArticleStint[] {
  const out: ArticleStint[] = [];
  for (const s of stints) {
    const was = out.find((o) => o.begin === s.begin && o.end === s.end);
    if (was) was.roles = [...new Set([...was.roles, ...s.roles])];
    else out.push({ ...s, roles: [...s.roles] });
  }
  return out.sort((a, b) => a.begin.localeCompare(b.begin));
}

/** A cell's words without the attributes before its bar (`rowspan="2" |`), and the rows it spans. */
function cellOf(raw: string): { text: string; rows: number } {
  const m = /^([^|\uE000]*?=[^|\uE000]*)\|(?!\|)/.exec(raw);
  const span = m ? Number(/rowspan\s*=\s*"?(\d+)/i.exec(m[1])?.[1] ?? 1) : 1;
  return { text: (m ? raw.slice(m[0].length) : raw).trim(), rows: Math.max(1, span) };
}

/** A table's rows as cells, one spanning several rows given to each. */
function rowsOfTable(lines: readonly string[]): string[][] {
  const rows: Array<Array<{ text: string; rows: number }>> = [[]];
  for (const line of lines) {
    const at = line.trimStart();
    if (/^\|-/.test(at)) rows.push([]);
    else if (/^\|\+/.test(at)) continue;
    else if (/^[|!]/.test(at)) {
      const by = at.startsWith("!") ? /!!|\|\|/ : /\|\|/;
      for (const raw of at.slice(1).split(by)) rows[rows.length - 1].push(cellOf(raw));
    } else {
      const cells = rows[rows.length - 1];
      const cell = cells[cells.length - 1];
      if (cell) cell.text += `\n${line}`;
    }
  }
  const held: Array<{ text: string; left: number } | undefined> = [];
  return rows
    .filter((r) => r.length > 0)
    .map((cells) => {
      const out: string[] = [];
      const next = [...cells];
      for (let col = 0; next.length > 0 || held.slice(col).some((h) => h && h.left > 0); col++) {
        const above = held[col];
        if (above && above.left > 0) {
          above.left--;
          out.push(above.text);
          continue;
        }
        const cell = next.shift();
        if (!cell) break;
        held[col] = { text: cell.text, left: cell.rows - 1 };
        out.push(cell.text);
      }
      return out;
    });
}

/** A members table's people: one with a column for the name and one for the years. */
function tableMembers(lines: readonly string[]): Listed[] {
  const rows = rowsOfTable(lines);
  const heads = (rows[0] ?? []).map((h) => wordsOnly(h).replace(/'{2,}/g, "").trim());
  const col = (re: RegExp): number => heads.findIndex((h) => re.test(h));
  // "Members" heads a table of the band's lineups by years, never of its people
  const name = col(/^(?:name|member|musician)$/i);
  const years = col(/^(?:years?|tenure|period|time|duration|active)\b/i);
  const plays = col(/^(?:instruments?|roles?|position)/i);
  if (name < 0 || years < 0) return [];
  return rows.slice(1).flatMap((r) => {
    const who = nameIn(r[name] ?? "");
    if (!who) return [];
    const roles = plays < 0 ? [] : rolesIn(listed(r[plays] ?? ""));
    const spans = yearsIn(wordsOnly(listed(r[years] ?? ""))) ?? [];
    return [{ ...who, roles, stints: joined(spans.map((y) => ({ ...y, roles }))) }];
  });
}
/** A cell's own bulleted lines as one list. */
const listed = (cell: string): string => cell.replace(/\n\s*\*+\s*/g, ", ").replace(/\n/g, " ");

/**
 * WHOSE VOICE LEADS, once the whole band is known: with no one named the lead, the first member listed
 * with a plain "vocals" is ("guitar, piano, vocals" of the White Stripes' Jack White); any other
 * plain voice is in the background.
 */
function voicesOf(band: ArticleMember[]): ArticleMember[] {
  const led = band.some((m) => m.roles.includes("lead vocals"));
  const first = led ? null : band.find((m) => m.roles.includes("vocals"));
  return band.map((m) => {
    const voiced = (roles: readonly string[]): string[] => [
      ...new Set(
        roles.map((r) => (r !== "vocals" ? r : m === first ? "lead vocals" : "background vocals")),
      ),
    ];
    return {
      ...m,
      roles: voiced(m.roles),
      stints: m.stints.map((s) => ({ ...s, roles: voiced(s.roles) })),
    };
  });
}

/** Everyone an article lists as a member of the band, in its order, each once: someone listed twice
 *  (a founder who came back) with both their stretches. */
export function membersIn(wikitext: string): ArticleMember[] {
  const out: ArticleMember[] = [];
  const keep = (found: Listed | null): void => {
    if (!found) return;
    const m: ArticleMember = { ...found, current: isCurrent() };
    const was = out.find(
      (o) => o.name === m.name || (o.article !== null && o.article === m.article),
    );
    if (!was) out.push(m);
    else {
      was.roles = [...new Set([...was.roles, ...m.roles])];
      was.stints = joined([...was.stints, ...m.stints]);
      was.current = was.current || m.current;
    }
  };
  // the headings over a line, by their depth; a line in bold, or after a semicolon, heads the lines
  // under it the same way, a step below the section's own
  let over: Array<{ depth: number; words: string }> = [];
  const reads = (): boolean => {
    const at = over.findIndex((h) => MEMBERS.test(h.words) && HEADING.test(h.words));
    return (
      at >= 0 &&
      over.slice(at).every((h) => HEADING.test(h.words)) &&
      !over.slice(0, at).some((h) => BESIDE.test(h.words))
    );
  };
  /** By the nearest heading that says. */
  const isCurrent = (): boolean | null => {
    const said = over.flatMap((h) => [
      ...h.words.matchAll(/\b(?:(current|present)|former|past|previous)\b/gi),
    ]);
    return said.length ? !!said[said.length - 1][1] : null;
  };
  const under = (depth: number, words: string): void => {
    over = [
      ...over.filter((h) => h.depth < depth),
      { depth, words: wordsOnly(words).replace(/'{2,}/g, "").trim() },
    ];
  };
  let table: string[] | null = null;
  for (const line of plainOf(wikitext).split("\n")) {
    if (table) {
      if (/^\s*\|\}/.test(line)) {
        if (reads()) tableMembers(table).forEach(keep);
        table = null;
      } else table.push(line);
      continue;
    }
    if (/^\s*:*\{\|/.test(line)) {
      table = [];
      continue;
    }
    const heading = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line);
    if (heading) {
      under(heading[1].length, heading[2]);
      continue;
    }
    const said = /^\s*(?:;\s*(.+?)|'''+([^'].*?)'''+)\s*:?\s*$/.exec(line);
    if (said) {
      under(10, said[1] ?? said[2]);
      continue;
    }
    const item = /^\*\s*([^*].*)$/.exec(line);
    if (item && reads()) keep(memberIn(item[1]));
  }
  return voicesOf(out);
}

/** The separate list a band's article names for its members ("List of the Cure band members"), or
 *  null when it keeps them itself. */
export function memberListIn(wikitext: string): string | null {
  const m =
    /\{\{\s*(?:main|main article|see also|further|details)\s*\|\s*(List of [^{}|]*\b(?:members|personnel)\b[^{}|]*)/i.exec(
      wikitext,
    );
  // a list of the bands its members were in is no list of its members
  return m && !/\bbands\b/i.test(m[1]) ? titleOf(m[1]) : null;
}
