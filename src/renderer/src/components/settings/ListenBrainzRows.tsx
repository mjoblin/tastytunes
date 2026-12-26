import { useCallback, useEffect, useState } from "react";
import { tt } from "@/api";
import { useStore } from "@/store";
import { SettingRow, Toggle, type SectionProps } from "@/components/settings/SettingsKit";
import { SecretKeyRow, type SecretKeySpec } from "@/components/settings/SecretKey";
import { secretKept } from "@/lib/secretKept";

// The ListenBrainz rows of Settings › Connections: the token sits with the other keys at the top
// of the tab, and the switch it unlocks with the other switches below, so one hook holds the
// token's state for both (useLbToken), and the switch wakes as soon as a token is saved above.

// the token is checked with ListenBrainz before it is kept (ipc/lookups setLbToken): one it
// refuses is not saved, and the dialog says so with the field still there to fix; a working one
// says what is next, the switch below when scrobbling is off
const lbToken = (scrobbling: boolean): SecretKeySpec => ({
  id: "lbToken",
  title: "ListenBrainz token",
  noun: "token",
  what: "ListenBrainz keeps a free, open log of what you listen to. With your token, TastyTunes can send it what you play and the tracks you heart, and Liner Notes lists an artist's most-played songs.",
  getStep:
    "Sign in with a MetaBrainz account (an account is free). Your token is on ListenBrainz's Settings page, under “User token”. If your account is new, verify your email too, or nothing you play will be logged.",
  getLabel: "Open ListenBrainz settings",
  getUrl: "https://listenbrainz.org/settings/",
  placeholder: "user token",
  check: (token) =>
    tt.setLbToken(token).then((got) =>
      got.verdict === "works"
        ? {
            verdict: "works",
            said: `The token works${got.userName ? `, for ${got.userName}` : ""}. ${scrobbling ? "What you play is scrobbled to it." : "Turn on “Scrobble to ListenBrainz” to start."}`,
          }
        : got.verdict === "unreachable"
          ? {
              verdict: "unreachable",
              said: "Couldn't reach listenbrainz.org to check the token. It's saved, and it will be tried when scrobbling.",
            }
          : {
              verdict: "refused",
              said: "ListenBrainz didn't accept this token. Check that it's the whole token and try again.",
            },
    ),
  remove: () => tt.setLbToken(null).then(() => {}),
  removeQuestion:
    "Remove your ListenBrainz token? Scrobbling and sending your hearts stop until you add it again.",
});

const TOKEN_FIRST = "Add your ListenBrainz token above first.";

export type LbToken = {
  saved: boolean;
  ends: string | null;
  /** The token row's hint: what it is for, or how the saved one checked out. */
  hint: string;
  refresh(): void;
};

/** The token's state, held once by the tab for its row and the switch it unlocks. */
export function useLbToken(scrobbling: boolean): LbToken {
  // THE TOKEN IS WRITE-ONLY HERE (0.13.0 round 10, the secrets store): the window learns only
  // whether one is saved and how it ends; it is pasted in, replaced or removed, never shown
  const [stored, setStored] = useState<{
    saved: boolean;
    ends: string | null;
    encrypted: boolean;
  } | null>(null);
  const refresh = useCallback((): void => {
    void tt
      .secretsStatus()
      .then((s) => setStored({ ...s.lbToken, encrypted: s.encrypted }))
      .catch(() => {});
  }, []);
  useEffect(() => refresh(), [refresh]);
  const saved = stored?.saved === true;
  const [tokenStatus, setTokenStatus] = useState<
    { valid: boolean; userName: string | null } | null | "checking" | "idle"
  >("idle");

  // ListenBrainz takes the token and refuses each listen (scrobbler's emailNeeded): read as the row
  // shows, then told as it changes
  const emailNeeded = useStore((s) => s.lbEmailNeeded);
  useEffect(() => {
    void tt
      .lbEmailNeeded()
      .then((lbEmailNeeded) => useStore.setState({ lbEmailNeeded }))
      .catch(() => undefined);
  }, []);

  const validate = async (): Promise<void> => {
    setTokenStatus("checking");
    setTokenStatus(await tt.lbValidate());
  };
  useEffect(() => {
    if (saved) void validate();
    else setTokenStatus("idle");
    // re-checked per token: whether one is saved, and how it ends
  }, [saved, stored?.ends]);

  const status = !saved
    ? "For scrobbling what you play, sending your hearts, and listing an artist's most-played songs in Liner Notes."
    : tokenStatus === "checking" || tokenStatus === "idle"
      ? "Checking token…"
      : tokenStatus === null
        ? "Can't reach listenbrainz.org. It will be retried when scrobbling."
        : tokenStatus.valid
          ? emailNeeded
            ? "ListenBrainz isn't logging what you play because your account's email isn't verified. Verify it at metabrainz.org."
            : `Token valid, ${scrobbling ? "scrobbling as" : "for"} ${tokenStatus.userName ?? "you"}.`
          : "Token rejected by ListenBrainz.";
  const kept = stored && !stored.encrypted ? ` ${secretKept("token", false)}` : "";
  return { saved, ends: stored?.ends ?? null, hint: status + kept, refresh };
}

export function ListenBrainzTokenRow({
  lb,
  scrobbling,
}: {
  lb: LbToken;
  scrobbling: boolean;
}): React.JSX.Element {
  return (
    <SettingRow label="ListenBrainz token" hint={lb.hint}>
      <SecretKeyRow
        spec={lbToken(scrobbling)}
        saved={lb.saved}
        ends={lb.ends}
        onChanged={lb.refresh}
      />
    </SettingRow>
  );
}

export function ScrobbleToggle({
  lb,
  settings,
  save,
}: SectionProps & { lb: LbToken }): React.JSX.Element {
  return (
    <div data-scrobble-row>
      <Toggle
        label="Scrobble to ListenBrainz"
        hint={
          lb.saved
            ? "Logs what you play at listenbrainz.org, sending each track's artist, title and album. Radio is never scrobbled."
            : TOKEN_FIRST
        }
        disabled={!lb.saved}
        checked={settings.lbEnabled}
        onChange={(lbEnabled) => void save({ lbEnabled })}
      />
    </div>
  );
}

export function HeartsToggle({
  lb,
  settings,
  save,
}: SectionProps & { lb: LbToken }): React.JSX.Element {
  return (
    <div data-hearts-row>
      <Toggle
        label="Send your hearts to ListenBrainz"
        hint={
          lb.saved
            ? "Marks a track as loved at listenbrainz.org when you heart it. Sends its artist, title and album, or its MusicBrainz ID. Hearts you already have aren't sent."
            : TOKEN_FIRST
        }
        disabled={!lb.saved}
        checked={settings.lbHearts}
        onChange={(lbHearts) => void save({ lbHearts })}
      />
    </div>
  );
}
