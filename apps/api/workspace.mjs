import { applyCanvas, exchange, forget, positions, verifyDraft } from "./live.mjs";
import { randomUUID } from "node:crypto";

const USER = /^[a-zA-Z0-9][a-zA-Z0-9@_.+-]{0,127}$/;
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/;
const PATH_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const REVISION = /^[0-9a-fA-F]{40}$/;
const TRACE_ID = /^[0-9a-fA-F]{32}$/;
const SPAN_ID = /^[0-9a-fA-F]{16}$/;
const MAX_SOURCE = 1024 * 1024;
const MAX_LIBRARY = 1024 * 1024;
const MAX_TRACE_SPANS = 1000;
const PRESENCE_TTL = 30_000;

function failure(status, message) {
  throw Object.assign(new Error(message), { status });
}

function text(value, label, maximum, pattern) {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum || (pattern && !pattern.test(value))) {
    failure(400, `${label} is invalid.`);
  }
  return value;
}

function identity(value) {
  return text(value, "The user", 128, USER);
}

function boundedName(value, label = "The name") {
  if (typeof value !== "string") failure(400, `${label} is invalid.`);
  const result = value.trim();
  if (result.length === 0 || result.length > 128) failure(400, `${label} is invalid.`);
  return result;
}

function integer(value, label) {
  const result = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(result) || result < 1) failure(400, `${label} is invalid.`);
  return result;
}

function sourceText(value) {
  if (typeof value !== "string" || value.length === 0 || Buffer.byteLength(value) > MAX_SOURCE) {
    failure(422, "The story source is too large or empty.");
  }
  const canonical = value.replace(/\r\n?/g, "\n");
  if (!/^\s*<\?xml\s/.test(canonical) || /<!DOCTYPE|<!ENTITY/i.test(canonical)) {
    failure(422, "The story source must be an XML document without external declarations.");
  }
  return canonical;
}

async function compileSource(compile, source) {
  try {
    const result = await compile(source);
    if (!result || !Array.isArray(result.scenes) || typeof result.html !== "string") throw new Error("bad compiler result");
    const scenes = result.scenes.map(scene => ({
      id: text(scene?.id, "The scene identifier", 256, NAME),
      title: boundedName(scene?.title, "The scene title"),
    }));
    return { scenes, html: result.html };
  } catch (error) {
    if (error?.status) throw error;
    failure(422, "The story source could not be compiled.");
  }
}

async function roleOf(connection, workspace, user) {
  return (await connection.get(
    "SELECT role FROM workspace_members WHERE workspace = ? AND member_user = ?",
    [workspace, user],
  ))?.role;
}

function requireRole(role, allowed, hidden = false) {
  if (!role) failure(hidden ? 404 : 403, hidden ? "The workspace was not found." : "You cannot change this workspace.");
  if (!allowed.includes(role)) failure(403, "You cannot change this workspace.");
}

async function audit(connection, workspace, user, action) {
  await connection.run(
    "INSERT INTO audit (id, workspace, actor, action, created) VALUES (?, ?, ?, ?, ?)",
    [randomUUID(), workspace, user, action, new Date().toISOString()],
  );
}

async function latestRevision(connection, workspace, story) {
  const row = await connection.get(
    `SELECT r.revision, r.title, r.source, r.scenes, r.author, r.created
       FROM stories s JOIN story_revisions r ON r.story = s.id
      WHERE s.workspace = ? AND s.id = ? ORDER BY r.revision DESC LIMIT 1`,
    [workspace, story],
  );
  if (!row) failure(404, "The story was not found.");
  return row;
}

function storyJson(id, row, history) {
  return {
    id,
    live: true,
    title: row.title,
    source: row.source,
    revision: Number(row.revision),
    scenes: JSON.parse(row.scenes),
    ...(history ? { history } : {}),
  };
}

async function storyForScene(connection, workspace, story, scene) {
  const storyId = text(story, "The story identifier", 64);
  const row = await latestRevision(connection, workspace, storyId);
  const scenes = JSON.parse(row.scenes);
  if (typeof scene !== "string" || !scenes.some(item => item.id === scene)) failure(400, "The scene is not part of the story.");
}

