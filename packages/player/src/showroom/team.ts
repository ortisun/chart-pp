// The shared workspace in one representative state, built from the same classes as the
// teams client. It makes presence, following and review visible in the showroom.

function make<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

/** A populated team workspace with one presenter, one follower and one scene review. */
export function teamWorkspaceTile(): HTMLElement {
  const stories = make(
    "aside",
    { class: "team-sidebar", "aria-label": "Shared stories" },
    make("p", { class: "team-eyebrow" }, "Editor access"),
    make("h1", {}, "Payments"),
    make(
      "ul",
      { class: "team-story-list" },
      make("li", {}, make("button", { type: "button", "aria-current": "true" }, make("span", {}, "Payment lifecycle"), make("small", {}, "r12"))),
      make("li", {}, make("button", { type: "button" }, make("span", {}, "Refund review"), make("small", {}, "r4"))),
    ),
    make("section", { class: "team-sidebar-section" }, make("h2", {}, "Here now", make("span", {}, "2")), make("ul", { class: "team-presence" }, make("li", {}, make("span", {}, "Ari"), make("small", {}, "presenting")), make("li", {}, make("span", {}, "Sam"), make("small", {}, "following")))),
  );
  const preview = make(
    "section",
    { class: "team-canvas", "aria-label": "Story and scene" },
    make("header", { class: "team-storybar" }, make("div", {}, make("p", { class: "team-eyebrow" }, "Revision 12"), make("h2", {}, "Payment lifecycle")), make("label", { class: "team-check" }, make("input", { type: "checkbox", checked: "" }), "Follow Ari")),
    make("nav", { class: "team-tabs", "aria-label": "Story view" }, make("button", { type: "button", "aria-selected": "false" }, "Preview"), make("button", { type: "button", "aria-selected": "true" }, "Canvas"), make("button", { type: "button", "aria-selected": "false" }, "Source")),
    make("div", { class: "team-drawing-tools" }, make("button", { type: "button" }, "Box"), make("button", { type: "button" }, "Text"), make("button", { type: "button" }, "Edit label")),
    make("div", { class: "team-demo-stage" }, make("p", { class: "team-eyebrow" }, "Scene 3 · Capture an authorized payment"), make("div", { class: "team-demo-flow" }, make("span", {}, "Checkout"), make("b", { "aria-hidden": "true" }, "→"), make("span", { style: "outline:2px solid var(--lc-color-accent);outline-offset:4px;transform:translateY(-8px)" }, "Payments"), make("b", { "aria-hidden": "true" }, "→"), make("span", {}, "Captured")), make("span", { class: "team-pointer", "data-ink": "purple", style: "left:58%;top:42%" }, make("b", {}, "Ari")), make("p", { class: "team-demo-caption" }, "Ari edits the label of the payment step. Both editors see the words as Ari types.")),
  );
  const review = make(
    "aside",
    { class: "team-details", "aria-label": "Review" },
    make("nav", { class: "team-detail-tabs", "aria-label": "Details" }, make("button", { type: "button", "aria-selected": "true" }, "Review", make("span", {}, "1")), make("button", { type: "button", "aria-selected": "false" }, "Team")),
    make("section", { class: "team-detail-panel" }, make("h2", {}, "Review this scene"), make("ul", { class: "team-comments" }, make("li", { "data-resolved": "false" }, make("div", { class: "team-comment-meta" }, make("strong", {}, "Sam"), make("span", {}, "just now")), make("p", {}, "Can we cite the repeated capture test here?"), make("button", { type: "button" }, "Resolve")))),
  );
  const screen = make(
    "div",
    { class: "teams-app team-specimen lc-light" },
    make("header", { class: "team-topbar" }, make("strong", { class: "team-brand" }, make("span", { "aria-hidden": "true" }, "◫"), "chart++"), make("span", { class: "team-connection", "data-state": "online" }, "Connected"), make("span", { class: "team-identity" }, "sam@example.test")),
    make("div", { class: "team-grid" }, stories, preview, review),
  );
  return make(
    "article",
    { class: "sr-tile sr-controls sr-controls-wide", id: "team-workspace", "aria-label": "Shared workspace preview" },
    make("h3", {}, "A shared workspace"),
    make("p", { class: "sr-muted" }, "The teams client with stories, live pointers, presenter following, simultaneous source editing and comments in one same-origin page."),
    screen,
  );
}
