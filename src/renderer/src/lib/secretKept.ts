/** How a service's own key or token is kept, for the end of its row's hint: encrypted, or, on a
 *  system with no keyring (a Linux without one), in a file only the reader's account can read.
 *  Said before one is saved too, since that is when it matters. */
export const secretKept = (noun: string, encrypted: boolean): string =>
  encrypted
    ? `Your ${noun} is kept encrypted on your computer.`
    : `This system has no keyring, so the ${noun} is kept unencrypted in a file only your account can read.`;
