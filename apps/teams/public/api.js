/** An answer from the teams service that did not complete the requested operation. */
export class ApiError extends Error {
  constructor(status, message, body = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** Same-origin JSON client. A bearer token is held in memory and never persisted. */
export class TeamsApi {
  #fetch;
  #token = "";

  constructor(fetcher = globalThis.fetch.bind(globalThis)) {
    this.#fetch = fetcher;
  }

  setToken(token) {
    this.#token = token.trim();
  }

  async get(path) {
    return this.#request("GET", path);
  }

  async post(path, body) {
    return this.#request("POST", path, body);
  }

  async postKeepalive(path, body) {
    return this.#request("POST", path, body, true);
  }

  async blob(path) {
    const headers = new Headers();
    if (this.#token) headers.set("Authorization", `Bearer ${this.#token}`);
    const response = await this.#fetch(path, { headers, credentials: "same-origin" });
    if (!response.ok) {
      const answer = await response.text();
      throw new ApiError(response.status, answer || `Request failed with ${response.status}.`);
    }
    return response.blob();
  }

  async #request(method, path, body, keepalive = false) {
    const headers = new Headers({ Accept: "application/json" });
    if (this.#token) headers.set("Authorization", `Bearer ${this.#token}`);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const response = await this.#fetch(path, {
      method,
      headers,
      credentials: "same-origin",
      keepalive,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const type = response.headers.get("content-type") ?? "";
    const answer = type.includes("application/json") ? await response.json() : await response.text();
    if (!response.ok) {
      const message = answer && typeof answer === "object" && "error" in answer ? String(answer.error) : String(answer || `Request failed with ${response.status}.`);
      throw new ApiError(response.status, message, answer);
    }
    return answer;
  }
}

/** The API path of one workspace, with every identifier encoded as a path segment. */
export function workspacePath(workspace, suffix = "") {
  return `/api/workspaces/${encodeURIComponent(workspace)}${suffix}`;
}

/** The API path of one story inside a workspace. */
export function storyPath(workspace, story, suffix = "") {
  return workspacePath(workspace, `/stories/${encodeURIComponent(story)}${suffix}`);
}