async function session(store, user) {
  return store.read(async connection => ({
    user,
    workspaces: (await connection.all(
      `SELECT w.id, w.name, m.role FROM workspace_members m
       JOIN workspaces w ON w.id = m.workspace WHERE m.member_user = ? ORDER BY w.name, w.id`,
      [user],
    )).map(row => ({ id: row.id, name: row.name, role: row.role })),
  }));
}

async function createWorkspace(store, user, data) {
  const name = boundedName(data.name, "The workspace name");
  const id = randomUUID();
  const created = new Date().toISOString();
  await store.transaction(async connection => {
    await connection.run("INSERT INTO workspaces (id, name, created) VALUES (?, ?, ?)", [id, name, created]);
    await connection.run(
      "INSERT INTO workspace_members (workspace, member_user, role, created) VALUES (?, ?, ?, ?)",
      [id, user, "owner", created],
    );
    await audit(connection, id, user, "workspace.create");
  });
  return { id };
}

async function workspaceState(store, workspace, user) {
  return store.read(async connection => {
    const workspaceRow = await connection.get("SELECT id, name FROM workspaces WHERE id = ?", [workspace]);
    const role = await roleOf(connection, workspace, user);
    if (!workspaceRow || !role) failure(404, "The workspace was not found.");
    const members = (await connection.all(
      "SELECT member_user, role FROM workspace_members WHERE workspace = ? ORDER BY member_user", [workspace],
    )).map(row => ({ user: row.member_user, role: row.role }));
    const stories = [];
    for (const row of await connection.all("SELECT id FROM stories WHERE workspace = ? ORDER BY created, id", [workspace])) {
      const revision = await latestRevision(connection, workspace, row.id);
      stories.push({ id: row.id, title: revision.title, revision: Number(revision.revision), scenes: JSON.parse(revision.scenes) });
    }
    const comments = (await connection.all(
      "SELECT id, story, scene, author, text, created, resolved FROM comments WHERE workspace = ? ORDER BY created, id", [workspace],
    )).map(row => ({ id: row.id, story: row.story, scene: row.scene, user: row.author, text: row.text, created: row.created, resolved: Boolean(row.resolved) }));
    const presence = (await connection.all(
      "SELECT member_user, story, scene, presenting FROM presence WHERE workspace = ? AND updated >= ? ORDER BY member_user",
      [workspace, Date.now() - PRESENCE_TTL],
    )).map(row => ({ user: row.member_user, story: row.story, scene: row.scene, presenting: Boolean(row.presenting) }));
    const repositories = (await connection.all(
      "SELECT name, url, revision FROM repositories WHERE workspace = ? ORDER BY name", [workspace],
    )).map(row => ({ name: row.name, url: row.url, revision: row.revision }));
    const libraries = (await connection.all(
      "SELECT name, version, visibility, workspace FROM libraries WHERE workspace = ? OR visibility = 'community' ORDER BY name, version, workspace", [workspace],
    )).map(row => ({ name: row.name, version: row.version, visibility: row.visibility, workspace: row.workspace }));
    const traces = await traceState(connection, workspace);
    const auditRows = role === "owner" ? await connection.all(
      "SELECT actor, action, created FROM audit WHERE workspace = ? ORDER BY created DESC, id DESC LIMIT 100", [workspace],
    ) : [];
    return {
      id: workspaceRow.id,
      name: workspaceRow.name,
      role,
      members,
      stories,
      comments,
      presence,
      repositories,
      libraries,
      traces,
      audit: auditRows.map(row => ({ user: row.actor, action: row.action, created: row.created })),
    };
  });
}

