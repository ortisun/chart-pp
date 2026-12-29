import { bindCanvas } from "./canvas.js";
import { bindDraft } from "./draft.js";
import { sharePointers } from "./pointers.js";
import { ApiError, TeamsApi, storyPath, workspacePath } from "./api.js";
import { activePresenter, canEdit, canManageMembers, jsonObject, otlpBody, relativeTime, spanPhase, traceTree } from "./model.js";

const api = new TeamsApi();
const byId = (id) => document.getElementById(id);
const refs = Object.fromEntries([
  "main", "workspace-select", "new-workspace", "connection-state", "identity", "workspace-grid", "workspace-role", "workspace-title",
  "new-story", "stories", "stories-empty", "presence", "presence-count", "story-revision", "story-title", "scene-select",
  "follow-presenter", "present", "history", "preview-tab", "source-tab", "preview-panel", "source-panel", "story-frame", "stage-empty",
  "canvas-box", "canvas-text", "canvas-label", "caption-form", "caption-scope", "caption-value", "caption-cancel", "canvas-hint",
  "canvas-tab", "canvas-panel", "canvas-undo", "canvas-redo", "canvas-save", "canvas-state", "canvas-zoom", "drawing",
  "source-form", "source-title", "source-text", "source-help", "save-state", "download-source", "comment-count", "comment-form",
  "comment-text", "comments", "members", "member-form", "member-user", "member-role", "audit-section", "audit", "repositories",
  "repository-form", "repository-name", "repository-url", "repository-revision", "libraries", "library-form", "library-name",
  "library-version", "library-visibility", "library-content", "library-output", "traces", "trace-form", "trace-content",
  "auth-dialog", "auth-form", "auth-token", "workspace-dialog", "workspace-form", "workspace-name", "story-dialog", "new-story-form",
  "new-story-title", "new-story-source", "history-dialog", "history-form", "versions", "history-source", "history-help",
  "restore-version", "notice", "sharing", "live-people", "pointers", "copy-story",
].map((id) => [id, byId(id)]));

const link = new URLSearchParams(window.location.search);
let linkedStory = link.get("story");
let canvas, draft, pointers, renderTimer, saving = false, shownVersion = 0;
let activePeers = [];
function switching() {
  if (canvas?.editing) {
    announce("Apply or cancel the label before leaving the drawing.", "error");
    return false;
  }
  if (!draft || (!saving && !state.dirty)) return true;
  announce("Wait for the draft to sync before leaving, or download your changes first.", "error");
  return false;
}
function disconnect() {
  canvas?.stop();
  canvas = null;
  refs["canvas-tab"].hidden = true;
  draft?.stop();
  pointers?.stop();
  draft = pointers = null;
  activePeers = [];
  clearTimeout(renderTimer);
  refs.sharing.hidden = true;
  shownVersion = 0;
  delete refs["story-frame"].dataset.scene;
}
const state = {
  session: null,
  workspace: null,
  story: null,
  scene: null,
  previewUrl: null,
  dirty: false,
  presenting: false,
  drafts: new Map(),
  historySource: null,
  historyRevision: null,
  retry: null,
  workspaceRequest: 0,
  storyRequest: 0,
  previewRequest: 0,
};

function node(tag, attributes = {}, ...children) {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (name === "class") made.className = value;
    else if (name === "text") made.textContent = value;
    else if (name.startsWith("data-")) made.setAttribute(name, value);
    else if (name in made) made[name] = value;
    else made.setAttribute(name, value);
  }
  made.append(...children.filter((child) => child !== null));
  return made;
}

function announce(message, kind = "status") {
  refs.notice.textContent = message;
  refs.notice.dataset.kind = kind;
  refs.notice.hidden = false;
  window.clearTimeout(announce.timer);
  announce.timer = window.setTimeout(() => { refs.notice.hidden = true; }, kind === "error" ? 9000 : 4000);
}

function connection(label, condition) {
  refs["connection-state"].textContent = label;
  refs["connection-state"].dataset.state = condition;
}

function clearStoryView() {
  disconnect();
  state.storyRequest += 1;
  state.previewRequest += 1;
  state.story = null;
  state.scene = null;
  state.presenting = false;
  state.historySource = null;
  state.historyRevision = null;
  if (refs["history-dialog"].open) refs["history-dialog"].close();
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  state.previewUrl = null;
  refs["story-frame"].src = "about:blank";
  refs["story-frame"].removeAttribute("aria-busy");
  refs["stage-empty"].hidden = false;
  refs["story-title"].textContent = "Shared story";
  refs["story-revision"].textContent = "Choose a story";
  refs["scene-select"].replaceChildren();
  refs["scene-select"].disabled = true;
  refs["source-title"].value = "";
  refs["source-text"].value = "";
  refs["source-help"].textContent = "Saving checks the revision first. A conflict keeps your text in this editor.";
  refs["save-state"].textContent = "Saved";
  refs.present.textContent = "Present";
  refs.present.setAttribute("aria-pressed", "false");
  refs.present.disabled = true;
  refs.history.disabled = true;
  refs.versions.replaceChildren();
  refs["history-source"].value = "";
  refs["history-help"].textContent = "Choose a revision to inspect it.";
  refs.comments.replaceChildren();
  refs["comment-count"].textContent = "0";
  refs["comment-text"].disabled = true;
  refs["comment-form"].querySelector("button").disabled = true;
  switchStoryView(false);
}

