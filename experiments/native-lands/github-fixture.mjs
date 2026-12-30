// Offline GitHub release and selected-repository installation for both native test suites.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { asset } from "./package.mjs";
import { digest } from "../player-sdk/package.mjs";

export function github(data, { tag = "v1", latest = false, ownerId = 73, repositoryId = 41, repository = "owner/native" } = {}) {
  const { commit, files } = JSON.parse(gunzipSync(data));
  const permissions = { contents: "read", metadata: "read" };
  const owner = { type: "User", id: ownerId, login: repository.split("/")[0] };
  const base = "/repos/" + repository;
  const tree = Object.entries(files).map(([path, text]) => ({
    path, mode: "100644", type: "blob", sha: createHash("sha1").update("blob " + Buffer.byteLength(text) + "\0" + text).digest("hex")
  }));
  const routes = {
    "/app": { id: 9, slug: "obl-lands", permissions },
    [base + "/installation"]: { id: 25, app_id: 9, account: owner, repository_selection: "selected", permissions },
    "/app/installations/25/access_tokens": { token: "fixture-token", permissions },
    "/installation/repositories": { total_count: 1, repositories: [{ id: repositoryId, full_name: repository, owner, private: false }] },
    [base + (latest ? "/releases/latest" : "/releases/tags/" + tag)]: { id: 52, tag_name: tag, published_at: "2026-12-01", prerelease: !latest,
      assets: [{ id: 14, name: asset, state: "uploaded", size: data.length, digest: "sha256:" + digest(data) }] },
    [base + "/git/ref/tags/" + tag]: { object: { type: "commit", sha: commit } },
    [base + "/git/trees/" + commit + "?recursive=1"]: { tree, truncated: false }
  };
  return { tree, request: async (url, init) => {
    assert.equal(new URL(url).origin, "https://api.github.com");
    const path = url.slice("https://api.github.com".length);
    assert.equal(init.method, path.endsWith("access_tokens") ? "POST" : "GET");
    if (path === base + "/releases/assets/14") return new Response(data);
    assert.ok(routes[path], "Unexpected request " + path);
    return Response.json(routes[path]);
  } };
}