async function createStory(store, workspace, user, data, compile) {
  const title = boundedName(data.title, "The story title");
  const source = sourceText(data.source);
  const access = await store.read(connection => roleOf(connection, workspace, user));
  requireRole(access, ["owner", "editor"], true);
  const compiled = await compileSource(compile, source);
  const id = randomUUID();
  const created = new Date().toISOString();
  await store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    await connection.run("INSERT INTO stories (id, workspace, created) VALUES (?, ?, ?)", [id, workspace, created]);
    await connection.run(
      `INSERT INTO story_revisions (story, revision, title, source, scenes, author, created)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, 1, title, source, JSON.stringify(compiled.scenes), user, created],
    );
    await audit(connection, workspace, user, "story.create");
  });
  return { id, title, source, revision: 1, scenes: compiled.scenes, history: [{ revision: 1, user, created }] };
}

async function updateStory(store, workspace, story, user, data, compile) {
  const title = boundedName(data.title, "The story title");
  const source = sourceText(data.source);
  const expected = integer(data.revision, "The story revision");
  const access = await store.read(connection => roleOf(connection, workspace, user));
  requireRole(access, ["owner", "editor"], true);
  const compiled = await compileSource(compile, source);
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    const current = await latestRevision(connection, workspace, story);
    if (Number(current.revision) !== expected) failure(409, "The story revision is stale.");
    await verifyDraft(connection, story, data.version, {title,source});
    await connection.run("DELETE FROM story_drafts WHERE story = ?", [story]);
    const revision = expected + 1;
    const created = new Date().toISOString();
    await connection.run(
      `INSERT INTO story_revisions (story, revision, title, source, scenes, author, created)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [story, revision, title, source, JSON.stringify(compiled.scenes), user, created],
    );
    await audit(connection, workspace, user, "story.update");
    const history = await storyHistory(connection, story);
    return { id: story, title, source, revision, scenes: compiled.scenes, history };
  });
}

async function storyHistory(connection, story) {
  return (await connection.all(
    "SELECT revision, author, created FROM story_revisions WHERE story = ? ORDER BY revision", [story],
  )).map(row => ({ revision: Number(row.revision), user: row.author, created: row.created }));
}

async function getStory(store, workspace, story, user, revision) {
  return store.read(async connection => {
    if (!await roleOf(connection, workspace, user)) failure(404, "The story was not found.");
    let row;
    if (revision === null) row = await latestRevision(connection, workspace, story);
    else {
      const selected = integer(revision, "The story revision");
      row = await connection.get(
        `SELECT r.revision, r.title, r.source, r.scenes, r.author, r.created
           FROM stories s JOIN story_revisions r ON r.story = s.id
          WHERE s.workspace = ? AND s.id = ? AND r.revision = ?`,
        [workspace, story, selected],
      );
      if (!row) failure(404, "The story revision was not found.");
    }
    return storyJson(story, row, await storyHistory(connection, story));
  });
}

async function liveStory(store, workspace, story, user, action, data) {
  const write = action === "draft";
  const run = write ? store.transaction : store.read;
  return run(async connection => {
    if (write) await connection.lockWorkspace(workspace);
    const role = await roleOf(connection, workspace, user);
    requireRole(role, write ? ["owner", "editor"] : ["owner", "editor", "viewer"], true);
    const row = write ? await latestRevision(connection, workspace, story) : await connection.get(
      "SELECT MAX(r.revision) AS revision FROM stories s JOIN story_revisions r ON s.id=r.story WHERE s.workspace=? AND s.id=?",
      [workspace,story]);
    if (!row?.revision) failure(404, "The story was not found.");
    if (Number(row.revision) !== data.revision) {
      if (!write) return { peers: [] };
      failure(409, "The story revision is stale.");
    }
    return write ? exchange(connection, story, row, data) : positions(store, workspace, story, user, role, data);
  });
}

const pair = (value, min) => Array.isArray(value) && value.length === 2 &&
  value.every(n => Number.isSafeInteger(n) && n >= min && n <= 1_000_000);
const caption = value => typeof value === "string" && value.length <= 1024 && !/[\u0000-\u001f]/.test(value);

