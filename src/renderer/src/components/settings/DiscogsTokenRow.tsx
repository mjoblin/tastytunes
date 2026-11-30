import { tt } from "@/api";
import type { SecretKeySpec } from "@/components/settings/SecretKey";
import { ServiceKeyRow } from "@/components/settings/ServiceKeyRow";

/**
 * A PERSONAL DISCOGS TOKEN (0.18.0): a pressing's details on the Liner Notes screen, who mastered
 * and pressed it and the codes that tell it apart from other pressings, for an album matched to its exact
 * release (lookups/discogs). The token is the reader's own, made in their Discogs settings, and
 * checked with Discogs as it is saved. Discogs asks that an app using its API say it isn't
 * affiliated with Discogs, which the row's note does.
 */
const DISCOGS: SecretKeySpec & { id: "discogsToken" } = {
  id: "discogsToken",
  title: "Discogs token",
  noun: "token",
  what: "Discogs lists each pressing of a record: who mastered and pressed it, and the codes that tell it apart from other pressings. With your token, the Liner Notes screen shows these details for an album matched to its exact release.",
  getStep:
    "Sign in to Discogs (an account is free), generate a personal access token under Settings › Developers, and copy it.",
  getLabel: "Open Discogs",
  getUrl: "https://www.discogs.com/settings/developers",
  placeholder: "personal access token",
  check: (token) =>
    tt.setDiscogsToken(token).then((got) =>
      got === "works"
        ? {
            verdict: "works",
            said: "The token works. The Liner Notes screen now shows a pressing's details from Discogs.",
          }
        : got === "unreachable"
          ? {
              verdict: "unreachable",
              said: "Couldn't reach Discogs to check the token. It's saved, and it will be tried when the Liner Notes screen opens on an album.",
            }
          : {
              verdict: "refused",
              said: "Discogs didn't accept this token. Check that it's the whole token and try again.",
            },
    ),
  remove: () => tt.setDiscogsToken(null).then(() => {}),
  removeQuestion:
    "Remove your Discogs token? Pressing details are no longer shown until you add it again.",
};

export function DiscogsTokenRow({ lookups }: { lookups: boolean }): React.JSX.Element {
  return (
    <ServiceKeyRow
      spec={DISCOGS}
      lookups={lookups}
      hint="Adds each pressing's details from Discogs to the Liner Notes screen, for an album matched to its exact release. Sends its barcode or catalog number to Discogs. Your token is kept encrypted on this computer."
      note="This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC."
      row="data-discogs-row"
    />
  );
}
