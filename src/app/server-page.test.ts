import type { Location, LoaderFunctionArgs } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { serverPageLoader } from "@app/server-page";

const open = (path: string, pending?: Partial<Location>) =>
  serverPageLoader(() => pending as Location | undefined)({
    request: new Request(new URL(path, window.location.origin)),
  } as LoaderFunctionArgs);

describe("serverPageLoader", () => {
  beforeEach(() => window.history.replaceState(null, "", "/login"));
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("asks the server for a path the app was sent to, with its query and hash", () => {
    const response = open("/docs/setup?os=ios", { hash: "#step-2" });
    expect(response?.headers.get("Location")).toBe("/docs/setup?os=ios#step-2");
    expect(response?.headers.get("X-Remix-Reload-Document")).toBe("true");
  });

  it("does without a hash", () => {
    expect(open("/docs/setup")?.headers.get("Location")).toBe("/docs/setup");
  });

  it("shows the 404 when the server has already answered this path with the app", () => {
    window.history.replaceState(null, "", "/docs/setup");
    expect(open("/docs/setup?os=ios")).toBeNull();
  });
});