function clearWorkspaceView(clearSession = false) {
  state.workspaceRequest += 1;
  clearStoryView();
  state.workspace = null;
  refs["workspace-title"].textContent = "Workspace unavailable";
  refs["workspace-role"].textContent = "No workspace open";
  refs.stories.replaceChildren();
  refs["stories-empty"].hidden = false;
  refs.presence.replaceChildren();
  refs["presence-count"].textContent = "0";
  refs.members.replaceChildren();
  refs.audit.replaceChildren();
  refs.repositories.replaceChildren();
  refs.libraries.replaceChildren();
  traceSnapshot = "";
  refs.traces.replaceChildren();
  refs["library-output"].textContent = "";
  refs["new-story"].disabled = true;
  formEnabled(refs["member-form"], false);
  formEnabled(refs["repository-form"], false);
  formEnabled(refs["library-form"], false);
  formEnabled(refs["trace-form"], false);
  if (clearSession) {
    state.session = null;
    refs["workspace-select"].replaceChildren();
    refs.identity.textContent = "";
  }
}

async function authorized(operation, active = () => true) {
  try {
    const answer = await operation();
    if (active()) connection("Connected", "online");
    return answer;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearWorkspaceView(true);
      state.retry = operation;
      if (!refs["auth-dialog"].open) refs["auth-dialog"].showModal();
      connection("Sign in required", "offline");
      return null;
    }
    if (active()) {
      connection("Could not connect", "offline");
      announce(error instanceof Error ? error.message : String(error), "error");
    }
    throw error;
  }
}

function formEnabled(form, enabled) {
  for (const control of form.elements) control.disabled = !enabled;
}

function renderSession() {
  const previous = refs["workspace-select"].value;
  refs["workspace-select"].replaceChildren(...state.session.workspaces.map((workspace) => node("option", { value: workspace.id, text: `${workspace.name} · ${workspace.role}` })));
  refs.identity.textContent = state.session.user;
  const chosen = state.session.workspaces.some(({ id }) => id === previous) ? previous : state.session.workspaces[0]?.id;
  refs["workspace-select"].value = chosen ?? "";
  refs.main.hidden = false;
  if (!chosen) {
    refs["workspace-title"].textContent = "No workspace yet";
    refs["workspace-role"].textContent = "Create the first workspace";
    refs["new-story"].disabled = true;
  }
  return chosen;
}

async function loadSession(preferredWorkspace = null) {
  const session = await authorized(() => api.get("/api/session"));
  if (!session) return;
  state.session = session;
  const chosen = renderSession();
  preferredWorkspace ??= linkedStory && link.get("workspace");
  const workspace = preferredWorkspace && session.workspaces.some(({ id }) => id === preferredWorkspace) ? preferredWorkspace : chosen;
  if (workspace) {
    refs["workspace-select"].value = workspace;
    await loadWorkspace(workspace);
  }
}

function stashDraft() {
  if (!state.story || !state.dirty || draft) return;
  state.drafts.set(state.story.id, { title: refs["source-title"].value, source: refs["source-text"].value, revision: state.story.revision });
}

function renderStories() {
  const stories = state.workspace.stories ?? [];
  refs.stories.replaceChildren(...stories.map((story) => {
    const button = node("button", { type: "button", "aria-current": String(story.id === state.story?.id) },
      node("span", { text: story.title }), node("small", { text: `r${story.revision}` }));
    button.addEventListener("click", () => loadStory(story.id));
    return node("li", {}, button);
  }));
  refs["stories-empty"].hidden = stories.length !== 0;
}

function renderPresence() {
  const presence = [...(state.workspace.presence ?? [])];
  if (state.story) {
    for (const user of [state.session.user,...activePeers]) {
      if (!presence.some(item => item.user === user)) presence.push({user, story:state.story.id});
    }
  }
  refs["presence-count"].textContent = String(presence.length);
  refs.presence.replaceChildren(...presence.map((entry) => node("li", {},
    node("span", { text: entry.user }),
    node("small", { text: entry.presenting ? "presenting" : entry.story ? "viewing" : "online" }),
  )));
}

