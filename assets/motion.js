/* Original layout motion — progressive enhancement; no playback or navigation interception. */
(() => {
  "use strict";
  const doc = document, root = doc.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const levels = ["full", "subtle", "off"];
  const key = "yv_motion_level";
  function storedLevel() {
    try {
      const level = localStorage.getItem(key);
      if (levels.includes(level)) return level;
      return JSON.parse(localStorage.getItem("yv_nova_motion") || "true") === false ? "off" : "full";
    } catch { return "full"; }
  }
  let preference = storedLevel(), effective = null;
  let observer, skeletonObserver, mutations, started = false;
  const waiting = new Set(), seen = new WeakSet();
  let ripple = null, rippleTimer = null;
  function clearRipple() {
    if (rippleTimer !== null) clearTimeout(rippleTimer);
    rippleTimer = null;
    ripple?.remove(); ripple = null;
  }
  function update() {
    const next = reduced.matches ? "off" : preference;
    const changed = next !== effective;
    effective = next;
    root.dataset.motion = next;
    if (doc.body) doc.body.classList.toggle("nova-motion-off", next === "off");
    if (next === "off") {
      clearRipple();
      doc.querySelectorAll(".nv-reveal, .nv-image-in, .nv-preview-running").forEach(el => {
        el.classList.remove("nv-reveal", "nv-image-in", "nv-preview-running");
      });
    }
    if (changed || started) doc.dispatchEvent(new Event("nova-motion-change"));
  }
  function set(level) {
    if (!levels.includes(level)) return;
    preference = level;
    try {
      localStorage.setItem(key, level);
      localStorage.setItem("yv_nova_motion", JSON.stringify(level !== "off"));
    } catch { /* the current tab still works with restricted storage */ }
    update();
  }
  window.YoruMotion = Object.freeze({
    level: () => effective,
    preference: () => preference,
    systemReduced: () => reduced.matches,
    enabled: () => effective !== "off",
    full: () => effective === "full",
    set
  });
  update(); // Runs in the head, before the first paint.
  reduced.addEventListener?.("change", update);
  window.addEventListener("storage", e => {
    if (e.key === key || e.key === "yv_nova_motion" || e.key === null) {
      preference = storedLevel(); update();
    }
  });

  // Animate only visible content. Dynamically generated cards, episodes, notes
  // and API errors are included, but media elements and player containers aren't.
  const reveals = [
    ".mood-chip", ".channel-head", ".spotlight-head", ".orbit-open",
    ".card", ".trailer-card",
    ".nova-page-heading", "main > .page-title", "main > .page-lede",
    "main > .page-kicker", "main > .btn", ".filter-bar", ".page-heading-row",
    ".detail-hero", ".detail-block", ".schedule-section > h2",
    ".form-stack", ".motion-settings", ".info-page-card", ".comment-section",
    ".comment-item", ".comment-empty", ".list-row-item", ".empty-state",
    ".history-tools", ".watch-heading", ".episode-head", ".watch-meta",
    ".episode-list .episode", ".yv-episode-controls", ".player-empty",
    ".status-line", ".footer-inner", ".footer-bottom", ".watch-header-line", ".collection-toolbar"
  ].join(",");
  const imageSelector = ".card img.poster, .detail-poster, .trailer-thumb img, .list-row-item img";
  function activate(entries) {
    let order = 0;
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      observer?.unobserve(el); waiting.delete(el);
      if (!el.isConnected || seen.has(el)) return;
      seen.add(el);
      if (!window.YoruMotion.enabled()) return;
      el.style.setProperty("--nv-reveal-delay", Math.min(order++ * 22, 132) + "ms");
      el.classList.add("nv-reveal");
    });
  }
  function queue(el) {
    if (seen.has(el) || waiting.has(el) || el.closest("[data-no-motion]")) return;
    if (observer) { waiting.add(el); observer.observe(el); }
    else if (el.getClientRects().length) {
      seen.add(el);
      if (window.YoruMotion.enabled()) el.classList.add("nv-reveal");
    }
  }
  function imageReady(img) {
    if (!img.complete || img.dataset.nvImageReady) return;
    img.dataset.nvImageReady = "true";
    // Stop the shimmering skeleton once the real poster loads; failed images
    // keep their fallback surface instead of spinning indefinitely.
    if (window.YoruMotion.enabled() && img.naturalWidth) img.classList.add("nv-image-in");
  }
  const skeletonSelector=".poster-skel,.poster-skeleton";
  function scan(node) {
    if (!(node instanceof Element)) return;
    if (node.matches(reveals)) queue(node);
    node.querySelectorAll(reveals).forEach(queue);
    if (node.matches(imageSelector)) imageReady(node);
    node.querySelectorAll(imageSelector).forEach(imageReady);
    if(skeletonObserver){
      if(node.matches(skeletonSelector))skeletonObserver.observe(node);
      node.querySelectorAll(skeletonSelector).forEach(el=>skeletonObserver.observe(el));
    }
  }
  function unscan(node) {
    if (!(node instanceof Element)) return;
    if (waiting.delete(node)) observer?.unobserve(node);
    if(skeletonObserver){if(node.matches(skeletonSelector))skeletonObserver.unobserve(node);node.querySelectorAll(skeletonSelector).forEach(el=>skeletonObserver.unobserve(el));}
    node.querySelectorAll(reveals).forEach(el => {
      if (waiting.delete(el)) observer?.unobserve(el);
    });
  }
  // One delegated ripple for all clickable controls, including dynamically
  // inserted buttons. Never intercept the click or delay a navigation/action.
  const controls = "button, a.btn, .nav-icon-btn, .primary-nav a, .mood-chip, .orbit-open, .site-map-links a, .rank-row, .activity-card, .back-link, .site-link, [role=button]";
  function rippleClick(event) {
    if (effective !== "full" || event.button > 0) return;
    const control = event.target instanceof Element ? event.target.closest(controls) : null;
    if (!control || control.matches(":disabled, [aria-disabled=true], .feature-tab, .trailer-thumb") ||
        control.closest(".yv-controls, [data-no-motion]")) return;
    // Media player controls retain their immediate feedback without overlays.
    const rect = control.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.width > innerWidth || rect.height > innerHeight / 2) return;
    const x = event.detail === 0 ? rect.width / 2 : Math.min(rect.width, Math.max(0, event.clientX - rect.left));
    const y = event.detail === 0 ? rect.height / 2 : Math.min(rect.height, Math.max(0, event.clientY - rect.top));
    const diameter = Math.ceil(2 * Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)));
    clearRipple();
    const surface = doc.createElement("span"), wave = doc.createElement("span");
    surface.className = "nv-ripple-surface"; surface.setAttribute("aria-hidden", "true");
    const computed = getComputedStyle(control);
    Object.assign(surface.style, {
      left: rect.left + "px", top: rect.top + "px", width: rect.width + "px",
      height: rect.height + "px", borderRadius: computed.borderRadius, color: computed.color
    });
    wave.className = "nv-ripple-wave";
    Object.assign(wave.style, { left: x + "px", top: y + "px", width: diameter + "px", height: diameter + "px" });
    surface.append(wave); doc.body.append(surface); ripple = surface;
    rippleTimer = setTimeout(clearRipple, 540);
  }
  // One requestAnimationFrame per pointer frame, with bounded transforms.
  // No media elements or playback controls are tilted.
  let tiltTarget=null,heroTarget=null,pointerFrame=0,lastPointer=null;
  function resetTilt(){
    if(tiltTarget){tiltTarget.classList.remove("is-tilting");["--tilt-x","--tilt-y","--glint-x","--glint-y"].forEach(k=>tiltTarget.style.removeProperty(k));tiltTarget=null;}
    if(heroTarget){["--hero-x","--hero-y"].forEach(k=>heroTarget.style.removeProperty(k));heroTarget=null;}
  }
  function pointerMove(e){
    if(effective!=="full"||e.pointerType!=="mouse"){resetTilt();return;}
    lastPointer=e;if(pointerFrame)return;
    pointerFrame=requestAnimationFrame(()=>{
      pointerFrame=0;const event=lastPointer;
      if(effective!=="full"||!event||!(event.target instanceof Element)){resetTilt();return;}
      const card=event.target.closest(".card"),hero=event.target.closest("#hero");
      if(card!==tiltTarget||hero!==heroTarget)resetTilt();
      if(card){
        tiltTarget=card;const r=card.getBoundingClientRect();if(!r.width||!r.height)return;
        const x=Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),y=Math.max(0,Math.min(1,(event.clientY-r.top)/r.height));
        card.classList.add("is-tilting");card.style.setProperty("--tilt-x",((.5-y)*11).toFixed(2)+"deg");card.style.setProperty("--tilt-y",((x-.5)*12).toFixed(2)+"deg");
        card.style.setProperty("--glint-x",(x*100).toFixed(1)+"%");card.style.setProperty("--glint-y",(y*100).toFixed(1)+"%");
      }else if(hero){
        heroTarget=hero;const r=hero.getBoundingClientRect();if(!r.width||!r.height)return;
        hero.style.setProperty("--hero-x",((.5-(event.clientX-r.left)/r.width)*2.4).toFixed(2)+"%");
        hero.style.setProperty("--hero-y",((.5-(event.clientY-r.top)/r.height)*1.6).toFixed(2)+"%");
      }
    });
  }
  function menuState() {
    const choices = doc.querySelectorAll("[name=motionLevel]");
    choices.forEach(input => { input.checked = input.value === preference; input.disabled = reduced.matches; });
    const note = doc.querySelector("#motionSystemNote");
    if (note) note.textContent = reduced.matches
      ? "Your device requests reduced motion. YoruVerse respects that setting."
      : "Saved on this device. No account required.";
    const preview = doc.querySelector("#motionPreview");
    if (preview) preview.disabled = effective === "off";
  }
  function start() {
    if (started) return; started = true;
    if ("IntersectionObserver" in window){
      observer = new IntersectionObserver(activate, { threshold: 0.02, rootMargin: "0px" });
      skeletonObserver=new IntersectionObserver(entries=>entries.forEach(entry=>{entry.target.dataset.yvSkeletonVisible=String(entry.isIntersecting)}),{threshold:0});
      root.dataset.viewportMotion="true";
    }
    // Reveal class is transient; no persistent transform or stacking context.
    doc.addEventListener("animationend", e => {
      if (e.animationName === "nvReveal") e.target.classList.remove("nv-reveal");
      if (e.animationName === "nvImageIn") e.target.classList.remove("nv-image-in");
      if (e.animationName === "nvPreview") e.target.classList.remove("nv-preview-running");
    });
    doc.addEventListener("focusin", e => {
      let target = e.target instanceof Element ? e.target.closest(".nv-reveal") : null;
      while (target) { target.classList.remove("nv-reveal"); target = target.parentElement?.closest(".nv-reveal"); }
    });
    doc.addEventListener("load", e => { if (e.target instanceof HTMLImageElement && e.target.matches(imageSelector)) imageReady(e.target); }, true);
    doc.addEventListener("error", e => { if (e.target instanceof HTMLImageElement && e.target.matches(imageSelector)) imageReady(e.target); }, true);
    scan(doc.body);
    if ("MutationObserver" in window) {
      mutations = new MutationObserver(records => {
        records.forEach(record => record.removedNodes.forEach(unscan));
        records.forEach(record => record.addedNodes.forEach(scan));
      });
      mutations.observe(doc.body, {childList:true, subtree:true});
    }
    doc.addEventListener("click", rippleClick, true);
    if(matchMedia("(hover:hover) and (pointer:fine)").matches){
      doc.addEventListener("pointermove",pointerMove,{passive:true});
      doc.addEventListener("pointerleave",resetTilt);window.addEventListener("blur",resetTilt);
      window.addEventListener("scroll",resetTilt,{passive:true,capture:true});
      doc.addEventListener("nova-motion-change",()=>{if(effective!=="full")resetTilt()});
    }
    window.addEventListener("scroll", clearRipple, {passive:true, capture:true});
    window.addEventListener("resize", clearRipple, {passive:true});
    doc.addEventListener("visibilitychange", () => {
      root.classList.toggle("nv-page-hidden", doc.hidden);
      if (doc.hidden) clearRipple();
    });
    doc.addEventListener("change", e => {
      if (e.target.matches("[name=motionLevel]")) set(e.target.value);
    });
    doc.querySelector("#motionPreview")?.addEventListener("click", () => {
      const card = doc.querySelector(".motion-demo");
      if (!card || effective === "off") return;
      card.classList.remove("nv-preview-running");
      // Restart only this short preview; no layout animation or timer.
      requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add("nv-preview-running")));
    });
    doc.addEventListener("nova-motion-change", menuState);
    menuState();
    update();
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", start, {once:true});
  else start();

  // Native same-origin navigation fades where supported. On other browsers the
  // viewport reveals above provide the entry animation without link interception.
  window.addEventListener("pageswap", event => {
    clearRipple();
    if (effective === "off") event.viewTransition?.skipTransition();
  });
  window.addEventListener("pagereveal", event => {
    if (effective === "off") event.viewTransition?.skipTransition();
  });
  window.addEventListener("pagehide", clearRipple);
})();
