// premium-app behaviour layer: no dependencies, progressive (pages read fine without it).
// In React targets these map to: shadcn Sidebar/Tabs/Popover/Sheet/Table + Recharts (or visx) + Motion.
(function () {
	"use strict";
	var root = document.documentElement;
	var $ = function (s, el) { return (el || document).querySelector(s); };
	var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
	var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
	var NS = "http://www.w3.org/2000/svg";
	var uid = 0;

	/* ---------- Preferences ---------- */
	var KEY = "pa-prefs";
	function prefs() { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } }
	// Theme/look changes: freeze element transitions, swap in one frame, crossfade the whole page if supported.
	function swap(fn) {
		root.dataset.boot = "";
		var done = function () { requestAnimationFrame(function () { requestAnimationFrame(function () { delete root.dataset.boot; }); }); };
		if (document.startViewTransition && !reduce) document.startViewTransition(fn).finished.then(done, done);
		else { fn(); done(); }
	}
	function setPref(k, v) {
		var p = prefs();
		if (v == null) delete p[k]; else p[k] = v;
		try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (e) {}
		if (v == null) delete root.dataset[k]; else root.dataset[k] = v;
		syncPrefsUI();
	}
	function lookName() { return root.dataset.theme === "dark" ? "dark" : root.dataset.chrome === "dark" ? "split" : "light"; }
	function syncPrefsUI() {
		$$('input[name="look"]').forEach(function (r) { r.checked = r.value === lookName(); });
		$$('input[name="density"]').forEach(function (c) { c.checked = root.dataset.density === "compact"; });
		$$('input[name="rail"]').forEach(function (c) { c.checked = root.dataset.sidebar === "rail"; });
		$$('[data-action="toggle-theme"] use').forEach(function (u) { u.setAttribute("href", root.dataset.theme === "dark" ? "#i-sun" : "#i-moon"); });
	}
	document.addEventListener("change", function (e) {
		var t = e.target;
		if (t.name === "look") swap(function () {
			setPref("theme", t.value === "dark" ? "dark" : "light");
			setPref("chrome", t.value === "split" ? "dark" : null);
		});
		if (t.name === "density") setPref("density", t.checked ? "compact" : null);
		if (t.name === "rail") setPref("sidebar", t.checked ? "rail" : null);
	});

	/* ---------- Toast stack ---------- */
	// One manual popover holds the stack (top layer, above dialogs). Success auto-dismisses; errors stay until closed.
	function toast(msg, kind) {
		var box = $("#toast");
		if (!box) return;
		var li = document.createElement("li");
		li.dataset.kind = kind || "ok";
		li.setAttribute("role", kind === "error" ? "alert" : "status");
		li.innerHTML = '<svg class="i" aria-hidden="true"><use href="#i-' + (kind === "error" ? "alert" : "check") + '"/></svg><span class="grow"></span><button class="x" type="button" aria-label="Dismiss"><svg class="i-sm"><use href="#i-x"/></svg></button>';
		li.querySelector(".grow").textContent = msg;
		box.prepend(li);
		while (box.children.length > 3) box.lastElementChild.remove();
		// Re-raise above a modal opened after the stack (top layer is last-opened-on-top).
		if (box.matches(":popover-open") && document.querySelector("dialog:modal")) box.hidePopover();
		if (box.showPopover && !box.matches(":popover-open")) box.showPopover();
		if (kind !== "error") li._t = setTimeout(function () { dismiss(li); }, 3200);
	}
	function dismiss(li) {
		if (!li.isConnected || li.dataset.leaving != null) return;
		clearTimeout(li._t);
		li.dataset.leaving = "";
		setTimeout(function () {
			var box = li.parentElement;
			li.remove();
			if (box && !box.children.length && box.matches(":popover-open")) box.hidePopover();
		}, reduce ? 150 : 140);
	}
	document.addEventListener("click", function (e) { var x = e.target.closest(".toasts .x"); if (x) dismiss(x.closest("li")); });

	/* ---------- Actions ---------- */
	var actions = {
		"toggle-sidebar": function () { setPref("sidebar", root.dataset.sidebar === "rail" ? null : "rail"); },
		"toggle-theme": function () { swap(function () { setPref("theme", root.dataset.theme === "dark" ? "light" : "dark"); }); },
		"reset-prefs": function () { try { localStorage.removeItem(KEY); } catch (e) {} ["chrome", "density", "sidebar"].forEach(function (k) { delete root.dataset[k]; }); root.dataset.theme = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; syncPrefsUI(); toast("Theme reset"); },
		"mark-read": function () { $$(".notif[data-unread]").forEach(function (n) { n.removeAttribute("data-unread"); }); $$(".count").forEach(function (c) { c.hidden = true; }); $$("[data-unread-count]").forEach(function (c) { c.textContent = "0 new"; }); filterNotifs(); },
		toast: function (el) { toast(el.dataset.msg || "Done", el.dataset.kind); }
	};
	document.addEventListener("click", function (e) {
		var a = e.target.closest("[data-action]");
		if (a && actions[a.dataset.action]) actions[a.dataset.action](a, e);
	});

	// Invoker commands fallback (commandfor/command) for engines without them.
	if (!("command" in HTMLButtonElement.prototype)) {
		document.addEventListener("click", function (e) {
			var b = e.target.closest("button[commandfor]");
			if (!b) return;
			var t = document.getElementById(b.getAttribute("commandfor")), c = b.getAttribute("command");
			if (!t) return;
			if (c === "show-modal") t.showModal(); else if (c === "close") t.close(); else if (c === "toggle-popover") t.togglePopover();
		});
	}
	addEventListener("keydown", function (e) {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
			var d = $("#cmd");
			if (!d) return;
			e.preventDefault();
			if (d.open) d.close(); else { d.showModal(); var i = $("input", d); if (i) i.focus(); }
		}
	});

	// Command menu: type to filter its items.
	document.addEventListener("input", function (e) {
		if (!e.target.matches(".cmd-input")) return;
		var v = e.target.value.trim().toLowerCase();
		$$(".cmd-item", e.target.closest("dialog")).forEach(function (b) { b.hidden = v && b.textContent.toLowerCase().indexOf(v) < 0; });
	});

	/* ---------- Segmented controls ---------- */
	document.addEventListener("click", function (e) {
		var b = e.target.closest(".seg > button");
		if (!b) return;
		var seg = b.parentElement;
		$$("button", seg).forEach(function (x) { x.setAttribute("aria-selected", String(x === b)); });
		seg.dispatchEvent(new CustomEvent("seg", { bubbles: true, detail: b.dataset.value || b.textContent.trim() }));
	});
	document.addEventListener("keydown", function (e) {
		var b = e.target.closest && e.target.closest(".seg > button");
		if (!b || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
		var all = $$("button", b.parentElement), i = all.indexOf(b) + (e.key === "ArrowRight" ? 1 : -1);
		var n = all[(i + all.length) % all.length];
		n.focus(); n.click();
	});

	/* ---------- Notifications ---------- */
	function filterNotifs() {
		var seg = $("#notif-tabs"), unreadOnly = seg && $('[aria-selected="true"]', seg).dataset.value === "unread";
		$$(".notif").forEach(function (n) { n.hidden = unreadOnly && !n.hasAttribute("data-unread"); });
	}
	document.addEventListener("seg", function (e) { if (e.target.id === "notif-tabs") filterNotifs(); });

	/* ---------- Charts ---------- */
	function el(tag, attrs, parent) {
		var n = document.createElementNS(NS, tag);
		for (var k in attrs) n.setAttribute(k, attrs[k]);
		if (parent) parent.appendChild(n);
		return n;
	}
	// Monotone cubic interpolation (Fritsch-Carlson): smooth without overshooting the data.
	function monotone(pts) {
		var n = pts.length;
		if (n < 3) return "M" + pts.map(function (p) { return p[0] + "," + p[1]; }).join("L");
		var dx = [], m = [], t = [];
		for (var i = 0; i < n - 1; i++) { dx[i] = pts[i + 1][0] - pts[i][0]; m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i]; }
		t[0] = m[0]; t[n - 1] = m[n - 2];
		for (i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]);
		var d = "M" + pts[0][0] + "," + pts[0][1];
		for (i = 0; i < n - 1; i++) {
			var h = dx[i] / 3;
			d += "C" + (pts[i][0] + h) + "," + (pts[i][1] + h * t[i]) + " " + (pts[i + 1][0] - h) + "," + (pts[i + 1][1] - h * t[i + 1]) + " " + pts[i + 1][0] + "," + pts[i + 1][1];
		}
		return d;
	}
	function pattern(svg, color, kind) {
		var id = "pat" + ++uid, defs = el("defs", {}, svg);
		var p = el("pattern", { id: id, width: 6, height: 6, patternUnits: "userSpaceOnUse" }, defs);
		if (kind === "lines") el("path", { d: "M0 6 6 0", stroke: color, "stroke-width": 1, opacity: 0.35 }, p);
		else el("circle", { cx: 1.5, cy: 1.5, r: 1, fill: color, opacity: 0.45 }, p);
		var g = el("linearGradient", { id: id + "g", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
		el("stop", { offset: 0, "stop-color": color, "stop-opacity": 0.22 }, g);
		el("stop", { offset: 1, "stop-color": color, "stop-opacity": 0 }, g);
		return id;
	}
	function fmt(v, unit) {
		var s = v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k" : String(v);
		return unit === "$" ? "$" + s : s + (unit || "");
	}

	var renderers = {
		// Edge-bleed sparkline with dot-pattern fill. data: {values:[], color}
		spark: function (svg, d, w) {
			var h = +svg.dataset.h || 96, v = d.values, max = Math.max.apply(null, v), min = Math.min.apply(null, v);
			min -= (max - min) * 0.5; // headroom below the line so small series read as a trend, not a seismograph
			svg.setAttribute("viewBox", "0 0 " + w + " " + h);
			var pts = v.map(function (y, i) { return [(i / (v.length - 1)) * w, 8 + (1 - (y - min) / (max - min || 1)) * (h - 16)]; });
			var c = d.color || "var(--chart-1)", pid = pattern(svg, c, d.fill);
			var line = monotone(pts);
			el("path", { d: line + "L" + w + "," + h + "L0," + h + "Z", fill: "url(#" + pid + ")", class: "fade" }, svg);
			el("path", { d: line + "L" + w + "," + h + "L0," + h + "Z", fill: "url(#" + pid + "g)", class: "fade" }, svg);
			el("path", { d: line, stroke: c, class: "line draw", pathLength: 1 }, svg);
		},
		// Multi-series area chart with axes, grid and hover tooltip. data: {labels:[], series:[{name,color,values}], unit}
		area: function (svg, d, w) {
			var h = +svg.dataset.h || 280, L = 40, B = 26, T = 8, all = [];
			d.series.forEach(function (s) { all = all.concat(s.values); });
			var max = Math.max.apply(null, all) * 1.1, step = Math.pow(10, Math.floor(Math.log10(max))) / 2;
			max = Math.ceil(max / step) * step;
			svg.setAttribute("viewBox", "0 0 " + w + " " + h);
			var x = function (i) { return L + (i / (d.labels.length - 1)) * (w - L - 8); };
			var y = function (v) { return T + (1 - v / max) * (h - T - B); };
			for (var g = 0; g <= 4; g++) {
				var gv = (max / 4) * g;
				el("line", { x1: L, x2: w - 8, y1: y(gv), y2: y(gv), class: "grid-line" }, svg);
				el("text", { x: L - 8, y: y(gv) + 4, "text-anchor": "end", class: "axis" }, svg).textContent = fmt(Math.round(gv), d.unit);
			}
			var every = Math.ceil(d.labels.length / 8);
			d.labels.forEach(function (lb, i) { if (i % every === 0 || i === d.labels.length - 1) el("text", { x: x(i), y: h - 6, "text-anchor": "middle", class: "axis" }, svg).textContent = lb; });
			d.series.forEach(function (s, si) {
				var pts = s.values.map(function (v, i) { return [x(i), y(v)]; }), line = monotone(pts);
				var pid = pattern(svg, s.color, si ? "lines" : "dots");
				var area = line + "L" + x(s.values.length - 1) + "," + y(0) + "L" + x(0) + "," + y(0) + "Z";
				el("path", { d: area, fill: "url(#" + pid + ")", class: "fade" }, svg);
				el("path", { d: area, fill: "url(#" + pid + "g)", class: "fade" }, svg);
				el("path", { d: line, stroke: s.color, class: "line draw", pathLength: 1 }, svg);
			});
			// Tooltip + cursor
			var cur = el("line", { y1: T, y2: h - B, class: "cursor", opacity: 0 }, svg);
			var dots = d.series.map(function (s) { return el("circle", { r: 4.5, fill: "var(--surface)", stroke: s.color, "stroke-width": 2, opacity: 0 }, svg); });
			var wrap = svg.parentElement, tip = $(".chart-tip", wrap);
			if (!tip) { tip = document.createElement("div"); tip.className = "chart-tip"; tip.setAttribute("aria-hidden", "true"); wrap.style.position = "relative"; wrap.appendChild(tip); }
			svg.onpointermove = function (ev) {
				var r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * w;
				var i = Math.max(0, Math.min(d.labels.length - 1, Math.round(((px - L) / (w - L - 8)) * (d.labels.length - 1))));
				cur.setAttribute("x1", x(i)); cur.setAttribute("x2", x(i)); cur.setAttribute("opacity", 1);
				dots.forEach(function (c, si) { c.setAttribute("cx", x(i)); c.setAttribute("cy", y(d.series[si].values[i])); c.setAttribute("opacity", 1); });
				tip.innerHTML = "<b>" + d.labels[i] + "</b>" + d.series.map(function (s) { return '<span class="dotline" style="--c:' + s.color + '">' + s.name + ": " + fmt(s.values[i], d.unit) + "</span>"; }).join("");
				var tx = (x(i) / w) * r.width, left = tx > r.width * 0.6 ? tx - tip.offsetWidth - 12 : tx + 12;
				tip.style.translate = Math.round(left) + "px 8px"; tip.setAttribute("data-on", "");
			};
			svg.onpointerleave = function () { cur.setAttribute("opacity", 0); dots.forEach(function (c) { c.setAttribute("opacity", 0); }); tip.removeAttribute("data-on"); };
		},
		// Donut with rounded, gapped segments. data: {values:[], colors:[], label, sub}
		ring: function (svg, d) {
			var S = 200, R = 74, sw = +svg.dataset.stroke || 18, C = 2 * Math.PI * R, tot = d.values.reduce(function (a, b) { return a + b; }, 0), gap = d.values.length > 1 ? 10 : 0, off = 0;
			svg.setAttribute("viewBox", "0 0 " + S + " " + S);
			el("circle", { cx: S / 2, cy: S / 2, r: R, class: "ring-track", "stroke-width": sw }, svg);
			d.values.forEach(function (v, i) {
				var len = Math.max(0, (v / tot) * C - gap);
				var c = el("circle", { cx: S / 2, cy: S / 2, r: R, fill: "none", stroke: d.colors[i], "stroke-width": sw, "stroke-linecap": "round", "stroke-dasharray": len + " " + (C - len), "stroke-dashoffset": -off, transform: "rotate(-90 100 100)" }, svg);
				if (!reduce && !svg.hasAttribute("data-static")) c.animate([{ strokeDasharray: "0 " + C }, { strokeDasharray: len + " " + (C - len) }], { duration: 1100, delay: 120 + i * 90, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "backwards" });
				off += (v / tot) * C;
			});
			if (d.label) el("text", { x: 100, y: 102, "text-anchor": "middle", class: "ring-label", "font-size": 30 }, svg).textContent = d.label;
			if (d.sub) el("text", { x: 100, y: 124, "text-anchor": "middle", class: "ring-sub" }, svg).textContent = d.sub;
		},
		// Concentric radial progress. data: {values:[0-100], colors:[], label, sub}
		radial: function (svg, d) {
			var S = 200, C;
			svg.setAttribute("viewBox", "0 0 " + S + " " + S);
			d.values.forEach(function (v, i) {
				var R = 88 - i * 15; C = 2 * Math.PI * R;
				el("circle", { cx: 100, cy: 100, r: R, class: "ring-track", "stroke-width": 9 }, svg);
				var len = (v / 100) * C, c = el("circle", { cx: 100, cy: 100, r: R, fill: "none", stroke: d.colors[i], "stroke-width": 9, "stroke-linecap": "round", "stroke-dasharray": len + " " + C, transform: "rotate(-90 100 100)" }, svg);
				if (!reduce && !svg.hasAttribute("data-static")) c.animate([{ strokeDasharray: "0 " + C }, { strokeDasharray: len + " " + C }], { duration: 1200, delay: 100 + i * 100, easing: "cubic-bezier(0.16,1,0.3,1)", fill: "backwards" });
			});
			if (d.label) el("text", { x: 100, y: 104, "text-anchor": "middle", class: "ring-label", "font-size": 24 }, svg).textContent = d.label;
			if (d.sub) el("text", { x: 100, y: 122, "text-anchor": "middle", class: "ring-sub" }, svg).textContent = d.sub;
		},
		// Dot matrix micro-chart: columns of dots, filled up to each value. data: {values:[0-1], color}
		dots: function (svg, d, w) {
			var rows = 5, h = 44, n = d.values.length, gx = w / n;
			svg.setAttribute("viewBox", "0 0 " + w + " " + h);
			d.values.forEach(function (v, i) {
				var on = Math.round(v * rows);
				for (var r = 0; r < rows; r++) {
					var lit = r < on, c = el("circle", { cx: gx * i + gx / 2, cy: h - 4 - r * ((h - 8) / (rows - 1)), r: 2.2 }, svg);
					if (lit) { c.setAttribute("fill", d.color || "var(--chart-1)"); c.setAttribute("class", "rise"); c.style.setProperty("--i", i); }
					else c.setAttribute("class", "dot-off");
				}
			});
		},
		// Micro bars; the last N highlighted. data: {values:[], hot:n, color}
		barseg: function (svg, d, w) {
			var h = 44, n = d.values.length, gx = w / n, max = Math.max.apply(null, d.values);
			svg.setAttribute("viewBox", "0 0 " + w + " " + h);
			d.values.forEach(function (v, i) {
				var bh = 6 + (v / max) * (h - 6), hot = i >= n - (d.hot || 0);
				var r = el("rect", { x: gx * i + 1, y: h - bh, width: Math.max(2, gx - 3), height: bh, rx: 1.5, fill: hot ? d.color || "var(--chart-1)" : "color-mix(in oklab, var(--chart-1) 22%, transparent)", class: "rise" }, svg);
				r.style.setProperty("--i", i);
			});
		},
		// Bar chart with labelled days and a filled peak. data: {labels:[], values:[]}
		bars: function (svg, d, w) {
			var h = +svg.dataset.h || 150, B = 22, n = d.values.length, gx = w / n, bw = Math.min(40, gx * 0.62), max = Math.max.apply(null, d.values), peak = d.values.indexOf(max);
			svg.setAttribute("viewBox", "0 0 " + w + " " + h);
			var pid = pattern(svg, "var(--chart-1)", "dots");
			d.values.forEach(function (v, i) {
				var bh = (v / max) * (h - B - 6), x = gx * i + (gx - bw) / 2;
				var r = el("rect", { x: x, y: h - B - bh, width: bw, height: bh, rx: 8, class: i === peak ? "peak rise" : "bar rise" }, svg);
				r.style.setProperty("--i", i);
				if (i !== peak) { var o = el("rect", { x: x, y: h - B - bh, width: bw, height: bh, rx: 8, fill: "url(#" + pid + ")", class: "rise" }, svg); o.style.setProperty("--i", i); }
				el("title", {}, r).textContent = d.labels[i] + ": " + v;
				el("text", { x: x + bw / 2, y: h - 6, "text-anchor": "middle", class: "axis" }, svg).textContent = d.labels[i];
			});
		}
	};
	function draw(svg, still) {
		var d = svg._data || (svg._data = JSON.parse(svg.dataset.values || "{}"));
		var w = Math.max(120, Math.round(svg.getBoundingClientRect().width)) || 300;
		if (svg._w === w) return; // ResizeObserver fires once on observe: skip the duplicate so entry animations play once
		svg._w = w;
		svg.toggleAttribute("data-static", !!still);
		while (svg.firstChild) svg.removeChild(svg.firstChild);
		(renderers[svg.dataset.chart] || function () {})(svg, d, w);
	}
	// Resize: let the SVG scale during the layout transition, then redraw once it settles (trailing debounce).
	var ro = "ResizeObserver" in window ? new ResizeObserver(function (es) {
		es.forEach(function (e) {
			var s = e.target;
			if (!s._w) return draw(s);
			clearTimeout(s._rt);
			s._rt = setTimeout(function () { draw(s, true); }, 140);
		});
	}) : null;
	$$("svg[data-chart]").forEach(function (s) { draw(s); if (ro) ro.observe(s); });
	// A segmented control with aria-controls swaps the dataset of the chart it controls.
	document.addEventListener("seg", function (e) {
		var id = e.target.getAttribute("aria-controls"), svg = id && document.getElementById(id);
		if (!svg || !svg.dataset.sets) return;
		svg._data = JSON.parse(svg.dataset.sets)[e.detail];
		svg._w = 0; draw(svg);
	});

	/* ---------- Table toolkit ---------- */
	$$("[data-table]").forEach(function (box) {
		var tbody = $("tbody", box), rows = $$("tr", tbody), q = "", status = "all", page = 0, size = 5;
		var search = $("[data-table-search]", box), filter = $("[data-table-filter]", box), pageSel = $("[data-page-size]", box);
		function visible() {
			return rows.filter(function (r) {
				return (status === "all" || r.dataset.status === status) && (!q || r.textContent.toLowerCase().indexOf(q) >= 0);
			});
		}
		function render() {
			var vis = visible(), pages = Math.max(1, Math.ceil(vis.length / size));
			page = Math.min(page, pages - 1);
			rows.forEach(function (r) { r.hidden = true; });
			vis.slice(page * size, page * size + size).forEach(function (r) { r.hidden = false; tbody.appendChild(r); });
			var info = $("[data-page-info]", box), sel = $("[data-selected-info]", box);
			if (info) info.textContent = "Page " + (page + 1) + " of " + pages;
			var nSel = rows.filter(function (r) { return r.isConnected && $("input", r).checked; }).length;
			if (sel) sel.textContent = nSel + " of " + rows.length + " selected";
			var bb = $("[data-bulkbar]", box);
			if (bb) { bb.hidden = nSel === 0; $("[data-bulk-count]", bb).textContent = nSel + " selected"; }
			$$("[data-page]", box).forEach(function (b) {
				var a = b.dataset.page;
				b.disabled = (a === "first" || a === "prev") ? page === 0 : page >= pages - 1;
			});
			var empty = $("[data-empty]", box);
			if (empty) empty.hidden = vis.length > 0;
		}
		if (search) search.addEventListener("input", function () { q = search.value.trim().toLowerCase(); page = 0; render(); });
		if (filter) filter.addEventListener("seg", function (e) { status = e.detail; page = 0; render(); });
		if (pageSel) pageSel.addEventListener("change", function () { size = +pageSel.value; page = 0; render(); });
		box.addEventListener("click", function (e) {
			if (e.target.closest("[data-bulk-clear]")) { rows.forEach(function (r) { $("input", r).checked = false; r.setAttribute("aria-selected", "false"); }); var all = $("[data-check-all]", box); if (all) all.checked = false; render(); return; }
			var p = e.target.closest("[data-page]");
			if (p) { var a = p.dataset.page, pages = Math.ceil(visible().length / size); page = a === "first" ? 0 : a === "prev" ? page - 1 : a === "next" ? page + 1 : pages - 1; render(); }
			var s = e.target.closest(".sort");
			if (s) {
				var th = s.closest("th"), key = th.dataset.key, dir = th.getAttribute("aria-sort") === "ascending" ? "descending" : "ascending";
				$$("th[aria-sort]", box).forEach(function (x) { x.removeAttribute("aria-sort"); });
				th.setAttribute("aria-sort", dir);
				rows.sort(function (a, b) {
					var x = a.dataset[key], y = b.dataset[key], nx = parseFloat(x), ny = parseFloat(y);
					var c = !isNaN(nx) && !isNaN(ny) ? nx - ny : String(x).localeCompare(String(y));
					return dir === "ascending" ? c : -c;
				});
				render();
			}
		});
		box.addEventListener("change", function (e) {
			var t = e.target;
			if (t.matches("[data-check-all]")) visible().slice(page * size, page * size + size).forEach(function (r) { $("input", r).checked = t.checked; r.setAttribute("aria-selected", String(t.checked)); });
			else if (t.closest("tbody")) t.closest("tr").setAttribute("aria-selected", String(t.checked));
			if (t.matches("[data-col]")) $$('[data-c="' + t.dataset.col + '"]', box).forEach(function (c) { c.hidden = !t.checked; });
			render();
		});
		render();
	});

	/* ---------- Approval gate (overview + inbox) ---------- */
	document.addEventListener("click", function (e) {
		var b = e.target.closest("[data-approve]");
		if (!b) return;
		var draft = document.getElementById(b.dataset.approve);
		if (draft && draft.classList.contains("draft-msg")) {
			var text = $(".draft-text", draft).textContent;
			var out = bubble(text, "out");
			draft.replaceWith(out);
		}
		toast(b.dataset.msg || "Reply sent");
	});
	function bubble(text, kind) {
		var d = document.createElement("div"), now = new Date();
		d.className = "bubble new " + (kind || "");
		d.textContent = text;
		var t = document.createElement("time");
		t.textContent = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
		d.appendChild(t);
		return d;
	}

	/* ---------- Inbox ---------- */
	var inbox = $("[data-inbox]");
	if (inbox) {
		var msgs = $(".msgs", inbox);
		$("[data-composer]", inbox).addEventListener("submit", function (e) {
			e.preventDefault();
			var i = $("input", e.target), v = i.value.trim();
			if (!v) return;
			msgs.appendChild(bubble(v, "out"));
			i.value = "";
			msgs.scrollTo({ top: msgs.scrollHeight, behavior: reduce ? "auto" : "smooth" });
		});
		$$(".thread", inbox).forEach(function (t) {
			t.addEventListener("click", function () {
				$$(".thread", inbox).forEach(function (x) { x.setAttribute("aria-current", String(x === t)); });
				$$("[data-lead-name]", inbox).forEach(function (n) { n.textContent = t.dataset.name; });
				$$("[data-lead-channel]", inbox).forEach(function (n) { n.textContent = t.dataset.channel; });
				$$("[data-lead-initials]", inbox).forEach(function (n) { n.textContent = t.dataset.initials; });
				// Phone: open the conversation in place of the list; the back button returns to the thread you came from.
				inbox.dataset.view = "thread";
				if (matchMedia("(max-width: 899px)").matches) { var bk = $("[data-inbox-back]", inbox); if (bk) bk.focus({ preventScroll: true }); scrollTo({ top: 0 }); }
			});
		});
		var back = $("[data-inbox-back]", inbox);
		if (back) back.addEventListener("click", function () {
			inbox.dataset.view = "list";
			var cur = $('.thread[aria-current="true"]', inbox);
			if (cur) cur.focus({ preventScroll: true });
		});
		$("[data-thread-search]", inbox).addEventListener("input", function (e) {
			var v = e.target.value.toLowerCase();
			$$(".thread", inbox).forEach(function (t) { t.hidden = v && t.textContent.toLowerCase().indexOf(v) < 0; });
		});
		$("#thread-filter", inbox).addEventListener("seg", function (e) {
			$$(".thread", inbox).forEach(function (t) { t.hidden = e.detail !== "all" && t.dataset.state !== e.detail; });
		});
		// Edit an agent draft: move its text into the composer so a person rewrites and sends it.
		inbox.addEventListener("click", function (e) {
			var b = e.target.closest("[data-edit-draft]");
			if (!b) return;
			var draft = document.getElementById(b.dataset.editDraft), i = $("[data-composer] input", inbox);
			i.value = $(".draft-text", draft).textContent;
			draft.remove();
			i.focus();
		});
		msgs.scrollTop = msgs.scrollHeight;
	}

	/* ---------- Calendar ---------- */
	var cal = $("[data-calendar]");
	if (cal) {
		var events = JSON.parse($("#events").textContent);
		var today = new Date(cal.dataset.today || Date.now());
		var view = new Date(today.getFullYear(), today.getMonth(), 1), mode = "month", term = "";
		var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
		var DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
		var key = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
		var on = function () { return $$('[name="evt-type"]', cal).filter(function (c) { return c.checked; }).map(function (c) { return c.value; }); };
		var shown = function () { var t = on(); return events.filter(function (e) { return t.indexOf(e.type) >= 0 && (!term || e.title.toLowerCase().indexOf(term) >= 0); }); };
		function gridDays(first) {
			var start = new Date(first); start.setDate(1 - first.getDay());
			var out = []; for (var i = 0; i < 42; i++) { var d = new Date(start); d.setDate(start.getDate() + i); out.push(d); }
			return out;
		}
		function render() {
			$("[data-cal-title]", cal).textContent = MONTHS[view.getMonth()] + " " + view.getFullYear();
			$("[data-mini-title]", cal).textContent = MONTHS[view.getMonth()] + " " + view.getFullYear();
			var evs = shown(), by = {};
			evs.forEach(function (e) { (by[e.date] = by[e.date] || []).push(e); });
			// Mini month
			var mini = $("[data-mini]", cal);
			mini.innerHTML = DOW.map(function (d) { return '<span class="dow">' + d.slice(0, 2) + "</span>"; }).join("");
			gridDays(view).forEach(function (d) {
				var b = document.createElement("button");
				b.type = "button"; b.textContent = d.getDate();
				if (d.getMonth() !== view.getMonth()) b.dataset.out = "";
				if (key(d) === key(today)) { b.dataset.today = ""; b.setAttribute("aria-current", "date"); }
				if (by[key(d)]) b.dataset.has = "";
				b.setAttribute("aria-label", d.toDateString());
				mini.appendChild(b);
			});
			// Main view
			var main = $("[data-cal-main]", cal);
			main.innerHTML = "";
			if (mode === "month") {
				var g = document.createElement("div");
				g.className = "cal-grid";
				g.setAttribute("role", "grid");
				g.innerHTML = DOW.map(function (d) { return '<div class="dow" role="columnheader">' + d + "</div>"; }).join("");
				gridDays(view).forEach(function (d) {
					var c = document.createElement("div"), list = by[key(d)] || [];
					c.className = "cal-day"; c.setAttribute("role", "gridcell");
					if (d.getMonth() !== view.getMonth()) c.dataset.out = "";
					if (key(d) === key(today)) c.dataset.today = "";
					c.innerHTML = '<span class="d">' + d.getDate() + "</span>";
					list.slice(0, 3).forEach(function (e) {
						var b = document.createElement("button");
						b.type = "button"; b.className = "evt c-" + e.type; b.title = e.time + " " + e.title;
						b.innerHTML = (e.time ? "<time>" + e.time + "</time>" : "") + "<span>" + e.title.replace(/</g, "&lt;") + "</span>";
						c.appendChild(b);
					});
					if (list.length > 3) c.insertAdjacentHTML("beforeend", '<span class="more">+' + (list.length - 3) + " more</span>");
					g.appendChild(c);
				});
				main.appendChild(g);
			} else {
				var a = document.createElement("div");
				a.className = "agenda tile";
				var days = Object.keys(by).filter(function (k) { return k.slice(0, 7) === key(view).slice(0, 7); }).sort();
				a.innerHTML = days.length ? days.map(function (k) {
					var d = new Date(k + "T00:00");
					return '<div class="agenda-day"><h3>' + DOW[d.getDay()] + " " + d.getDate() + "</h3><ul>" + by[k].map(function (e) { return '<li class="c-' + e.type + '"><span class="num faint">' + (e.time || "All day") + "</span> " + e.title.replace(/</g, "&lt;") + "</li>"; }).join("") + "</ul></div>";
				}).join("") : '<p class="muted">Nothing scheduled this month.</p>';
				main.appendChild(a);
			}
			// Counts
			$$('[name="evt-type"]', cal).forEach(function (c) {
				var n = events.filter(function (e) { return e.type === c.value && e.date.slice(0, 7) === key(view).slice(0, 7); }).length;
				var s = c.closest("label").lastElementChild; if (s) s.textContent = n;
			});
		}
		cal.addEventListener("click", function (e) {
			var n = e.target.closest("[data-cal-nav]");
			if (!n) return;
			var a = n.dataset.calNav;
			view = a === "today" ? new Date(today.getFullYear(), today.getMonth(), 1) : new Date(view.getFullYear(), view.getMonth() + (a === "next" ? 1 : -1), 1);
			render();
		});
		cal.addEventListener("change", function (e) { if (e.target.name === "evt-type") render(); });
		$("[data-cal-search]", cal).addEventListener("input", function (e) { term = e.target.value.trim().toLowerCase(); render(); });
		$("#cal-view", cal).addEventListener("seg", function (e) { mode = e.detail; render(); });
		render();
	}

	/* ---------- Panels switched by a segmented control (Board / List) ---------- */
	document.addEventListener("seg", function (e) {
		var host = e.target.dataset.panels && document.getElementById(e.target.dataset.panels);
		if (!host) return;
		Array.prototype.forEach.call(host.children, function (p) { if (p.dataset.panel != null) p.hidden = p.dataset.panel !== e.detail; });
	});

	/* ---------- Forms: dirty tracking, save bar, validation, file drop ---------- */
	$$("form[data-savebar]").forEach(function (f) {
		var bar = document.getElementById(f.dataset.savebar);
		if (!bar) return;
		var mark = function () { bar.hidden = false; };
		f.addEventListener("input", mark);
		f.addEventListener("change", mark);
		f.addEventListener("submit", function (e) {
			e.preventDefault();
			var bad = $$("[required], [type=email]", f).filter(function (i) { return !i.checkValidity(); });
			bad.forEach(function (i) { i.setAttribute("aria-invalid", "true"); });
			if (bad.length) { bad[0].focus(); toast("Fix " + bad.length + (bad.length > 1 ? " fields" : " field") + " before saving", "error"); return; }
			bar.hidden = true;
			toast(f.dataset.msg || "Settings saved");
		});
		f.addEventListener("reset", function () {
			$$("[aria-invalid]", f).forEach(function (i) { i.removeAttribute("aria-invalid"); });
			setTimeout(function () { bar.hidden = true; $$(".drop .files", f).forEach(function (x) { x.textContent = ""; }); });
		});
	});
	// Validate on leave, clear as soon as the value becomes valid (never nag while typing).
	document.addEventListener("focusout", function (e) {
		var i = e.target;
		if (i.matches && i.matches(".fld .input") && i.value) i.setAttribute("aria-invalid", String(!i.checkValidity()));
	});
	document.addEventListener("input", function (e) {
		var i = e.target;
		if (i.getAttribute && i.getAttribute("aria-invalid") === "true" && i.checkValidity()) i.removeAttribute("aria-invalid");
	});
	$$(".drop").forEach(function (z) {
		var inp = $("input[type=file]", z), out = $(".files", z);
		["dragenter", "dragover"].forEach(function (t) { z.addEventListener(t, function () { z.dataset.over = ""; }); });
		["dragleave", "drop"].forEach(function (t) { z.addEventListener(t, function () { delete z.dataset.over; }); });
		inp.addEventListener("change", function () {
			if (!out) return;
			out.textContent = "";
			Array.prototype.forEach.call(inp.files, function (f) { var s = document.createElement("span"); s.className = "tag"; s.textContent = f.name; out.appendChild(s); });
		});
	});
	// Typed confirmation: the destructive button wakes only when the exact phrase is typed.
	document.addEventListener("input", function (e) {
		var i = e.target;
		if (!i.dataset || !i.dataset.confirm) return;
		var b = document.getElementById(i.dataset.confirmFor);
		if (b) b.disabled = i.value.trim() !== i.dataset.confirm;
	});
	$$("dialog").forEach(function (d) {
		d.addEventListener("close", function () { $$("[data-confirm]", d).forEach(function (i) { i.value = ""; var b = document.getElementById(i.dataset.confirmFor); if (b) b.disabled = true; }); });
	});

	/* ---------- Loading: a target shows its skeleton while busy ---------- */
	actions.refresh = function (b) {
		var t = document.getElementById(b.dataset.target);
		if (!t || t.getAttribute("aria-busy") === "true") return;
		t.setAttribute("aria-busy", "true");
		setTimeout(function () { t.setAttribute("aria-busy", "false"); toast(b.dataset.msg || "Up to date"); }, 1200);
	};

	/* ---------- Pipeline board: drag, or focus a card and press Alt+Arrow to move it ---------- */
	var board = $("[data-board]");
	if (board) {
		var live = $("[data-board-live]");
		var lanes = function () { return $$(".lane", board); };
		function tally() {
			lanes().forEach(function (l) {
				var cards = $$(".kcard", l), sum = cards.reduce(function (a, c) { return a + (+c.dataset.value || 0); }, 0);
				$(".n", l).textContent = cards.length;
				$(".sum", l).textContent = "$" + sum.toLocaleString();
			});
		}
		function moveTo(card, lane, before) {
			var list = $(".cards", lane);
			if (before) list.insertBefore(card, before); else list.appendChild(card);
			card.dataset.moved = "";
			setTimeout(function () { delete card.dataset.moved; }, 450);
			tally();
			if (live) live.textContent = $(".top b", card).textContent + " moved to " + $(".lane-head h2", lane).textContent;
		}
		var dragging = null;
		board.addEventListener("dragstart", function (e) {
			var c = e.target.closest(".kcard"); if (!c) return;
			dragging = c; c.dataset.dragging = "";
			e.dataTransfer.effectAllowed = "move";
			e.dataTransfer.setData("text/plain", c.id);
		});
		board.addEventListener("dragend", function () { if (dragging) delete dragging.dataset.dragging; dragging = null; $$(".lane[data-over]", board).forEach(function (l) { delete l.dataset.over; }); });
		board.addEventListener("dragover", function (e) {
			var l = e.target.closest(".lane"); if (!l || !dragging) return;
			e.preventDefault();
			$$(".lane[data-over]", board).forEach(function (x) { if (x !== l) delete x.dataset.over; });
			l.dataset.over = "";
		});
		board.addEventListener("drop", function (e) {
			var l = e.target.closest(".lane"); if (!l || !dragging) return;
			e.preventDefault();
			var over = e.target.closest(".kcard");
			moveTo(dragging, l, over && over !== dragging ? over : null);
			delete dragging.dataset.dragging; delete l.dataset.over;
		});
		board.addEventListener("keydown", function (e) {
			var c = e.target.closest(".kcard");
			if (!c || !e.altKey || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
			e.preventDefault();
			var all = lanes(), i = all.indexOf(c.closest(".lane")) + (e.key === "ArrowRight" ? 1 : -1);
			if (i < 0 || i >= all.length) return;
			moveTo(c, all[i]);
			c.focus();
		});
		tally();
	}

	/* ---------- Row menu: one popover, remembers which row opened it ---------- */
	var rowFor = null;
	document.addEventListener("click", function (e) {
		var b = e.target.closest("[popovertarget=row-menu]");
		if (b) rowFor = b.closest("tr");
		var item = e.target.closest("#row-menu [data-row-act]");
		if (!item || !rowFor) return;
		var name = rowFor.dataset.name || "Row", act = item.dataset.rowAct;
		$("#row-menu").hidePopover();
		if (act === "delete") { rowFor.remove(); toast(name + " removed"); } else toast(name + ": " + item.textContent.trim());
	});

	syncPrefsUI();
})();