function renderComments() {
  const comments = (state.workspace.comments ?? []).filter((comment) => comment.story === state.story?.id && (!state.scene || !comment.scene || comment.scene === state.scene));
  refs["comment-count"].textContent = String(comments.filter(({ resolved }) => !resolved).length);
  refs.comments.replaceChildren(...comments.map((comment) => {
    const resolve = node("button", { type: "button", text: comment.resolved ? "Reopen" : "Resolve", hidden: !canEdit(state.workspace.role) });
    resolve.addEventListener("click", () => updateComment(comment.id, !comment.resolved));
    return node("li", { "data-resolved": String(comment.resolved) },
      node("div", { class: "team-comment-meta" }, node("strong", { text: comment.user }), node("span", { text: relativeTime(comment.created) })),
      node("p", { text: comment.text }),
      node("div", { class: "team-comment-meta" }, node("span", { text: comment.scene ? `Scene ${comment.scene}` : "Whole story" }), resolve),
    );
  }));
  refs["comment-text"].disabled = !state.story;
  refs["comment-form"].querySelector("button").disabled = !state.story;
}

function renderMembers() {
  refs.members.replaceChildren(...(state.workspace.members ?? []).map((member) => node("li", {},
    node("span", { text: member.user }), node("strong", { text: member.role }),
  )));
  refs.audit.replaceChildren(...(state.workspace.audit ?? []).map((entry) => node("li", {},
    node("strong", { text: entry.user }), document.createTextNode(` ${entry.action} · ${relativeTime(entry.created)}`),
  )));
  refs["audit-section"].hidden = state.workspace.role !== "owner";
}

function renderRepositories() {
  refs.repositories.replaceChildren(...(state.workspace.repositories ?? []).map((repository) => node("li", {},
    node("span", {}, node("strong", { text: repository.name }), node("div", { class: "team-record-meta", text: repository.revision })),
    node("a", { href: repository.url, target: "_blank", rel: "noreferrer", text: "Open" }),
  )));
}

function renderLibraries() {
  refs.libraries.replaceChildren(...(state.workspace.libraries ?? []).map((library) => {
    const read = node("button", { type: "button", class: "team-quiet", text: "Inspect" });
    read.addEventListener("click", () => inspectLibrary(library));
    return node("li", {}, node("span", {}, node("strong", { text: `${library.name} ${library.version}` }), node("div", { class: "team-record-meta", text: `${library.visibility} · ${library.workspace}` })), read);
  }));
}

function spanList(spans, rows) {
  const list = node("ul", { class: "team-spans" });
  for (const span of spans) {
    const row = node("div", { class: "team-span", "data-partial": String(Boolean(span.partial)), "data-failed": String(Boolean(span.failed)) },
      node("span", {}, node("strong", { text: span.name }), document.createTextNode(` · ${span.service}`)),
      node("span", { text: `${span.start}–${span.start + span.duration} ms` }),
    );
    const phase = node("small");
    row.append(phase);
    rows.push({ row, span, phase });
    list.append(node("li", {}, row, span.children.length ? spanList(span.children, rows) : null));
  }
  return list;
}

function traceReplay(trace) {
  const rows = [];
  const tree = spanList(traceTree(trace.spans), rows);
  const end = trace.spans.reduce((last, span) => Math.max(last, span.start + span.duration), 0);
  const play = node("button", { type: "button", text: "Replay", disabled: !end });
  const seek = node("input", { type: "range", min: "0", max: "1000", value: "1000", disabled: !end,
    "aria-label": "Time in trace " + trace.id });
  const clock = node("output");
  const controls = node("div", { class: "team-replay" }, play, seek, clock);
  let frame;
  let position = 1;
  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    play.textContent = position >= 1 ? "Replay" : "Play";
  };
  const draw = (fraction) => {
    position = Math.min(1, fraction);
    const time = position * end;
    seek.value = String(Math.round(position * 1000));
    clock.textContent = Number(time.toFixed(3)) + " ms";
    seek.setAttribute("aria-valuetext", clock.textContent);
    for (const { span, row, phase } of rows) {
      const state = spanPhase(span, time);
      if (row.dataset.phase === state) continue;
      row.dataset.phase = state;
      row.dataset.failed = String(state === "failed");
      phase.textContent = (span.partial ? "partial · " : "") + state;
    }
  };
  seek.addEventListener("input", () => { draw(Number(seek.value) / 1000); stop(); });
  play.addEventListener("click", () => {
    if (frame !== undefined) return stop();
    if (position >= 1) draw(0);
    const duration = Math.max(5000, Math.min(60000, end));
    const origin = performance.now() - position * duration;
    play.textContent = "Pause";
    const tick = () => {
      if (!controls.isConnected) return;
      draw((performance.now() - origin) / duration);
      if (position < 1) frame = requestAnimationFrame(tick);
      else stop();
    };
    frame = requestAnimationFrame(tick);
  });
  draw(1);
  return node("article", { class: "team-trace" }, node("h3", { text: "Trace " + trace.id }), controls, tree);
}

