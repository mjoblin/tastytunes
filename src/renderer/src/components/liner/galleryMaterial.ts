import { useEffect, useMemo, useState } from "react";
import type { PictureCredit } from "@shared/model";
import { wikiThumbAt } from "@shared/artUrl";
import { artistNotes } from "@shared/artistNotes";
import { tt } from "@/api";
import { onDisplayPage } from "@/lib/onDisplayPage";
import { artistFactLines } from "@/lib/artistFacts";
import { useArtistAbout, useArtistLogo } from "@/components/media/ArtistAbout";
import { useArtistChoice } from "@/lib/artistPictures";
import { galleryPicture } from "@/components/display/galleryPictures";
import type { SceneLiner, ScenePicture } from "@/components/display/scenes/types";
import { BOOKLET_PAGES } from "@/components/display/scenes/gallery";
import { scanName } from "./scans";
import { useLinerSubject } from "./useLinerSubject";
import { useLinerRecord } from "./useLinerRecord";
import { useSubjectSettled } from "./useSubjectSettled";
import { useAlbumLoudness } from "./AlbumRidge";
import { useArtistAlbums } from "./ArtistRun";
import { playingAlbum } from "./playingAlbum";
import { useArtistBackdrop, useDiscArt } from "./useDiscArt";
import { shownPersonName } from "./personName";

/** Scans the booklet moment turns through (BOOKLET_PAGES: what it draws in its time), and their
 *  size; the wall's covers'. */
const SCANS_MAX = BOOKLET_PAGES;
const SCAN_PX = 1100;
const COVER_PX = 320;
const MARK_PX = 600;
/** A photo fills the moment: kept at most this wide or tall. */
const PHOTO_PX = 1600;

/** A credit as the scene draws it, both parts or none: "Photo by Jane Doe" and "CC BY-SA 4.0". */
function creditOf(c: PictureCredit | null): { by: string; license: string } | null {
  return c?.author && c.license ? { by: `Photo by ${c.author}`, license: c.license } : null;
}

/** A picture's credit from main, asked once an address. */
function usePictureCredit(url: string | null): PictureCredit | null {
  const [got, setGot] = useState<{ url: string; credit: PictureCredit | null } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    void tt
      .pictureCredit(url)
      .catch(() => null)
      .then((credit) => {
        if (live) setGot({ url, credit });
      });
    return () => {
      live = false;
    };
  }, [url]);
  return url && got?.url === url ? got.credit : null;
}

/**
 * THE GALLERY'S MATERIAL (0.18.0, Liner Notes step 5): gathered through the Liner Notes screen's
 * own homes (its subject and copy, its record and scans, the album's loudness, the artist's notes
 * and mark, their albums, one thing you may not know), so the Gallery shows what Notes shows, and
 * only while `enabled` (a host showing the Gallery). Pictures arrive as they decode.
 */
