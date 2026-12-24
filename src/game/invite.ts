/** The address a friend opens to join. Reloading it returns to the match. */
export const inviteLink = (code: string): string =>
  `${typeof window === "undefined" ? "" : window.location.origin}/?match=${code}`
