/** Set while amounts are hidden on this device. */
export const HIDE_COOKIE = "hide_amounts";
type Jar = { get: (name: string) => { value: string } | undefined };
/** Looks at the value, because a cookie deleted in the same request still counts as present. */
export const isHidden = (jar: Jar) => jar.get(HIDE_COOKIE)?.value === "1";
/**
 * Stands in for the currency while amounts are hidden. Every amount in the app is written with the
 * currency from getFormat, on the server and in the browser, so none can be missed.
 */
export const HIDDEN = "HIDDEN";
export const DOTS = "•••••";