// Keep the playback clock and keyboard focus through unrelated presence refreshes.
let traceSnapshot = "";
function renderTraces() {
  const traces = state.workspace.traces ?? [];
  const snapshot = JSON.stringify([state.workspace.id, traces]);
  if (traceSnapshot === snapshot) return;
  refs.traces.replaceChildren(...traces.map(traceReplay));
  traceSnapshot = snapshot;
}

function applyPermissions() {
  const edit = canEdit(state.workspace.role);
  refs["new-story"].disabled = !edit;
  formEnabled(refs["source-form"], edit && Boolean(state.story));
  refs["download-source"].disabled = !state.story;
  if (draft) {
    refs["source-form"].querySelector("button[type=submit]").disabled = saving || !draft.ready || !draft.version;
    refs["source-title"].disabled = refs["source-text"].disabled = saving || draft.dropping || !edit || draft.version === null;
    refs["canvas-tab"].hidden = !edit;
    refs["canvas-save"].disabled = saving || !draft.ready || !draft.version;
    canvas?.controls();
    refs["canvas-state"].textContent = saving ? "Saving" : refs["save-state"].textContent;
  }
  formEnabled(refs["member-form"], canManageMembers(state.workspace.role));
  formEnabled(refs["repository-form"], edit);
  formEnabled(refs["library-form"], edit);
  formEnabled(refs["trace-form"], edit);
  refs.present.disabled = !state.story || state.workspace.role === "viewer";
  refs.history.disabled = !state.story || !!canvas?.editing;
  refs["restore-version"].disabled = !edit || state.historySource === null;
}

function renderWorkspace() {
  refs["workspace-title"].textContent = state.workspace.name;
  refs["workspace-role"].textContent = `${state.workspace.role} access`;
  renderStories();
  renderPresence();
  renderComments();
  renderMembers();
  renderRepositories();
  renderLibraries();
  renderTraces();
  applyPermissions();
}

async function loadWorkspace(id, quiet = false) {
  const request = ++state.workspaceRequest;
  if (!quiet) connection("Opening workspace", "loading");
  let workspace;
  try {
    workspace = await authorized(
      () => api.get(workspacePath(id)),
      () => request === state.workspaceRequest && refs["workspace-select"].value === id,
    );
  } catch (error) {
    if (request === state.workspaceRequest && refs["workspace-select"].value === id
      && error instanceof ApiError && (error.status === 403 || error.status === 404)) clearWorkspaceView(false);
    return;
  }
  if (!workspace) return;
  if (request !== state.workspaceRequest || refs["workspace-select"].value !== id) return;
  const newRole = state.workspace && state.workspace.role !== workspace.role;
  state.workspace = workspace;
  renderWorkspace();
  if (linkedStory) {
    const requested = linkedStory;
    linkedStory = null;
    if (workspace.stories.some(s => s.id === requested)) {
      await loadStory(requested, { scene: link.get("scene"), canvas: link.get("view") === "canvas" });
      return;
    }
    announce("The linked story is not available to this account.", "error");
  }
  if (newRole && state.story) { const story = state.story.id; clearStoryView(); await loadStory(story); return; }
  const currentStillExists = workspace.stories.some(({ id: story }) => story === state.story?.id);
  if (!currentStillExists && workspace.stories[0]) await loadStory(workspace.stories[0].id);
  else if (!currentStillExists) clearStoryView();
  else if (state.story && !state.dirty) {
    const current = workspace.stories.find(({ id: story }) => story === state.story.id);
    if (current && current.revision !== state.story.revision) await loadStory(current.id, { preserveScene: true });
  }
  await followIfNeeded();
}

function connectStory(workspace,story) {
  const url = storyPath(workspace,story.id);
  const revision = story.revision;
  const canWrite = canEdit(state.workspace.role);
  const address = new URL(window.location.href);
  address.search = new URLSearchParams({workspace,story:story.id});
  window.history.replaceState(null,"",address);
  refs.sharing.hidden = false;
  pointers = sharePointers({api, url, refs, revision, canWrite, scene:()=>state.scene ?? "",
    people(users) { activePeers = users; renderPresence(); },
    canvas: () => canvas,
    version:()=>!refs["canvas-panel"].hidden ? canvas?.version ?? 0 :
      refs["source-panel"].hidden ? shownVersion : draft?.version ?? 0});
  if (!canWrite) return;
  let previous = 0;
  draft = bindDraft({api,url,revision, fields:{title:refs["source-title"],source:refs["source-text"]},
    changed(version,pending) {
      if (saving) return;
      state.dirty = pending;
      refs["save-state"].textContent = pending ? "Syncing…" : version ? "Draft synced" : "Saved";
      refs["source-help"].textContent = "Editors share this draft. Save changes to publish a new revision for viewers.";
      if (version !== previous) {
        previous = version;
        clearTimeout(renderTimer);
        renderTimer = setTimeout(()=>{ if (!refs["preview-panel"].hidden) void loadPreview(); },520);
      }
      applyPermissions();
      if (!pending && !refs["canvas-panel"].hidden) canvas?.refresh();
    },
    stale(error,pending) {
      if (saving) return;
      if (error.status !== 409) { clearStoryView(); void loadWorkspace(workspace,true); return; }
      if (!pending) { void loadStory(story.id,{preserveScene:true}); return; }
      state.dirty = true;
      refs["save-state"].textContent = "New revision";
      refs["source-help"].textContent = "Someone saved while you were away. Download your text before reopening the story.";
      refs["source-title"].readOnly = refs["source-text"].readOnly = true;
      applyPermissions();
    },
    failed(error) {
      refs["save-state"].textContent = "Waiting to sync";
      refs["source-help"].textContent = error.message + " Keep this tab open while the editor retries.";
      applyPermissions();
    },
  });
  canvas = bindCanvas({ api, url, revision, draft, refs, scene: () => state.scene,
    report: message => announce(message, "error"), share: () => pointers?.refresh(),
    blocked: () => saving || !draft?.ready });
}

