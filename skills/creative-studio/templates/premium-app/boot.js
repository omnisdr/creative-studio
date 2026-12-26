// premium-app pre-paint boot: load in <head> (render-blocking, tiny) so theme, sidebar mode and density never flash.
// URL overrides for previews/QA: ?theme=dark|light  ?chrome=dark  ?density=compact  ?sidebar=rail  ?brand=<name>[&public=1]
(function () {
	var root = document.documentElement;
	// Hold every transition until the first frames have painted (late brand CSS would otherwise animate in).
	root.dataset.boot = "";
	addEventListener("load", function () { requestAnimationFrame(function () { requestAnimationFrame(function () { delete root.dataset.boot; }); }); });
	var q = new URLSearchParams(location.search), prefs = {};
	try { prefs = JSON.parse(localStorage.getItem("pa-prefs") || "{}") || {}; } catch (e) {}
	var pick = function (k, ok) { var v = q.get(k) || prefs[k]; return ok.indexOf(v) >= 0 ? v : null; };
	root.dataset.theme = pick("theme", ["light", "dark"]) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
	var chrome = pick("chrome", ["dark"]), density = pick("density", ["compact"]), sidebar = pick("sidebar", ["rail"]);
	if (chrome) root.dataset.chrome = chrome;
	if (density) root.dataset.density = density;
	if (sidebar) root.dataset.sidebar = sidebar;
	var b = q.get("brand");
	if (b && /^[a-z0-9-]+$/.test(b)) {
		var l = document.createElement("link");
		l.rel = "stylesheet";
		l.href = "brands/" + b + (q.get("public") ? ".css" : ".local.css");
		document.head.appendChild(l);
	}
})();
