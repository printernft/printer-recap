// The Printer account menu: the same options, in the same order, on every Printer site.
// Each site copies this file unchanged (printer.fyi: site/account-menu.js) and adds its own extras where marked.
// accountMenu(me, { site, extras }) -> [{ label, href, current } | { divider: true } | { signout: true, label }]
// me: { wallet, x, name } of the signed-in account.

export const ACCOUNT_SITES = { launch: "https://printerlaunch.com", world: "https://printer.world", fyi: "https://printer.fyi" };

export function accountMenu(me, { site = "", extras = [] } = {}) {
  const S = ACCOUNT_SITES;
  const items = [
    { label: "My profile", href: S.launch + "/community/account" },
    { label: "Wallets and connections", href: S.launch + "/connections" },
    { label: "Play Printer World", href: S.world + "/" },
    { label: "My Printer recap", href: S.fyi + "/recap/" + encodeURIComponent(me?.wallet || "") },
    { label: "Launch a coin", href: S.launch + "/launch" },
  ].map((i) => ({ ...i, current: !!site && i.href.startsWith(S[site] || "\u0000") }));
  if (extras.length) items.push({ divider: true }, ...extras);
  items.push({ divider: true }, { signout: true, label: "Sign out everywhere" });
  return items;
}