async function loadStory(id, options = {}) {
  if (!state.workspace) return;
  const workspace = state.workspace.id;
  if (!options.preserveScene && !switching()) return;
  if (state.story?.id !== id) {
    stashDraft();
    clearStoryView();
  }
  const request = ++state.storyRequest;
  let story;
  try {
    story = await authorized(
      () => api.get(storyPath(workspace, id)),
      () => request === state.storyRequest && state.workspace?.id === workspace,
    );
  } catch (error) {
    if (request === state.storyRequest && state.workspace?.id === workspace
      && error instanceof ApiError && (error.status === 403 || error.status === 404)) clearStoryView();
    return;
  }
  if (!story) return;
  if (request !== state.storyRequest || state.workspace?.id !== workspace) return;
  // A keystroke may have landed while we were fetching the newer revision.
  if (draft && state.dirty) return;
  const unfinished = options.preserveScene && state.story?.id === id ? canvas?.unfinished() : null;
  disconnect();
  refs["source-title"].readOnly = refs["source-text"].readOnly = false;
  state.story = story;
  const local = state.drafts.get(id);
  refs["source-title"].value = local?.revision === story.revision ? local.title : story.title;
  refs["source-text"].value = local?.revision === story.revision ? local.source : story.source;
  state.dirty = Boolean(local && local.revision === story.revision);
  refs["save-state"].textContent = state.dirty ? "Unsaved draft" : "Saved";
  refs["story-title"].textContent = story.title;
  refs["story-revision"].textContent = `Revision ${story.revision}`;
  refs["scene-select"].replaceChildren(...(story.scenes ?? []).map((scene) => node("option", { value: scene.id, text: scene.title })));
  refs["scene-select"].disabled = story.scenes?.length === 0;
  const prior = options.preserveScene ? state.scene : options.scene;
  state.scene = story.scenes?.some(({ id: scene }) => scene === prior) ? prior : story.scenes?.[0]?.id ?? null;
  refs["scene-select"].value = state.scene ?? "";
  refs["stage-empty"].hidden = true;
  refs.history.disabled = false;
  renderStories();
  renderComments();
  if (story.live) connectStory(workspace,story);
  if (unfinished && canvas) canvas.resume(unfinished);
  applyPermissions();
  if (options.canvas && canvas) switchStoryView(false, true);
  await loadPreview();
  await sendPresence();
}

async function loadPreview() {
  if (!refs["canvas-panel"].hidden && canvas) {
    delete refs["story-frame"].dataset.scene;
    canvas.refresh();
    return;
  }
  if (!state.story || !state.workspace) return;
  const request = ++state.previewRequest;
  const workspace = state.workspace.id;
  const story = state.story.id;
  refs["story-frame"].setAttribute("aria-busy", "true");
  const version = draft?.version ?? 0;
  const query = "?" + new URLSearchParams({pointers:"1", ...(state.scene ? {scene:state.scene} : {}),
    ...(version ? {draft:version,revision:state.story.revision} : {})});
  let blob;
  try {
    blob = await authorized(
      () => api.blob(storyPath(workspace, story, `/html${query}`)),
      () => request === state.previewRequest && state.workspace?.id === workspace && state.story?.id === story,
    );
  } catch (error) {
    if (request === state.previewRequest && state.workspace?.id === workspace && state.story?.id === story) {
      refs["story-frame"].removeAttribute("aria-busy");
      if (error.status === 403 || error.status === 404) clearStoryView();
      else if (version) refs["story-revision"].textContent = "Draft " + version + " needs attention · Showing " + (shownVersion ? "draft " + shownVersion : "saved revision");
    }
    return;
  }
  if (!blob || (version && version !== draft?.version)) return;
  if (request !== state.previewRequest || state.workspace?.id !== workspace || state.story?.id !== story) return;
  if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
  shownVersion = version;
  refs["story-frame"].dataset.scene = state.scene;
  pointers?.refresh(true);
  refs["story-revision"].textContent = "Revision " + state.story.revision + (version ? " · Shared draft " + version : "");
  state.previewUrl = URL.createObjectURL(blob);
  refs["story-frame"].src = state.previewUrl;
  refs["story-frame"].removeAttribute("aria-busy");
}

