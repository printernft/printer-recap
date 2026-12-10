// Comment threads for KOL profiles, coin charts and wallets. Everyone can read; posting needs a linked X
// account (the shared Printer login in production; a marked test sign-in on this local build).
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ago = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
let ME = undefined;
async function me() {
  if (ME !== undefined) return ME;
  ME = (await fetch("/api/community/me").then((r) => r.json()).catch(() => ({ me: null }))).me;
  return ME;
}
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));

export async function mountComments(el, target, { title = "What people are saying" } = {}) {
  el.classList.add("cm");
  async function draw() {
    const j = await fetch(`/api/community/comments?target=${encodeURIComponent(target)}`).then((r) => r.json()).catch(() => ({ comments: [] }));
    const who = await me();
    el.innerHTML = `
      <div class="cm-head"><h3>${esc(title)}</h3><span class="fine">${j.comments.length} comment${j.comments.length === 1 ? "" : "s"}</span></div>
      ${j.readOnly ? `<div class="cm-signin"><p>Comments open when Printer sign-in launches: the same wallet and X login as printerlaunch.com and printer.world.</p></div>` : who ? `<form class="cm-form"><span class="cm-as">Posting as <b>@${esc(who.x)}</b></span><textarea maxlength="500" rows="2" placeholder="Add to the record. Receipts beat opinions."></textarea><div class="cm-row"><span class="fine">Be fair: no threats, no doxxing, no private info. Linked X shows on every post.</span><button type="submit">Post</button></div></form>`
        : `<div class="cm-signin"><p>Sign in with your X account to comment.</p><form class="cm-login"><input name="x" placeholder="@yourhandle" autocomplete="off"><button type="submit">Sign in with X</button></form><p class="fine">Local test sign-in. On printer.fyi this is the same wallet and X login as printerlaunch.com and printer.world.</p></div>`}
      <ol class="cm-list">${j.comments.map((c) => `<li data-id="${c.id}">
        <img src="https://unavatar.io/x/${esc(c.x)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
        <div><div class="cm-meta"><a href="https://x.com/${esc(c.x)}" target="_blank" rel="noopener">@${esc(c.x)}</a> <span>${ago(c.at)}</span></div>
        ${c.hidden ? `<p class="cm-hidden">${c.hidden === "reported" ? "Hidden after reports." : "Hidden by the moderators."}</p>` : `<p>${esc(c.body)}</p>`}
        <div class="cm-acts"><button data-a="like" class="${c.liked ? "on" : ""}">▲ ${c.likes}</button>${c.mine ? `<button data-a="delete">Delete</button>` : `<button data-a="report">Report</button>`}${who?.owner ? `<button data-a="${c.hidden ? "unhide" : "hide"}">${c.hidden ? "Unhide" : "Hide"}</button>` : ""}</div></div></li>`).join("")}</ol>`;
    el.querySelector(".cm-login")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const r = await post("/api/community/test-login", { x: e.target.x.value });
      if (r.me) { ME = r.me; draw(); } else alert(r.error || "Could not sign in");
    });
    el.querySelector(".cm-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const t = e.target.querySelector("textarea");
      const r = await post("/api/community/comments", { target, body: t.value });
      if (r.comment) draw(); else alert(r.error || "Could not post");
    });
    el.querySelectorAll(".cm-acts button").forEach((b) => b.addEventListener("click", async () => {
      const id = b.closest("li").dataset.id;
      const r = await post(`/api/community/comments/${id}/${b.dataset.a}`);
      if (!r.ok && r.error) alert(r.error);
      draw();
    }));
  }
  await draw();
}