export function useGalleryMaterial(enabled: boolean): Omit<SceneLiner, "step"> | null {
  const { subject, copy, finding, now } = useLinerSubject(enabled);
  const on = enabled && !finding && subject != null && !subject.isRadio;
  const settled = useSubjectSettled(on ? subject : null);
  const record = useLinerRecord(on ? subject : null, on ? copy : null, settled);
  // the booklet: the scans but the front cover, which the sleeve already shows
  const booklet = useMemo(
    () =>
      (record?.scans ?? [])
        .filter((s) => !(s.types.length === 1 && s.types[0] === "Front"))
        .slice(0, SCANS_MAX),
    [record],
  );
  const scanUrls = useMemo(() => booklet.map((s) => s.url), [booklet]);
  const scans = usePictures(scanUrls, SCAN_PX);
  const lines = useAlbumLoudness(on && copy ? copy.tracks : NO_TRACKS);
  const name = on && !subject.compilation ? (subject.notes.artist ?? subject.artist) : null;
  // a person held by their MusicBrainz id: their notes, logo and backdrop asked by it, as the
  // Gallery's albums are (a namesake's photo and logo had shown over their albums)
  const mbid = on ? (subject.artistId ?? null) : null;
  const about = useArtistAbout(name ?? "", on && !!name && settled, mbid);
  const logo = useArtistLogo(name ?? "", about.status === "ready", mbid);
  const [mark] = usePictures(
    // the mark kept larger where there is one (lookups/artistLogo), the Gallery drawing it large;
    // the small one where the larger one's file is gone
    useMemo(() => (logo ? [logo.large?.src ?? logo.src] : []), [logo]),
    MARK_PX,
    useMemo(() => (logo?.large ? [logo.src] : []), [logo]),
  );
  // their photo: the Wikipedia image a person chose, else (nothing chosen) the article's own lead
  // picture; a cover or a file of their own chosen is not a photo to show large
  // a picture chosen for the name is the library's artist's: never for a person held by id
  const chosen = useArtistChoice(mbid ? "" : (name ?? ""));
  const photoUrl = !name
    ? null
    : chosen
      ? chosen.kind === "image"
        ? chosen.offered
        : null
      : chosen === null && about.info?.image
        ? // on a second screen the address its lookup handed the page, the one the page may fetch
          // (the display server serves no other); in the window a larger copy of the same file
          onDisplayPage()
          ? about.info.image
          : (wikiThumbAt(about.info.image, PHOTO_PX / 2) ?? about.info.image)
        : null;
  const picCredit = usePictureCredit(on && settled ? photoUrl : null);
  const credit = useMemo(() => creditOf(picCredit), [picCredit]);
  const [photoPicture] = usePictures(
    useMemo(() => (credit && photoUrl ? [photoUrl] : []), [credit, photoUrl]),
    PHOTO_PX,
  );
  // with a fanart.tv key: the backdrop where no Commons photo with its credit is, and the disc
  const backdrop = useArtistBackdrop(on ? subject : null, on ? name : null, mbid);
  const backdropUrl = !photoPicture && !credit ? (backdrop?.url ?? null) : null;
  const [backdropPicture] = usePictures(
    useMemo(() => (backdropUrl ? [backdropUrl] : []), [backdropUrl]),
    PHOTO_PX,
  );
  const discUrl = useDiscArt(on ? subject : null, on ? copy : null);
  const [disc] = usePictures(
    useMemo(() => (discUrl ? [discUrl] : []), [discUrl]),
    SCAN_PX,
  );
  const albums = useArtistAlbums(on ? subject : null, on ? name : null);
  // the shelf's covers (ArtistAlbum.cover): yours from the library, a missing one's from the
  // Cover Art Archive only with Missing album art on, so the wall and the Artist tab agree
  const covers = usePictures(
    useMemo(() => (albums ?? []).map((a) => a.cover ?? ""), [albums]),
    COVER_PX,
  );
  // the subject's own cover, while it isn't what plays (the deck's art is the playing one)
  const [cover] = usePictures(
    useMemo(
      () => (on && !subject.playing && subject.artUrl ? [subject.artUrl] : []),
      [on, subject],
    ),
    SCAN_PX,
  );
  const aboutLine = about.info ? (artistFactLines(artistNotes(about.info)).life ?? null) : null;
  return useMemo(() => {
    if (!on || !subject) return null;
    const scanNames = booklet.map(scanName);
    const lit = playingAlbum(albums, now, name ?? "");
    const wall = (albums ?? []).map((a, i) => ({
      title: a.title,
      year: a.year,
      cover: covers[i] ?? null,
      owned: a.copy != null,
      playing: a === lit,
    }));
    const present = (p: ScenePicture | null): number => (p ? 1 : 0);
    // a person held by id named as their answer names them (shownPersonName), and keyed so: the
    // feed takes new material only when the key changes (display/feed linerOf), and an answer that
    // brought nothing else kept the asked spelling in the Gallery
    const artist = name ? shownPersonName(name, mbid, about.info) : subject.artist;
    const key = [
      subject.title,
      subject.album,
      subject.playing,
      present(cover ?? null),
      artist,
      scans.map(present).join(""),
      // the measured lines, not the track count: a line measured while it shows draws at once
      (lines ?? []).filter((l) => l != null).length,
      copy?.at ?? -1,
      present(mark ?? null),
      aboutLine,
      present(photoPicture ?? null),
      present(backdropPicture ?? null),
      present(disc ?? null),
      wall.map((w) => present(w.cover)).join(""),
      lit?.id,
    ].join("|");
    return {
      key,
      title: subject.title,
      album: subject.album,
      artist,
      cover: cover ?? null,
      playing: subject.playing,
      scans: scans.filter((s): s is ScenePicture => s != null),
      scanNames: scanNames.filter((_, i) => scans[i] != null),
      lines: lines ?? [],
      at: subject.playing && copy ? copy.at : -1,
      mark: mark ?? null,
      about: aboutLine,
      photo:
        photoPicture && credit
          ? { picture: photoPicture, credit }
          : backdropPicture
            ? {
                picture: backdropPicture,
                credit: {
                  by: backdrop?.credit ? `${backdrop.credit}, from fanart.tv` : "From fanart.tv",
                  license: null,
                },
              }
            : null,
      disc: disc ?? null,
      wall,
    };
  }, [
    on,
    subject,
    booklet,
    scans,
    lines,
    copy,
    now,
    name,
    mbid,
    about.info,
    cover,
    mark,
    aboutLine,
    photoPicture,
    credit,
    backdropPicture,
    backdrop,
    disc,
    albums,
    covers,
  ]);
}

const NO_TRACKS: never[] = [];

/** Pictures by URL, decoded and shrunk, each in its place as it arrives (null until then, or
 *  for an empty URL or one that wouldn't come). */
function usePictures(
  urls: readonly string[],
  px: number,
  /** Drawn in a picture's place when it can't be read. */
  instead: readonly string[] = [],
): Array<ScenePicture | null> {
  const sig = urls.join("\u0000");
  const other = instead.join("\u0000");
  const [got, setGot] = useState<{ sig: string; pics: Array<ScenePicture | null> }>({
    sig: "",
    pics: [],
  });
  useEffect(() => {
    const list = sig ? sig.split("\u0000") : [];
    let live = true;
    const pics: Array<ScenePicture | null> = list.map(() => null);
    list.forEach((url, i) => {
      if (!url) return;
      const fallback = other.split("\u0000")[i];
      void galleryPicture(url, px)
        .then((p) => p ?? (fallback ? galleryPicture(fallback, px) : null))
        .then((p) => {
          if (!live || !p) return;
          pics[i] = p;
          setGot({ sig, pics: [...pics] });
        });
    });
    setGot({ sig, pics });
    return () => {
      live = false;
    };
  }, [sig, px, other]);
  return got.sig === sig ? got.pics : [];
}

/** The artist's albums from main (step 4's listing), asked once a name. */