async function sendPresence() {
  if (!state.workspace) return;
  try {
    await authorized(() => api.post(workspacePath(state.workspace.id, "/presence"), {
      story: state.story?.id ?? null,
      scene: state.scene ?? null,
      presenting: state.presenting && state.workspace.role !== "viewer",
    }));
  } catch { /* The connection indicator and notice already explain the failure. */ }
}

async function followIfNeeded() {
  if (canvas?.editing || !refs["follow-presenter"].checked || !state.workspace) return;
  const presenter = activePresenter(state.workspace.presence ?? [], state.session.user);
  if (!presenter?.story) return;
  if (state.story?.id !== presenter.story) await loadStory(presenter.story);
  if (state.story?.id !== presenter.story) return;
  if (presenter.scene && state.story?.scenes.some(({ id }) => id === presenter.scene) && state.scene !== presenter.scene) {
    state.scene = presenter.scene;
    refs["scene-select"].value = state.scene;
    await loadPreview();
    renderComments();
  }
}

async function saveStory(title = refs["source-title"].value, source = refs["source-text"].value) {
  if (!state.story || !state.workspace) return;
  const workspace = state.workspace.id;
  const story = state.story.id;
  const revision = state.story.revision;
  if (canvas?.editing || (draft && (!draft.ready || saving))) return;
  const version = draft?.version;
  saving = true;
  applyPermissions();
  refs["save-state"].textContent = "Saving";
  try {
    const saved = await authorized(
      () => api.post(storyPath(workspace, story), { title, source, revision, version }),
      () => state.workspace?.id === workspace && state.story?.id === story,
    );
    if (!saved || state.workspace?.id !== workspace || state.story?.id !== story) return;
    if (draft) {
      disconnect();
      state.dirty = false;
      announce("Saved as a new revision.");
      await loadStory(story,{preserveScene:true});
      return;
    }
    state.story = saved.id ? saved : { ...state.story, ...saved, title, source };
    state.dirty = false;
    state.drafts.delete(state.story.id);
    refs["save-state"].textContent = "Saved";
    refs["story-title"].textContent = state.story.title;
    refs["story-revision"].textContent = `Revision ${state.story.revision}`;
    announce("Saved as a new revision.");
    await loadWorkspace(workspace, true);
    await loadPreview();
  } catch (error) {
    if (state.workspace?.id !== workspace || state.story?.id !== story) return;
    refs["save-state"].textContent = "Not saved";
    if (error instanceof ApiError && error.status === 409) {
      state.dirty = !draft;
      refs["source-help"].textContent = "This story changed in the workspace. Your text is still here. Open History to compare it with the newest revision.";
    }
  } finally {
    saving = false;
    if (state.workspace) applyPermissions();
  }
}

async function updateComment(id, resolved) {
  await authorized(() => api.post(workspacePath(state.workspace.id, `/comments/${encodeURIComponent(id)}`), { resolved }));
  await loadWorkspace(state.workspace.id, true);
}

async function inspectLibrary(library) {
  const owner = library.workspace || state.workspace.id;
  const workspace = state.workspace.id;
  const result = await authorized(() => api.get(workspacePath(owner, `/libraries/${encodeURIComponent(library.name)}/${encodeURIComponent(library.version)}`)));
  if (result && state.workspace?.id === workspace) refs["library-output"].textContent = JSON.stringify(jsonObject(result.content, "The library"), null, 2);
}

