// Comment threads for KOL profiles, coin charts, wallets and $Printer. Everyone can read; posting needs the
// Printer wallet sign-in (the same as printerlaunch.com). Names and faces come from the wallet's pump.fun profile.
import { me, signIn } from "./access.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ago = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
};
const short = (a) => (a ? a.slice(0, 4) + "..." + a.slice(-4) : "");
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }).then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
const nameOf = (c) => c.name || (c.x ? "@" + c.x : short(c.wallet));
const faceOf = (c) => c.pfp || (c.x ? `https://unavatar.io/x/${encodeURIComponent(c.x)}` : null);

export async function mountComments(el, target, { title = "What people are saying" } = {}) {
  el.classList.add("cm");
  async function draw() {
    const j = await fetch(`/api/community/comments?target=${encodeURIComponent(target)}`).then((r) => r.json()).catch(() => ({ comments: [] }));
    const who = await me();
    const list = j.comments || [];
    el.innerHTML = `
      <div class="cm-head"><h3>${esc(title)}</h3><span class="fine">${list.length} comment${list.length === 1 ? "" : "s"}</span></div>
      ${j.readOnly ? `<div class="cm-signin"><p>Comments are warming up. Check back in a minute.</p></div>`
        : who ? `<form class="cm-form"><span class="cm-as">Posting as <b>${esc(nameOf(who))}</b>${who.holder ? ' <i class="holder-b">$Printer holder</i>' : ""}</span><textarea maxlength="500" rows="2" placeholder="Add to the record. Receipts beat opinions."></textarea><div class="cm-row"><span class="fine">Be fair: no threats, no doxxing, no private info. Your wallet shows on every post.</span><button type="submit">Post</button></div></form>`
        : `<div class="cm-signin"><p>Sign in with your wallet to comment. It's the same Printer sign-in as printerlaunch.com: free, no transaction.</p><button type="button" class="fbtn x" data-cm-signin>Sign in with wallet</button></div>`}
      <ol class="cm-list">${list.map((c) => `<li data-id="${c.id}">
        ${faceOf(c) ? `<img src="${esc(faceOf(c))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<span class="cm-noface"></span>`}
        <div><div class="cm-meta"><a href="/recap/${esc(c.wallet)}">${esc(nameOf(c))}</a>${c.holder ? ' <i class="holder-b">holder</i>' : ""}${c.x && c.name ? ` <a class="fine" href="https://x.com/${esc(c.x)}" target="_blank" rel="noopener">@${esc(c.x)}</a>` : ""} <span>${ago(c.at)}</span></div>
        ${c.hidden ? `<p class="cm-hidden">${c.hidden === "reported" ? "Hidden after reports." : "Hidden by the moderators."}</p>` : `<p>${esc(c.body)}</p>`}
        <div class="cm-acts"><button data-a="like" class="${c.liked ? "on" : ""}">▲ ${c.likes}</button>${c.mine ? `<button data-a="delete">Delete</button>` : `<button data-a="report">Report</button>`}${who?.owner ? `<button data-a="${c.hidden ? "unhide" : "hide"}">${c.hidden ? "Unhide" : "Hide"}</button>` : ""}</div></div></li>`).join("")}</ol>`;
    el.querySelector("[data-cm-signin]")?.addEventListener("click", () => signIn());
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
