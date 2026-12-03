import { router, type Href } from "expo-router";
import { onMarkdownLinkPress, webAppLink } from "./openWebUrl";

const WEB_APP_URL =
  process.env.EXPO_PUBLIC_PLAN_AI_WEB_URL ?? "https://plan-ai.blueberrybytes.com";

const ID = "([A-Za-z0-9_-]+)";

/** Web app pages that have a screen in the phone app. */
const IN_APP_ROUTES: { pattern: RegExp; route: (id: string) => string }[] = [
  { pattern: new RegExp(`^/docs/view/${ID}/?$`), route: (id) => `/doc/${id}` },
  { pattern: new RegExp(`^/docs/${ID}/?$`), route: (id) => `/doc/${id}` },
  { pattern: new RegExp(`^/projects/${ID}/?$`), route: (id) => `/project/${id}` },
  { pattern: new RegExp(`^/recordings/${ID}/?$`), route: (id) => `/transcript/${id}` },
];

/** The path of a link to the web app, or null for any other link. */
function webAppPath(url: string): string | null {
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  try {
    const base = new URL(WEB_APP_URL);
    const link = new URL(url);
    return link.host === base.host ? link.pathname : null;
  } catch {
    return null;
  }
}

/** The phone screen for a web app link, e.g. "/docs/view/42" gives "/doc/42". */
export function inAppRoute(url: string): string | null {
  const path = webAppPath(url)?.replace(/[?#].*$/, "");
  if (!path) return null;
  for (const { pattern, route } of IN_APP_ROUTES) {
    const match = pattern.exec(path);
    if (match) return route(match[1]);
  }
  return null;
}

/**
 * onLinkPress for Assistant answers. The server gives web app paths such as
 * "/docs/view/42". Those used to be dropped because they are not full web
 * addresses, so "Open the document" did nothing (test report of 2 December
 * 2026). A page the app has opens in the app; any other web app page opens in
 * the browser; everything else follows onMarkdownLinkPress.
 */
export function onAppLinkPress(url: string): boolean {
  const route = inAppRoute(url);
  if (route) {
    router.push(route as Href);
    return false;
  }
  if (url.startsWith("/")) {
    const full = webAppLink(WEB_APP_URL, url);
    if (full) return onMarkdownLinkPress(full);
  }
  return onMarkdownLinkPress(url);
}