function switchStoryView(source, drawing = false) {
  if (canvas?.editing && !drawing && !switching()) return;
  const selectedTab = drawing ? "canvas-tab" : source ? "source-tab" : "preview-tab";
  [refs["preview-tab"], refs["canvas-tab"], refs["source-tab"]].forEach((tab) => {
    const selected = tab.id === selectedTab;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  refs["preview-panel"].hidden = source || drawing;
  refs["canvas-panel"].hidden = !drawing;
  if (drawing) { canvas?.paint(); canvas?.refresh(); }
  else canvas?.hide();
  refs["source-panel"].hidden = !source;
  pointers?.refresh();
  if (!source && !drawing && state.story && (shownVersion !== (draft?.version ?? 0) ||
      refs["story-frame"].dataset.scene !== state.scene)) void loadPreview();
}

function switchDetail(name) {
  document.querySelectorAll("[data-detail]").forEach((button) => {
    const selected = button.dataset.detail === name;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll(".team-detail-panel").forEach((panel) => { panel.hidden = panel.id !== `detail-${name}`; });
}

function moveTab(event) {
  const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const tabs = [...event.currentTarget.querySelectorAll("[role=tab]:not([hidden])")];
  const current = event.target.closest?.("[role=tab]");
  const at = tabs.indexOf(current);
  if (at < 0) return;

  let next = at;
  if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabs.length - 1;
  else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (at - 1 + tabs.length) % tabs.length;
  else next = (at + 1) % tabs.length;

  event.preventDefault();
  tabs[next].click();
  tabs[next].focus();
}

async function openHistory() {
  if (!state.story) return;
  refs.versions.replaceChildren(...(state.story.history ?? []).map((version) => {
    const button = node("button", { type: "button", text: `Revision ${version.revision} · ${version.user} · ${relativeTime(version.created)}` });
    button.addEventListener("click", () => viewRevision(version.revision, button));
    return node("li", {}, button);
  }));
  refs["history-source"].value = "";
  state.historySource = null;
  state.historyRevision = null;
  applyPermissions();
  refs["history-dialog"].showModal();
}

async function viewRevision(revision, button) {
  const workspace = state.workspace.id;
  const story = state.story.id;
  const answer = await authorized(() => api.get(storyPath(workspace, story, `?revision=${encodeURIComponent(revision)}`)));
  if (!answer || state.workspace?.id !== workspace || state.story?.id !== story) return;
  document.querySelectorAll("#versions button").forEach((item) => item.setAttribute("aria-current", String(item === button)));
  refs["history-source"].value = answer.source;
  state.historySource = answer.source;
  state.historyRevision = revision;
  refs["history-help"].textContent = `Revision ${revision}. Restoring copies this source into a new revision.`;
  applyPermissions();
}

refs["auth-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  api.setToken(refs["auth-token"].value);
  refs["auth-token"].value = "";
  refs["auth-dialog"].close();
  const retry = state.retry;
  state.retry = null;
  if (retry) {
    try { await retry(); await loadSession(state.workspace?.id); } catch { refs["auth-dialog"].showModal(); }
  } else await loadSession();
});

refs["new-workspace"].addEventListener("click", () => switching() && refs["workspace-dialog"].showModal());
refs["workspace-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { refs["workspace-dialog"].close(); return; }
  const created = await authorized(() => api.post("/api/workspaces", { name: refs["workspace-name"].value }));
  if (!created) return;
  refs["workspace-dialog"].close();
  refs["workspace-name"].value = "";
  await loadSession(created.id);
});

refs["workspace-select"].addEventListener("change", () => {
  if (!switching()) { refs["workspace-select"].value = state.workspace.id; return; }
  stashDraft();
  clearWorkspaceView(false);
  loadWorkspace(refs["workspace-select"].value);
});

refs["new-story"].addEventListener("click", () => {
  if (!switching()) return;
  refs["new-story-title"].value = "Shared story";
  refs["new-story-source"].value = `<?xml version="1.0" encoding="UTF-8"?>
<lcl xmlns="https://github.com/ortisun/lonely-chart/lcl/1.0"
     xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
     xsi:schemaLocation="https://github.com/ortisun/lonely-chart/lcl/1.0 https://raw.githubusercontent.com/ortisun/chart-pp/main/packages/contracts/lcl-1.0.xsd"
     version="1.0">
  <document id="shared-story" title="Shared story" language="en"/>
  <model><entities/></model>
  <views>
    <canvas id="canvas" size="1920, 1080"><appearances/></canvas>
  </views>
  <stories>
    <story id="main" title="Shared story">
      <scenes>
        <scene id="first-scene" title="First scene" view="canvas"><actions/></scene>
      </scenes>
    </story>
  </stories>
</lcl>
`;
  refs["story-dialog"].showModal();
});

refs["new-story-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  if (event.submitter?.value === "cancel") { refs["story-dialog"].close(); return; }
  const created = await authorized(() => api.post(workspacePath(state.workspace.id, "/stories"), { title: refs["new-story-title"].value, source: refs["new-story-source"].value }));
  if (!created) return;
  refs["story-dialog"].close();
  await loadWorkspace(state.workspace.id, true);
  await loadStory(created.id);
});

refs["source-text"].addEventListener("input", () => { if (draft) return; state.dirty = true; refs["save-state"].textContent = "Unsaved draft"; });
refs["source-title"].addEventListener("input", () => { if (draft) return; state.dirty = true; refs["save-state"].textContent = "Unsaved draft"; });
refs["source-form"].addEventListener("submit", (event) => { event.preventDefault(); saveStory(); });
refs["download-source"].addEventListener("click", () => {
  const address = URL.createObjectURL(new Blob([refs["source-text"].value], { type: "application/xml" }));
  const link = node("a", { href: address, download: `${state.story?.id ?? "story"}.lcl.xml` });
  link.click();
  URL.revokeObjectURL(address);
  if (draft && state.dirty && refs["source-text"].readOnly &&
      window.confirm("After checking the downloaded XML, open the latest revision and discard the local copy in this tab?")) {
    state.dirty = false;
    void loadStory(state.story.id, { preserveScene: true });
  }
});
refs["copy-story"].addEventListener("click", async () => {
  const address = new URL(window.location.href);
  if (!refs["canvas-panel"].hidden) {
    address.searchParams.set("view", "canvas");
    address.searchParams.set("scene", state.scene);
  }
  try { await navigator.clipboard.writeText(address.href); announce("Story link copied."); }
  catch { window.prompt("Copy this story link", address.href); }
});
refs["canvas-tab"].addEventListener("click", () => switchStoryView(false, true));
refs["canvas-save"].addEventListener("click", () => saveStory());
refs["canvas-undo"].addEventListener("click", () => canvas?.history(false));
refs["canvas-redo"].addEventListener("click", () => canvas?.history(true));
refs["preview-tab"].addEventListener("click", () => switchStoryView(false));
refs["source-tab"].addEventListener("click", () => switchStoryView(true));
refs["scene-select"].addEventListener("change", async () => { state.scene = refs["scene-select"].value; await loadPreview(); renderComments(); await sendPresence(); });
refs.present.addEventListener("click", async () => {
  state.presenting = !state.presenting;
  refs.present.setAttribute("aria-pressed", String(state.presenting));
  refs.present.textContent = state.presenting ? "Stop presenting" : "Present";
  await sendPresence();
});
refs["follow-presenter"].addEventListener("change", followIfNeeded);
refs.history.addEventListener("click", openHistory);
refs["history-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  if (event.submitter?.value !== "restore" || state.historySource === null) { refs["history-dialog"].close(); return; }
  if (draft) {
    if (!draft.ready || !window.confirm("Replace the shared draft with this earlier source? Review it before saving a revision.")) return;
    draft.replace(state.historySource);
    switchStoryView(true);
  } else await saveStory(state.story.title, state.historySource);
  refs["history-dialog"].close();
});