function canvasOperation(change, index, operations) {
  if (change?.op === "place" || change?.op === "unplace") {
    const { name, view, scene, at, size, shape, text } = change;
    return operations.length === 1 && typeof name === "string" && /^(box|text)-[a-f0-9]{8,32}$/.test(name) &&
      typeof view === "string" && PATH_NAME.test(view) && typeof scene === "string" && PATH_NAME.test(scene) &&
      pair(at, -1_000_000) && pair(size, 10) && ["rectangle", "text"].includes(shape) && caption(text) && !!text.trim();
  }
  if (typeof change?.path !== "string" || change.path.length > 1024) return false;
  const { op, path, value } = change;
  if (/^(views\/[^/]+\/appearances\/[^/]+\/text|model\/relations\/[^/]+\/label|model\/entities\/[^/]+\/title)$/.test(path)) {
    if (op === "remove") return !path.endsWith("/title");
    return op === "set" && value && Object.keys(value).length === 1 && caption(value.text);
  }
  if (op === "remove") return /^views\/[^/]+\/appearances\/[^/]+\/(at|size|rotate)$/.test(path);
  if (/^views\/[^/]+\/appearances\/[^/]+\/rotate$/.test(path)) {
    return op === "set" && typeof value?.source === "string" && /^-?\d{1,3}deg$/.test(value.source);
  }
  return op === "set" && /^(views\/[^/]+\/appearances\/[^/]+\/(at|size)|stories\/.+\/move\/to)$/.test(path) &&
    typeof value?.source === "string" && /^\[-?\d{1,8}(?:\.\d{1,16})?, -?\d{1,8}(?:\.\d{1,16})?\]$/.test(value.source);
}

// Build outside the transaction. A slow compilation cannot hold the workspace
// lock or commit splices after a concurrent edit or a change of membership.
async function canvasStory(store, workspace, story, user, data, compile) {
  const { revision, version, operations } = data;
  if (!Number.isSafeInteger(version) || version < 0) failure(400, "Invalid draft version.");
  async function current(connection) {
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    const row = await latestRevision(connection, workspace, story);
    if (Number(row.revision) !== revision) failure(409, "The story revision is stale.");
    return verifyDraft(connection, story, version);
  }
  const source = await store.read(current);
  if (operations !== undefined && (!Array.isArray(operations) || !operations.length || operations.length > 512 ||
      !operations.every(canvasOperation))) failure(400, "Invalid canvas edit.");
  const result = await compile(source, { operations });
  if (!operations) {
    await store.read(current);
    return { plan: result.plan };
  }
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    await current(connection);
    const checkpoint = await applyCanvas(connection, story, result.splices);
    return { ...checkpoint, plan: result.plan };
  });
}

async function draftHtml(store,workspace,story,user,query,compile) {
  const read = () => store.read(async connection => {
    requireRole(await roleOf(connection,workspace,user), ["owner","editor"], true);
    const row = await latestRevision(connection,workspace,story);
    if (Number(row.revision) !== integer(query.get("revision"),"The story revision")) failure(409,"The story revision is stale.");
    return verifyDraft(connection,story,integer(query.get("draft"),"The draft version"));
  });
  const result = await compileSource(compile, sourceText(await read()));
  await read();
  const scene = query.get("scene");
  return {html:result.html, scene:result.scenes.some(s => s.id === scene) ? scene : null};
}

async function storyHtml(store, workspace, story, user, scene, compile) {
  const saved = await getStory(store, workspace, story, user, null);
  const requested = scene === null ? null : text(scene, "The scene identifier", 256);
  if (requested !== null && !saved.scenes.some(item => item.id === requested)) failure(404, "The scene was not found.");
  const compiled = await compileSource(compile, saved.source);
  return { html: compiled.html, scene: requested };
}

async function changeMembers(store, workspace, user, data) {
  const member = identity(data.user);
  const role = data.role;
  if (!["owner", "editor", "viewer", "remove"].includes(role)) failure(400, "The member role is invalid.");
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner"], true);
    const current = await roleOf(connection, workspace, member);
    if ((role === "remove" || role !== "owner") && current === "owner") {
      const count = await connection.get("SELECT COUNT(*) AS count FROM workspace_members WHERE workspace = ? AND role = 'owner'", [workspace]);
      if (Number(count.count) <= 1) failure(409, "A workspace must keep an owner.");
    }
    if (role === "remove" || role === "viewer") {
      forget(store, workspace, member);
      await connection.run("DELETE FROM presence WHERE workspace = ? AND member_user = ?", [workspace, member]);
    }
    if (role === "remove") {
      if (current) await connection.run("DELETE FROM workspace_members WHERE workspace = ? AND member_user = ?", [workspace, member]);
    } else {
      await connection.run(
        `INSERT INTO workspace_members (workspace, member_user, role, created) VALUES (?, ?, ?, ?)
         ON CONFLICT (workspace, member_user) DO UPDATE SET role = excluded.role`,
        [workspace, member, role, new Date().toISOString()],
      );
    }
    await audit(connection, workspace, user, role === "remove" ? "member.remove" : "member.set");
    return { ok: true };
  });
}

