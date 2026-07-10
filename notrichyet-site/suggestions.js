/* ============================================================================
   Not Rich Yet — Suggestions widget
   A discreet bottom-right button that opens a small form for user suggestions.

   ── SETUP (one step) ────────────────────────────────────────────────────────
   Submissions need a free form backend so they land somewhere you can review.
   Pick ONE provider, paste its endpoint into CONFIG.endpoint below, done.

   Option A — Formspree (recommended: gives you a review dashboard)
     1. Sign up at formspree.io, create a form, copy its endpoint.
     2. Set endpoint to e.g. "https://formspree.io/f/abcdwxyz"
     Free tier covers 50 submissions/month.

   Option B — Web3Forms (no account, unlimited, lands in your email)
     1. Get a free access key at web3forms.com (just enter your email).
     2. Set endpoint to "https://api.web3forms.com/submit"
     3. Set CONFIG.accessKey to your key.

   To change wording, colours or fields later, edit this one file.
   ============================================================================ */

(function () {
  "use strict";

  var CONFIG = {
    endpoint: "REPLACE_WITH_YOUR_FORM_ENDPOINT", // <- paste Formspree or Web3Forms endpoint
    accessKey: "",                               // <- only needed for Web3Forms
    buttonLabel: "Suggest an idea",
    title: "Got an idea?",
    blurb: "What would make these tools more useful? Suggestions go straight to the person who builds them. I read every one.",
    minChars: 4
  };

  // Don't render if the endpoint hasn't been configured yet (avoids dead submissions).
  if (CONFIG.endpoint === "REPLACE_WITH_YOUR_FORM_ENDPOINT") {
    console.info("[suggestions] Add your form endpoint in suggestions.js to enable the widget.");
    return;
  }

  var PREFIX = "nry-sg";
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ── Styles ────────────────────────────────────────────────────────────────
  var css = `
  .${PREFIX}-fab{position:fixed;right:18px;bottom:18px;z-index:9998;display:inline-flex;align-items:center;gap:8px;
    padding:11px 16px;border:1px solid #E2DDD5;border-radius:30px;background:#1A1814;color:#F7F5F0;
    font-family:'DM Sans',-apple-system,sans-serif;font-size:13px;font-weight:500;cursor:pointer;
    box-shadow:0 4px 16px rgba(26,24,20,.16);${reduce ? "" : "transition:transform .15s,box-shadow .15s,opacity .2s;"}}
  .${PREFIX}-fab:hover{transform:${reduce ? "none" : "translateY(-1px)"};box-shadow:0 6px 20px rgba(26,24,20,.22)}
  .${PREFIX}-fab svg{width:15px;height:15px;flex-shrink:0}
  .${PREFIX}-fab.${PREFIX}-hidden{opacity:0;pointer-events:none;transform:translateY(8px)}

  .${PREFIX}-panel{position:fixed;right:18px;bottom:18px;z-index:9999;width:330px;max-width:calc(100vw - 36px);
    background:#FFFFFF;border:1px solid #E2DDD5;border-radius:14px;box-shadow:0 10px 40px rgba(26,24,20,.18);
    padding:20px;font-family:'DM Sans',-apple-system,sans-serif;color:#1A1814;
    ${reduce ? "" : "transform-origin:bottom right;animation:" + PREFIX + "-in .16s ease-out;"}}
  @keyframes ${PREFIX}-in{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
  .${PREFIX}-panel.${PREFIX}-hidden{display:none}

  .${PREFIX}-head{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px}
  .${PREFIX}-title{font-family:'Lora',Georgia,serif;font-size:18px;font-weight:600;letter-spacing:-.3px}
  .${PREFIX}-close{background:none;border:none;color:#B0AAA4;font-size:22px;line-height:1;cursor:pointer;padding:0 2px}
  .${PREFIX}-close:hover{color:#1A1814}
  .${PREFIX}-blurb{font-size:12.5px;color:#7A7570;line-height:1.55;margin-bottom:14px}

  .${PREFIX}-field{margin-bottom:10px}
  .${PREFIX}-field label{display:block;font-size:11px;font-weight:500;color:#7A7570;margin-bottom:4px}
  .${PREFIX}-panel select,.${PREFIX}-panel textarea,.${PREFIX}-panel input[type=email]{
    width:100%;padding:9px 11px;border:1px solid #E2DDD5;border-radius:8px;background:#F7F5F0;
    font-family:'DM Sans',-apple-system,sans-serif;font-size:14px;color:#1A1814;outline:none}
  .${PREFIX}-panel select:focus,.${PREFIX}-panel textarea:focus,.${PREFIX}-panel input[type=email]:focus{
    border-color:#1A1814;background:#fff}
  .${PREFIX}-panel textarea{resize:vertical;min-height:78px;line-height:1.5}
  .${PREFIX}-hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}

  .${PREFIX}-submit{width:100%;margin-top:4px;padding:11px;border:none;border-radius:8px;background:#B87514;color:#fff;
    font-family:'DM Sans',-apple-system,sans-serif;font-size:14px;font-weight:500;cursor:pointer;${reduce ? "" : "transition:opacity .15s;"}}
  .${PREFIX}-submit:hover{opacity:.9}
  .${PREFIX}-submit:disabled{opacity:.55;cursor:default}

  .${PREFIX}-done{text-align:center;padding:8px 4px}
  .${PREFIX}-done-ico{font-size:26px;color:#256B4A;margin-bottom:8px}
  .${PREFIX}-done h4{font-family:'Lora',Georgia,serif;font-size:17px;font-weight:600;margin-bottom:5px}
  .${PREFIX}-done p{font-size:12.5px;color:#7A7570;line-height:1.55}
  .${PREFIX}-err{font-size:12px;color:#B03A2E;margin-top:8px;text-align:center}
  `;

  var style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);

  // ── Markup ──────────────────────────────────────────────────────────────────
  var fab = document.createElement("button");
  fab.className = PREFIX + "-fab";
  fab.type = "button";
  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-haspopup", "dialog");
  fab.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2Z"/></svg>' +
    "<span>" + CONFIG.buttonLabel + "</span>";

  var panel = document.createElement("div");
  panel.className = PREFIX + "-panel " + PREFIX + "-hidden";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Suggest an idea");
  panel.innerHTML =
    '<div class="' + PREFIX + '-head">' +
      '<div class="' + PREFIX + '-title">' + CONFIG.title + "</div>" +
      '<button class="' + PREFIX + '-close" type="button" aria-label="Close">&times;</button>' +
    "</div>" +
    '<p class="' + PREFIX + '-blurb">' + CONFIG.blurb + "</p>" +
    '<form class="' + PREFIX + '-form" novalidate>' +
      '<div class="' + PREFIX + '-field">' +
        '<label for="' + PREFIX + '-type">Type</label>' +
        '<select id="' + PREFIX + '-type" name="type">' +
          "<option>Improvement to an existing tool</option>" +
          "<option>New tool idea</option>" +
          "<option>Something looks wrong</option>" +
          "<option>Other</option>" +
        "</select>" +
      "</div>" +
      '<div class="' + PREFIX + '-field">' +
        '<label for="' + PREFIX + '-msg">Your suggestion</label>' +
        '<textarea id="' + PREFIX + '-msg" name="message" placeholder="e.g. a take-home pay calculator for variable commission" required></textarea>' +
      "</div>" +
      '<div class="' + PREFIX + '-field">' +
        '<label for="' + PREFIX + '-email">Email <span style="color:#B0AAA4;font-weight:400">— optional, only if you want a reply</span></label>' +
        '<input id="' + PREFIX + '-email" type="email" name="email" placeholder="you@example.com">' +
      "</div>" +
      // honeypot (named _gotcha for Formspree; bots fill it, humans never see it)
      '<input class="' + PREFIX + '-hp" type="text" name="_gotcha" tabindex="-1" autocomplete="off" aria-hidden="true">' +
      '<input type="hidden" name="page" value="">' +
      '<input type="hidden" name="_subject" value="Not Rich Yet — new suggestion">' +
      // access_key only used by Web3Forms; harmless to Formspree
      (CONFIG.accessKey ? '<input type="hidden" name="access_key" value="' + CONFIG.accessKey + '">' : "") +
      '<button class="' + PREFIX + '-submit" type="submit">Send suggestion</button>' +
      '<div class="' + PREFIX + '-err" hidden></div>' +
    "</form>";

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  // ── Behaviour ────────────────────────────────────────────────────────────────
  var form = panel.querySelector("." + PREFIX + "-form");
  var msg = panel.querySelector("#" + PREFIX + "-msg");
  var submitBtn = panel.querySelector("." + PREFIX + "-submit");
  var errBox = panel.querySelector("." + PREFIX + "-err");
  panel.querySelector('input[name="page"]').value = location.pathname || "/";

  function open() {
    panel.classList.remove(PREFIX + "-hidden");
    fab.classList.add(PREFIX + "-hidden");
    fab.setAttribute("aria-expanded", "true");
    setTimeout(function () { msg.focus(); }, 60);
  }
  function close() {
    panel.classList.add(PREFIX + "-hidden");
    fab.classList.remove(PREFIX + "-hidden");
    fab.setAttribute("aria-expanded", "false");
  }

  fab.addEventListener("click", open);
  panel.querySelector("." + PREFIX + "-close").addEventListener("click", close);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !panel.classList.contains(PREFIX + "-hidden")) close();
  });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    errBox.hidden = true;
    if ((msg.value || "").trim().length < CONFIG.minChars) {
      errBox.textContent = "A few more words would help.";
      errBox.hidden = false;
      msg.focus();
      return;
    }
    submitBtn.disabled = true;
    submitBtn.textContent = "Sending…";

    fetch(CONFIG.endpoint, {
      method: "POST",
      headers: { "Accept": "application/json" },
      body: new FormData(form)
    })
      .then(function (res) {
        if (!res.ok) throw new Error("bad status " + res.status);
        panel.innerHTML =
          '<div class="' + PREFIX + '-done">' +
            '<div class="' + PREFIX + '-done-ico">✓</div>' +
            "<h4>Cheers, that's logged.</h4>" +
            "<p>I read every suggestion, and the good ones make it in. Thanks for helping shape the tools.</p>" +
          "</div>";
        setTimeout(close, 2600);
      })
      .catch(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = "Send suggestion";
        errBox.textContent = "Couldn't send just now. Please try again in a moment.";
        errBox.hidden = false;
      });
  });
})();
