import { useEffect, useMemo, useState } from "react";
import type { ArtistAlbum, PictureCredit } from "@shared/model";
import { wikiThumbAt } from "@shared/artUrl";
import { artistNotes } from "@shared/artistNotes";
import { tt } from "@/api";
import { artistFactLines } from "@/lib/artistFacts";
import { useArtistAbout, useArtistLogo } from "@/components/media/ArtistAbout";
import { useArtistChoice } from "@/lib/artistPictures";
import { galleryPicture } from "@/components/display/galleryPictures";
import type { SceneLiner, ScenePicture } from "@/components/display/scenes/types";
import { scanName } from "./scans";
import { useLinerSubject } from "./useLinerSubject";
import { useLinerRecord } from "./useLinerRecord";
import { useSubjectSettled } from "./useSubjectSettled";
import { useAlbumLoudness } from "./AlbumRidge";
import { useMayNotKnow } from "./YouMayNotKnow";

/** Scans the booklet moment turns through at most, and their size; the wall's covers'. */
const SCANS_MAX = 8;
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
  const { subject, copy } = useLinerSubject();
  const on = enabled && subject != null && !subject.isRadio;
  const settled = useSubjectSettled(on ? subject : null);
  const record = useLinerRecord(on ? subject : null, on ? copy : null, settled);
  const scanUrls = useMemo(
    () => (record?.scans ?? []).slice(0, SCANS_MAX).map((s) => s.url),
    [record],
  );
  const scans = usePictures(scanUrls, SCAN_PX);
  const lines = useAlbumLoudness(on && copy ? copy.tracks : NO_TRACKS);
  const name = on && !subject.compilation ? (subject.notes.artist ?? subject.artist) : null;
  const about = useArtistAbout(name ?? "", on && !!name && settled);
  const logo = useArtistLogo(name ?? "", about.status === "ready");
  const [mark] = usePictures(
    useMemo(() => (logo ? [logo.src] : []), [logo]),
    MARK_PX,
  );
  // their photo: the Wikipedia image a person chose, else (nothing chosen) the article's own lead
  // picture; a cover or a file of their own chosen is not a photo to show large
  const chosen = useArtistChoice(name ?? "");
  const photoUrl = !name
    ? null
    : chosen
      ? chosen.kind === "image"
        ? chosen.offered
        : null
      : chosen === null && about.info?.image
        ? (wikiThumbAt(about.info.image, PHOTO_PX / 2) ?? about.info.image)
        : null;
  const picCredit = usePictureCredit(on && settled ? photoUrl : null);
  const credit = useMemo(() => creditOf(picCredit), [picCredit]);
  const [photoPicture] = usePictures(
    useMemo(() => (credit && photoUrl ? [photoUrl] : []), [credit, photoUrl]),
    PHOTO_PX,
  );
  const albums = useArtistAlbums(on && settled ? name : null);
  const covers = usePictures(
    useMemo(() => (albums ?? []).map((a) => a.copy?.artUrl ?? ""), [albums]),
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
  const facts = useMayNotKnow(on ? copy : null);
  const aboutLine = about.info ? (artistFactLines(artistNotes(about.info)).life ?? null) : null;
  return useMemo(() => {
    if (!on || !subject) return null;
    const scanNames = (record?.scans ?? []).slice(0, SCANS_MAX).map(scanName);
    const wall = (albums ?? []).map((a, i) => ({
      title: a.title,
      year: a.year,
      cover: covers[i] ?? null,
      owned: a.copy != null,
      playing: a.copy != null && copy != null && a.copy.id === copy.album.id,
    }));
    const present = (p: ScenePicture | null): number => (p ? 1 : 0);
    const key = [
      subject.title,
      subject.album,
      subject.playing,
      present(cover ?? null),
      name,
      scans.map(present).join(""),
      lines?.length ?? 0,
      copy?.at ?? -1,
      present(mark ?? null),
      aboutLine,
      present(photoPicture ?? null),
      wall.map((w) => present(w.cover)).join(""),
      facts[0] ?? "",
    ].join("|");
    return {
      key,
      title: subject.title,
      album: subject.album,
      artist: name ?? subject.artist,
      cover: cover ?? null,
      playing: subject.playing,
      scans: scans.filter((s): s is ScenePicture => s != null),
      scanNames: scanNames.filter((_, i) => scans[i] != null),
      lines: lines ?? [],
      at: subject.playing && copy ? copy.at : -1,
      mark: mark ?? null,
      about: aboutLine,
      photo: photoPicture && credit ? { picture: photoPicture, credit } : null,
      wall,
      fact: facts[0] ?? null,
    };
  }, [
    on,
    subject,
    record,
    scans,
    lines,
    copy,
    name,
    cover,
    mark,
    aboutLine,
    photoPicture,
    credit,
    albums,
    covers,
    facts,
  ]);
}

const NO_TRACKS: never[] = [];

/** Pictures by URL, decoded and shrunk, each in its place as it arrives (null until then, or
 *  for an empty URL or one that wouldn't come). */
function usePictures(urls: readonly string[], px: number): Array<ScenePicture | null> {
  const sig = urls.join("\u0000");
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
      void galleryPicture(url, px).then((p) => {
        if (!live || !p) return;
        pics[i] = p;
        setGot({ sig, pics: [...pics] });
      });
    });
    setGot({ sig, pics });
    return () => {
      live = false;
    };
  }, [sig, px]);
  return got.sig === sig ? got.pics : [];
}

/** The artist's albums from main (step 4's listing), asked once a name. */
function useArtistAlbums(name: string | null): ArtistAlbum[] | null {
  const [got, setGot] = useState<{ name: string; albums: ArtistAlbum[] | null } | null>(null);
  useEffect(() => {
    if (!name) return;
    let live = true;
    void tt
      .artistAlbums(name)
      .catch(() => null)
      .then((albums) => {
        if (live) setGot({ name, albums });
      });
    return () => {
      live = false;
    };
  }, [name]);
  return name && got?.name === name ? got.albums : null;
}