async function addComment(store, workspace, user, data) {
  const story = text(data.story, "The story identifier", 64);
  const scene = text(data.scene, "The scene identifier", 256);
  const body = text(data.text, "The comment", 4096);
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor", "viewer"], true);
    await storyForScene(connection, workspace, story, scene);
    const id = randomUUID();
    await connection.run(
      `INSERT INTO comments (id, workspace, story, scene, author, text, created, resolved)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, workspace, story, scene, user, body, new Date().toISOString(), 0],
    );
    await audit(connection, workspace, user, "comment.create");
    return { id };
  });
}

async function resolveComment(store, workspace, comment, user, data) {
  if (typeof data.resolved !== "boolean") failure(400, "The resolved value must be true or false.");
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    const saved = await connection.get("SELECT id FROM comments WHERE workspace = ? AND id = ?", [workspace, comment]);
    if (!saved) failure(404, "The comment was not found.");
    await connection.run("UPDATE comments SET resolved = ? WHERE id = ?", [data.resolved ? 1 : 0, comment]);
    await audit(connection, workspace, user, "comment.resolve");
    return { ok: true };
  });
}

async function updatePresence(store, workspace, user, data) {
  const story = data.story ?? null;
  const scene = data.scene ?? null;
  if ((story === null) !== (scene === null)) failure(400, "Story and scene must both be set or both be null.");
  if (typeof data.presenting !== "boolean") failure(400, "The presenting value must be true or false.");
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    const role = await roleOf(connection, workspace, user);
    requireRole(role, ["owner", "editor", "viewer"], true);
    if (data.presenting && role === "viewer") failure(403, "A viewer cannot present a story.");
    if (story === null && !data.presenting) {
      forget(store, workspace, member);
      await connection.run("DELETE FROM presence WHERE workspace = ? AND member_user = ?", [workspace, user]);
      return { ok: true };
    }
    await storyForScene(connection, workspace, story, scene);
    if (data.presenting) await connection.run("UPDATE presence SET presenting = 0 WHERE workspace = ?", [workspace]);
    await connection.run(
      `INSERT INTO presence (workspace, member_user, story, scene, presenting, updated) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace, member_user) DO UPDATE SET story = excluded.story, scene = excluded.scene,
       presenting = excluded.presenting, updated = excluded.updated`,
      [workspace, user, story, scene, data.presenting ? 1 : 0, Date.now()],
    );
    return { ok: true };
  });
}

async function addRepository(store, workspace, user, data) {
  const name = text(data.name, "The repository name", 128, NAME);
  const revision = text(data.revision, "The repository revision", 40, REVISION).toLowerCase();
  let url;
  try { url = new URL(text(data.url, "The repository URL", 2048)); } catch { failure(400, "The repository URL is invalid."); }
  if (url.protocol !== "https:") failure(400, "The repository URL must use HTTPS.");
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    if (await connection.get("SELECT name FROM repositories WHERE workspace = ? AND name = ?", [workspace, name])) {
      failure(409, "The repository name already exists.");
    }
    await connection.run("INSERT INTO repositories (workspace, name, url, revision) VALUES (?, ?, ?, ?)", [workspace, name, url.href, revision]);
    await audit(connection, workspace, user, "repository.add");
    return { ok: true };
  });
}

function libraryContent(value) {
  if (typeof value !== "string" || Buffer.byteLength(value) > MAX_LIBRARY) failure(400, "The library content is invalid.");
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
  } catch { failure(400, "The library content must be a JSON object."); }
  return value;
}

async function addLibrary(store, workspace, user, data) {
  const name = text(data.name, "The library name", 128, PATH_NAME);
  const version = text(data.version, "The library version", 128, VERSION);
  const visibility = data.visibility;
  if (!["private", "community"].includes(visibility)) failure(400, "The library visibility is invalid.");
  const content = libraryContent(data.content);
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    if (await connection.get("SELECT name FROM libraries WHERE workspace = ? AND name = ? AND version = ?", [workspace, name, version])) {
      failure(409, "The library version already exists.");
    }
    await connection.run(
      "INSERT INTO libraries (workspace, name, version, visibility, content, created) VALUES (?, ?, ?, ?, ?, ?)",
      [workspace, name, version, visibility, content, new Date().toISOString()],
    );
    await audit(connection, workspace, user, "library.publish");
    return { ok: true };
  });
}

async function getLibrary(store, workspace, name, version, user) {
  return store.read(async connection => {
    const library = await connection.get(
      "SELECT content, visibility FROM libraries WHERE workspace = ? AND name = ? AND version = ?",
      [workspace, name, version],
    );
    if (!library) failure(404, "The library version was not found.");
    if (library.visibility !== "community" && !await roleOf(connection, workspace, user)) {
      failure(404, "The library version was not found.");
    }
    return { content: library.content };
  });
}

function serviceName(resource) {
  if (resource?.attributes != null && !Array.isArray(resource.attributes)) failure(400, "Invalid resource attributes.");
  const attribute = resource?.attributes?.find(item => item?.key === "service.name");
  return typeof attribute?.value?.stringValue === "string" && attribute.value.stringValue.length <= 256
    ? attribute.value.stringValue
    : "unknown";
}

function parseTraces(data) {
  if (!Array.isArray(data.resourceSpans)) failure(400, "The trace payload is invalid.");
  const result = [];
  for (const resourceSpan of data.resourceSpans) {
    const service = serviceName(resourceSpan?.resource);
    if (!Array.isArray(resourceSpan?.scopeSpans)) failure(400, "The trace payload is invalid.");
    for (const scope of resourceSpan.scopeSpans) {
      if (!Array.isArray(scope?.spans)) failure(400, "The trace payload is invalid.");
      for (const span of scope.spans) {
        if (result.length >= MAX_TRACE_SPANS) failure(400, "A trace payload may contain at most 1000 spans.");
        const traceId = text(span?.traceId, "The trace identifier", 32, TRACE_ID).toLowerCase();
        const spanId = text(span?.spanId, "The span identifier", 16, SPAN_ID).toLowerCase();
        const parentSpanId = span?.parentSpanId ? text(span.parentSpanId, "The parent span identifier", 16, SPAN_ID).toLowerCase() : null;
        const name = text(span?.name, "The span name", 256);
        const nanos = value => (typeof value === "string" && /^\d{1,20}$/.test(value)) ||
          (Number.isSafeInteger(value) && value >= 0);
        if (!nanos(span.startTimeUnixNano) || !nanos(span.endTimeUnixNano)) {
          failure(400, "Span times must be unsigned nanoseconds.");
        }
        const start = BigInt(span.startTimeUnixNano);
        const end = BigInt(span.endTimeUnixNano);
        if (end < start || end > 18_446_744_073_709_551_615n) failure(400, "A span must end after it starts.");
        result.push({ traceId, spanId, parentSpanId, name, service, start, duration: Number(end - start) / 1_000_000, failed: Number(span.status?.code) === 2 });
      }
    }
  }
  return result;
}

async function addTraces(store, workspace, user, data) {
  const spans = parseTraces(data);
  return store.transaction(async connection => {
    await connection.lockWorkspace(workspace);
    requireRole(await roleOf(connection, workspace, user), ["owner", "editor"], true);
    for (const span of spans) {
      await connection.run(
        `INSERT INTO trace_spans (workspace, trace_id, span_id, name, service, start_nanos, duration, parent_span_id, failed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (workspace, trace_id, span_id) DO NOTHING`,
        [workspace, span.traceId, span.spanId, span.name, span.service, span.start.toString(), span.duration, span.parentSpanId, span.failed ? 1 : 0],
      );
    }
    await audit(connection, workspace, user, "trace.ingest");
    return { ok: true };
  });
}

async function traceState(connection, workspace) {
  const rows = await connection.all(
    `SELECT trace_id, span_id, name, service, start_nanos, duration, parent_span_id, failed
       FROM trace_spans WHERE workspace = ? ORDER BY trace_id, span_id`, [workspace],
  );
  const groups = new Map();
  for (const row of rows) {
    const group = groups.get(row.trace_id) ?? [];
    group.push(row);
    groups.set(row.trace_id, group);
  }
  return [...groups].map(([id, spans]) => {
    spans.sort((left, right) => {
      const order = BigInt(left.start_nanos) - BigInt(right.start_nanos);
      return order < 0n ? -1 : order > 0n ? 1 : left.span_id.localeCompare(right.span_id);
    });
    const start = spans.reduce((minimum, span) => BigInt(span.start_nanos) < minimum ? BigInt(span.start_nanos) : minimum, BigInt(spans[0].start_nanos));
    const ids = new Set(spans.map(span => span.span_id));
    return {
      id,
      spans: spans.map(span => ({
        name: span.name,
        service: span.service,
        start: Number(BigInt(span.start_nanos) - start) / 1_000_000,
        duration: Number(span.duration),
        spanId: span.span_id,
        parentSpanId: span.parent_span_id,
        partial: Boolean(span.parent_span_id && !ids.has(span.parent_span_id)),
        failed: Boolean(span.failed),
      })),
    };
  });
}

/** Applies one authenticated API operation to a workspace store. */
export async function dispatch({ store, user, method, path, query, data, compile }) {
  identity(user);
  if (!store || !Array.isArray(path) || !(query instanceof URLSearchParams) || typeof compile !== "function") {
    failure(500, "The workspace service is not configured.");
  }
  const verb = String(method).toUpperCase();
  const body = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  if (verb === "GET" && path.length === 1 && path[0] === "session") return session(store, user);
  if (verb === "POST" && path.length === 1 && path[0] === "workspaces") return createWorkspace(store, user, body);
  if (path[0] !== "workspaces" || typeof path[1] !== "string") failure(404, "The operation was not found.");
  const workspace = path[1];
  if (verb === "GET" && path.length === 5 && path[2] === "libraries") {
    return getLibrary(store, workspace, path[3], path[4], user);
  }
  if (verb === "GET" && path.length === 2) return workspaceState(store, workspace, user);
  if (verb === "POST" && path.length === 3 && path[2] === "members") return changeMembers(store, workspace, user, body);
  if (verb === "POST" && path.length === 3 && path[2] === "stories") return createStory(store, workspace, user, body, compile);
  if (verb === "GET" && path.length === 4 && path[2] === "stories") return getStory(store, workspace, path[3], user, query.get("revision"));
  if (verb === "POST" && path.length === 4 && path[2] === "stories") return updateStory(store, workspace, path[3], user, body, compile);
  if (verb === "POST" && path.length === 5 && path[2] === "stories" && path[4] === "canvas") {
    return canvasStory(store, workspace, path[3], user, body, compile);
  }
  if (verb === "POST" && path.length === 5 && path[2] === "stories" && ["live","draft"].includes(path[4])) {
    return liveStory(store, workspace, path[3], user, path[4], body);
  }
  if (verb === "GET" && path.length === 5 && path[2] === "stories" && path[4] === "html") {
    if (query.has("draft")) return draftHtml(store,workspace,path[3],user,query,compile);
    return storyHtml(store, workspace, path[3], user, query.get("scene"), compile);
  }
  if (verb === "POST" && path.length === 3 && path[2] === "comments") return addComment(store, workspace, user, body);
  if (verb === "POST" && path.length === 4 && path[2] === "comments") return resolveComment(store, workspace, path[3], user, body);
  if (verb === "POST" && path.length === 3 && path[2] === "presence") return updatePresence(store, workspace, user, body);
  if (verb === "POST" && path.length === 3 && path[2] === "repositories") return addRepository(store, workspace, user, body);
  if (verb === "POST" && path.length === 3 && path[2] === "libraries") return addLibrary(store, workspace, user, body);
  if (verb === "POST" && path.length === 3 && path[2] === "traces") return addTraces(store, workspace, user, body);
  failure(404, "The operation was not found.");
}
