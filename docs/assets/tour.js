// The image link remains usable with JavaScript disabled or with a modified click.
for (const link of document.querySelectorAll('article a[href*="assets/tour/"]')) {
  const image = link.querySelector("img");
  if (!image || !window.HTMLDialogElement) continue;
  link.classList.add("tour-image");
  link.setAttribute("aria-haspopup", "dialog");
  link.addEventListener("click", event => {
    if (event.ctrlKey || event.shiftKey || event.altKey || event.metaKey || event.button) return;
    event.preventDefault();
    const dialog = document.createElement("dialog");
    dialog.className = "tour-dialog";
    dialog.setAttribute("aria-label", "Enlarged screenshot");
    const tools = document.createElement("div");
    tools.className = "tour-tools";
    const close = document.createElement("button");
    close.textContent = "Close";
    close.onclick = () => dialog.close();
    const original = document.createElement("a");
    original.href = link.href;
    original.textContent = "Open full size";
    tools.append(close, original);
    dialog.append(tools, image.cloneNode());
    document.body.append(dialog);
    dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => { dialog.remove(); link.focus({preventScroll: true}); });
    dialog.showModal();
  });
}

// Each GIF has a real still frame for reduced motion and offline Markdown readers.
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
for (const frame of document.querySelectorAll('article img[src*="assets/tour/"][src$=".png"]')) {
  const tools = frame.closest(".manual-example")?.querySelector(".tour-tools")
    ?? frame.closest("p")?.nextElementSibling;
  const download = tools?.querySelector('a[href$=".gif"]');
  const animation = download?.href ?? frame.dataset.animation;
  if (!tools || !animation) continue;
  const gif = new URL(animation, document.baseURI).href;
  const still = frame.src;
  if (download) {
    frame.classList.add("tour-frame");
    frame.width = 960;
    frame.height = 540;
    download.download = "";
  }
  const control = document.createElement("button");
  control.type = "button";
  tools.classList.add("tour-tools");
  if (download) tools.prepend(control);
  else tools.append(control);
  let enabled = !reducedMotion.matches;
  let visible = false;
  function update() {
    const playing = visible && enabled;
    const next = playing ? gif : still;
    if (frame.src !== next) frame.src = next;
    control.textContent = playing ? "Stop animation" : "Play animation";
  }
  control.onclick = () => {
    enabled = !(visible && enabled);
    visible = true;
    update();
  };
  reducedMotion.addEventListener("change", () => { enabled = !reducedMotion.matches; update(); });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  }).observe(frame);
  update();
}
