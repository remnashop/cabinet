import { redirectDocument, type Location, type LoaderFunctionArgs } from "react-router";

/** For the catch-all route: a path without a page here may be one the proxy in front of the cabinet serves itself. */
export function serverPageLoader(pending: () => Location | undefined) {
  return ({ request }: LoaderFunctionArgs): Response | null => {
    const { pathname, search } = new URL(request.url);
    // the address changes only after loaders run: already there means the server answered it with the app, a real 404
    if (pathname === window.location.pathname) return null;
    // request.url comes without the hash
    return redirectDocument(pathname + search + (pending()?.hash ?? ""));
  };
}