refs["comment-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = refs["comment-text"].value.trim();
  if (!text) return;
  await authorized(() => api.post(workspacePath(state.workspace.id, "/comments"), { story: state.story.id, scene: state.scene, text }));
  refs["comment-text"].value = "";
  await loadWorkspace(state.workspace.id, true);
});

refs["member-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  await authorized(() => api.post(workspacePath(state.workspace.id, "/members"), { user: refs["member-user"].value, role: refs["member-role"].value }));
  refs["member-user"].value = "";
  await loadWorkspace(state.workspace.id, true);
});

refs["repository-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  await authorized(() => api.post(workspacePath(state.workspace.id, "/repositories"), { name: refs["repository-name"].value, url: refs["repository-url"].value, revision: refs["repository-revision"].value }));
  event.target.reset();
  await loadWorkspace(state.workspace.id, true);
});

refs["library-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const content = jsonObject(refs["library-content"].value, "The library");
    await authorized(() => api.post(workspacePath(state.workspace.id, "/libraries"), { name: refs["library-name"].value, version: refs["library-version"].value, visibility: refs["library-visibility"].value, content: JSON.stringify(content) }));
    announce("Published the library version.");
    await loadWorkspace(state.workspace.id, true);
  } catch (error) { announce(error instanceof Error ? error.message : String(error), "error"); }
});

refs["trace-form"].addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await authorized(() => api.post(workspacePath(state.workspace.id, "/traces"), otlpBody(refs["trace-content"].value)));
    announce("Imported the trace.");
    await loadWorkspace(state.workspace.id, true);
  } catch (error) { announce(error instanceof Error ? error.message : String(error), "error"); }
});

document.querySelectorAll("[data-detail]").forEach((button) => button.addEventListener("click", () => switchDetail(button.dataset.detail)));
document.querySelectorAll("[role=tablist]").forEach((tablist) => tablist.addEventListener("keydown", moveTab));
document.querySelectorAll("[data-mobile-panel]").forEach((button) => button.addEventListener("click", () => {
  if (!button.closest(".team-mobile-nav")) return;
  refs["workspace-grid"].dataset.mobilePanel = button.dataset.mobilePanel;
  document.querySelectorAll(".team-mobile-nav button").forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
}));

window.addEventListener("beforeunload", (event) => { if (state.dirty || canvas?.editing) event.preventDefault(); });
window.setInterval(() => { if (state.workspace) loadWorkspace(state.workspace.id, true).catch(() => {}); }, 5000);
window.setInterval(sendPresence, 10_000);
window.addEventListener("pagehide", () => {
  if (!state.workspace) return;
  api.postKeepalive(workspacePath(state.workspace.id, "/presence"), { story: null, scene: null, presenting: false }).catch(() => {});
});

loadSession().catch(() => {});
