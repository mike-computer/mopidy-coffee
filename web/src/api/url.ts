/** The web path is configured in Mopidy, so only the page's address knows it. */
export function apiUrl(path: string): URL {
  return new URL(`api/${path}`, document.baseURI);
}
