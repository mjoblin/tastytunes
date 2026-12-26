import { describe, expect, it } from "vitest";
import { songVerdict } from "./lyricsMatch";

/** What a record is to a song, each written "Artist | Title". */
const verdict = (asked: string, found: string) => {
  const of = (s: string): { artist: string; title: string } => {
    const [artist, title] = s.split(" | ");
    return { artist, title };
  };
  return songVerdict(of(asked), of(found));
};

describe("a record the lyrics search found", () => {
  it("is the song however a version, a guest or a credit is written", () => {
    for (const [asked, found] of [
      ["Keane | On a Day Like Today", "keane | On A Day Like Today"],
      ["The Band | Home (Remastered 2009)", "The Band | Home"],
      ["The Band | Home", "The Band | Home - 2009 Remaster"],
      ["The Band | Home - Live at Wembley", "The Band | Home"],
      ["The Band | Home [Live]", "The Band | Home (Radio Edit)"],
      ["The Beatles | Something", "Beatles | Something"],
      ["Beatles, The | Something", "The Beatles | Something"],
      ["Sam Fender | Rein Me In", "Sam Fender & Olivia Dean | Rein Me In"],
      ["Sam Fender feat. Olivia Dean | Rein Me In", "Sam Fender | Rein Me In (feat. Olivia Dean)"],
      ["Sam Fender | Rein Me In feat. Olivia Dean", "Sam Fender | Rein Me In"],
      [
        "Florence + the Machine | Dog Days Are Over",
        "Florence and The Machine | Dog Days Are Over",
      ],
      ["Simon & Garfunkel | America", "Simon and Garfunkel | America"],
      ["Tyler, The Creator | See You Again", "Tyler The Creator | See You Again"],
      ["The Rolling Stones | Satisfaction", "Rolling Stones | (I Can't Get No) Satisfaction"],
      ["Led Zeppelin | Rock and Roll", "Led Zeppelin | Rock & Roll"],
      [
        "Pink Floyd | Another Brick in the Wall, Pt. 2",
        "Pink Floyd | Another Brick in the Wall (Part Two)",
      ],
      ["Beyoncé | Déjà Vu", "Beyonce | Deja Vu"],
      ["Röyksopp | Eple", "Royksopp | Eple"],
      ["Кино | Группа крови", "КИНО | Группа Крови (Remastered)"],
      ["Ado | うっせぇわ", "Ado | うっせぇわ (Usseewa)"],
      ["Queen | Bohemian Rhapsody", "Queen | Queen - Bohemian Rhapsody (Official Video)"],
      ["Sigur Rós | ( )", "Sigur Rós | ( )"],
    ] as const)
      expect([asked, found, verdict(asked, found)]).toEqual([
        asked,
        found,
        asked.endsWith("( )") ? "perhaps" : "same",
      ]);
  });

  it("is perhaps the song where the names can't settle it", () => {
    for (const [asked, found] of [
      ["Кино | Gruppa Krovi", "Kino | Gruppa Krovi"],
      ["YOASOBI | 夜に駆ける", "YOASOBI | Yoru ni Kakeru / 夜に駆ける"],
      ["P!nk | So What", "Pink | So What"],
      ["CeeLo Green | F**k You", "CeeLo Green | Fuck You"],
      ["Hall & Oates | Maneater", "Daryl Hall & John Oates | Maneater"],
      ["Dave Matthews | Crash into Me", "Dave Matthews Band | Crash into Me"],
      ["Pink Floyd | Another Brick in the Wall", "Pink Floyd | Another Brick in the Wall, Part 2"],
      ["The Band | Home", "The Band | Home (Reprise)"],
      ["The Band | Home", "The Band | Home - Somebody Remix"],
      ["The Band | Home", "The Band | "],
    ] as const)
      expect([asked, found, verdict(asked, found)]).toEqual([asked, found, "perhaps"]);
  });

  it("is another song when its title only holds the words, or another artist's", () => {
    for (const [asked, found] of [
      ["The Band | Home", "The Band | Coming Home"],
      ["The Band | Home", "The Band | Home Again"],
      ["Taylor Swift | 22", "Taylor Swift | Catch 22"],
      ["Adele | Hello", "Lionel Richie | Hello"],
      ["Beatles, The | Hello", "Kinks, The | Hello"],
      [
        "Pink Floyd | Another Brick in the Wall, Pt. 1",
        "Pink Floyd | Another Brick in the Wall, Pt. 2",
      ],
      ["Кино | Группа крови", "Кино | Звезда"],
    ] as const)
      expect([asked, found, verdict(asked, found)]).toEqual([asked, found, null]);
  });
});
