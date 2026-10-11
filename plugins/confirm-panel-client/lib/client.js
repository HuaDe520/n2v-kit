// 确认面板 v21 静态客户端（浏览器半边）— composer 小面板持久化版
// 挂载：profiles/web/cordis.patch.yml 行 confirm-panel-client（name=@dsh-local/confirm-panel-client）
// 机制：dsh-client-modules 扫描带 dsh.client 声明的 Loader 条目 → /plugins/<id>/client.js →
//       浏览器启动时随 window.__DSH_BOOT__ 自动加载（静态插件无沙箱：fetch/setInterval 直接用）。
// 数据：直接 fetch 静态 host 的 /confirm3/api（GET 全量会话 / POST action=item|comment|presence|hidden），
//       与 /confirm3 大界面同源同文件。意见失焦用 action=comment（不改变确认状态）。
window.__ModuleLoader__.load({
	id: "@dsh-local/confirm-panel-client",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let React = require("react");
		const { useState, useEffect } = React;

		// DSH 主题 token（真实：--dsw-alias-*），避免硬编码黑框/劣质字体
		const C = {
			bg: "var(--dsw-alias-bg-layer-1, rgba(255,255,255,0.04))",
			border: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.35))",
			text1: "var(--dsw-alias-label-primary, #e8eaf0)",
			text2: "var(--dsw-alias-label-secondary, #9aa3b2)",
			brand: "var(--dsw-alias-brand-primary, #3a6ea5)",
			ok: "var(--dsw-alias-state-success-primary, #2e7d4f)",
			no: "var(--dsw-alias-state-error-primary, #a03f3f)",
			warn: "var(--dsw-alias-state-warn-primary, #7d5a2e)",
		};

		// ── T40 逾期未决自动归档（2026-09-12 gen16）──────────────────────────────
		// 为什么：陈旧未决项会一直占着面板（实测最老的是另一个项目挂了数月的基准脸 v1~v4）。
		// 纪律：**只降噪，不替用户做决定** —— 不动任何账本状态，只把超过 N 天的 pending 项
		//       从主列表移到「逾期未决」折叠区，并标注逾期天数。
		// ⚠️ 判据：createdAt 缺失时**不算逾期**（宁可不收起，也不能把有意的项藏起来）。
		// 阈值：默认 7 天；改 localStorage["n2v-cf-overdue-days"] 可即时生效，host 侧另有
		//       CONFIRM_OVERDUE_DAYS 环境变量（两者独立，面板上没有阈值输入框）。
		const OVERDUE_DAYS_DEFAULT = 7;
		function overdueDays() {
			try {
				var v = parseInt(localStorage.getItem("n2v-cf-overdue-days") || "", 10);
				if (v > 0) return v;
			} catch (e) { /* ignore */ }
			return OVERDUE_DAYS_DEFAULT;
		}
		// ⚠️ 判据用「最后活动时间」= max(createdAt, updatedAt)，不是创建时间：
		//    只按 createdAt 会把"24 天前建、今天刚回过"的项也收起来（实测就是这么误收的）。
		//    两个戳都缺 ⇒ 不算逾期（宁可不收起，也不能把有意的项藏起来）。
		function lastAct(c) {
			if (!c) return 0;
			var a = Number(c.createdAt) || 0, b = Number(c.updatedAt) || 0;
			return a > b ? a : b;
		}
		function isOverdue(c, days) {
			var t = lastAct(c);
			if (!t) return false;
			return (Date.now() - t) > days * 86400000;
		}

		function btnStyle(active, red) {
			return {
				fontSize: 12, padding: "2px 8px", border: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.4))",
				borderRadius: 6, background: active ? (red ? C.no : C.ok) : "transparent",
				color: active ? "#fff" : C.text2, cursor: "pointer", marginRight: 2, fontFamily: "inherit",
			};
		}
		function extOf(p) { var s = String(p || ""); var i = s.lastIndexOf("."); return i >= 0 ? s.slice(i + 1).toLowerCase() : ""; }
		function isVideo(p) { var e = extOf(p); return e === "mp4" || e === "webm" || e === "mov"; }
		function isAudio(p) { var e = extOf(p); return e === "mp3" || e === "m4a" || e === "wav" || e === "ogg"; }

		async function apiGet() {
			try {
				const r = await fetch("/confirm3/api", { cache: "no-store" });
				const j = await r.json();
				return j && j.ok ? j : null;
			} catch (e) { return null; }
		}
		function apiPost(obj) {
			try {
				fetch("/confirm3/api", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify(obj),
				});
			} catch (e) { /* 忽略：下轮轮询会纠正 */ }
		}

		function ConfirmPanel(props) {
			const sessionId = props.sessionId;
			const [st, setSt] = useState(null);
			const [comments, setComments] = useState({});
			const [expText, setExpText] = useState({});
			const [showDone, setShowDone] = useState(false);
			const [showOverdue, setShowOverdue] = useState(false);
			const [collapsed, setCollapsed] = useState(false);

			useEffect(() => {
				let alive = true;
				const poll = async () => {
					// 用户正在输入时暂停刷新（避免受控输入被轮询重渲染打断/清空）
					try {
						const ae = document.activeElement;
						if (ae && ae.tagName === "INPUT" && ae.getAttribute("data-n2v-note") === "1") return;
						for (let i = 0; i < localStorage.length; i++) {
							const k = localStorage.key(i);
							if (k && k.indexOf("n2v-cf-draft:") === 0 && (localStorage.getItem(k) || "").trim()) return;
						}
					} catch (e) { /* ignore */ }
					const j = await apiGet();
					if (!alive) return;
					if (!j) { setSt({ err: "确认面板数据加载失败" }); return; }
					const s = (j.sessions || []).find((x) => x.sessionId === sessionId) || null;
					setSt({ seq: j.seq, session: s });
				};
				// 挂载时恢复草稿
				try {
					const init = {};
					for (let i = 0; i < localStorage.length; i++) {
						const k = localStorage.key(i);
						if (k && k.indexOf("n2v-cf-draft:" + sessionId + ":") === 0) {
							init[k.slice(("n2v-cf-draft:" + sessionId + ":").length)] = localStorage.getItem(k) || "";
						}
					}
					if (Object.keys(init).length) setComments(init);
				} catch (e) { /* ignore */ }
				poll();
				const iv = setInterval(poll, 3000);
				return () => { alive = false; clearInterval(iv); };
			}, [sessionId]);

			if (!sessionId) return React.createElement("div", { style: { padding: "4px 10px", color: C.text2, fontSize: 12 } }, "确认面板：无会话");
			if (!st) return React.createElement("div", { style: { padding: "4px 10px", color: C.text2, fontSize: 12 } }, "确认面板加载中…");
			if (st.err) return React.createElement("div", { style: { padding: "4px 10px", color: C.no, fontSize: 12 } }, "确认面板错误: " + st.err);

			const s = st.session;
			const confirms = (s && s.confirms) || [];
			const mode = (s && s.presence && s.presence.mode) || "active";
			const act = (extra) => apiPost(Object.assign({ sessionId }, extra));
			const respond = (confirmId, itemId, ok) => {
				try { localStorage.removeItem("n2v-cf-draft:" + sessionId + ":" + confirmId + "_" + itemId); } catch (e) { /* ignore */ }
				return act({ action: "item", id: confirmId, itemId, ok, comment: comments[confirmId + "_" + itemId] || "" });
			};
			const saveComment = (confirmId, itemId) => {
				const v = comments[confirmId + "_" + itemId] || "";
				act({ action: "comment", id: confirmId, itemId, comment: v });
			};
			const setMode = (m) => act({ action: "presence", mode: m });
			const allPending = confirms.filter((c) => c.status === "pending");
			const OD = overdueDays();
			const overdue = allPending.filter((c) => isOverdue(c, OD));
			const fresh = allPending.filter((c) => !isOverdue(c, OD));
			const pending = fresh;
			const done = confirms.filter((c) => c.status !== "pending");
			// 🔴 2026-10 gen32：**没在用这个技能 ⇒ 整块不显示**（用户原话：「没在用这个技能面板根本不显示」）。
			//   旧行为：无论有没有条目，**永远**至少渲染那条标题栏（「确认面板 · 待确认 0 项 · 🟢在线 …」）
			//   ⇒ 在无关会话里白占一行，用户看着烦。
			//   判据＝**当前会话一条确认都没有**（pending/overdue/done 全空）⇒ 返回 null，一个字都不占。
			//   ⚠️ 位置必须在这三个"面板自身状态"分支**之后**（缺 sessionId／加载中／加载错误——那与有没有条目无关）；
			//   ⚠️ 轮询不受影响：条目后到 ⇒ 下一次 poll 触发重渲染，面板自己就出现了。
			if (!confirms.length) return null;
			const modeTxt = mode === "active" ? "🟢 在线" : (mode === "away" ? "🌙 出门" : "😴 睡觉");
			const boxStyle = { border: C.border, borderRadius: 8, margin: "4px 0", background: C.bg, fontFamily: "inherit" };
			const rows = [];

			rows.push(React.createElement("div", { key: "h", style: { display: "flex", gap: 8, alignItems: "center", padding: "5px 10px", fontSize: 12, color: C.text2, flexWrap: "wrap" } },
				React.createElement("span", { style: { fontWeight: 600, color: C.text1 } }, "确认面板"),
				React.createElement("span", {}, "待确认 " + pending.length + " 项"),
				React.createElement("span", { style: { color: mode === "active" ? C.ok : C.warn } }, modeTxt),
				React.createElement("button", { onClick: () => setMode("active"), style: btnStyle(mode === "active") }, "🔔 在线"),
				React.createElement("button", { onClick: () => setMode("away"), style: btnStyle(mode === "away") }, "🚪 出门"),
				React.createElement("button", { onClick: () => setMode("asleep"), style: btnStyle(mode === "asleep") }, "😴 睡觉"),
				React.createElement("a", { href: "/confirm3", target: "_blank", rel: "noopener noreferrer", style: { fontSize: 12, color: C.brand, textDecoration: "none", marginLeft: 4, cursor: "pointer" } }, "🖥 大面板"),
				React.createElement("button", { onClick: () => setCollapsed(!collapsed), style: btnStyle(false) }, collapsed ? "▸ 展开" : "▾ 收起")
			));

			if (collapsed) {
				return React.createElement("div", { key: "box", style: boxStyle }, rows);
			}

			if (mode !== "active") {
				rows.push(React.createElement("div", { key: "free", style: { padding: "2px 10px", fontSize: 11, color: C.warn } }, "免确认模式：agent 无需等待确认，可继续推进"));
			}
			if (!pending.length && !done.length) {
				rows.push(React.createElement("div", { key: "e", style: { padding: "2px 10px", fontSize: 12, color: C.text2 } }, "暂无确认项"));
			}

			const renderConfirm = (c, isOd) => {
				const headTxt = (isOd ? "🕰 " : "⏳ ") + c.title + (isOd ? "（逾期未决 " + Math.floor((Date.now() - lastAct(c)) / 86400000) + " 天）" : "");
				rows.push(React.createElement("div", { key: "c" + c.id, style: { padding: "6px 10px", borderTop: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.25))" } },
					React.createElement("div", { style: { fontSize: 12, fontWeight: 600, color: C.text1 } }, headTxt),
					React.createElement("div", { style: { fontSize: 11, color: C.text2, marginTop: 1 } }, c.question || ""),
					React.createElement("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 } },
						(c.items || []).map((it) => {
							const row = [];
							const murl = "/confirm3/img?path=" + encodeURIComponent(it.image || "");
							if (it.image) {
								if (isVideo(it.image)) {
									row.push(React.createElement("video", { key: "v", controls: true, preload: "metadata", src: murl, style: { width: 130, height: 82, objectFit: "contain", borderRadius: 6, border: C.border, background: "#000" } }));
								} else if (isAudio(it.image)) {
									row.push(React.createElement("audio", { key: "a", controls: true, preload: "metadata", src: murl, style: { width: 140 } }));
								} else {
									row.push(React.createElement("img", { key: "img", src: murl, style: { width: 56, height: 56, objectFit: "cover", borderRadius: 6, border: C.border } }));
								}
							} else {
								row.push(React.createElement("span", { key: "txt", style: { fontSize: 11, color: C.text2 } }, "📄"));
							}
							row.push(React.createElement("span", { key: "l", style: { fontSize: 11, color: C.text2, maxWidth: 120 } }, it.label));
							if (it.text) {
								const tkey = c.id + "_" + it.id;
								const open = !!expText[tkey];
								row.push(React.createElement("div", {
									key: "t", onClick: () => setExpText(Object.assign({}, expText, { [tkey]: !open })),
									title: open ? "点击收起" : "点击展开全文",
									style: {
										fontSize: 11, color: C.text1, whiteSpace: "pre-wrap", overflowWrap: "break-word", lineHeight: 1.5,
										maxHeight: open ? "none" : 40, overflow: "hidden", cursor: "pointer",
										border: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.35))", borderRadius: 6,
										padding: "2px 6px", maxWidth: 300, background: "var(--dsw-alias-bg-base, rgba(0,0,0,0.2))",
									},
								}, it.text));
								row.push(React.createElement("span", { key: "th", style: { fontSize: 10, color: C.text2 } }, open ? "▴ 收起" : "▾ 展开"));
							}
							row.push(React.createElement("button", { key: "ok", onClick: () => respond(c.id, it.id, true), style: btnStyle(it.ok === true) }, "✅ 通过"));
							row.push(React.createElement("button", { key: "no", onClick: () => respond(c.id, it.id, false), style: btnStyle(it.ok === false, true) }, "❌ 不通过"));
							row.push(React.createElement("input", { key: "c", placeholder: it.comment || "意见…", value: comments[c.id + "_" + it.id] || "", "data-n2v-note": "1", onChange: (e) => {
								const nv = Object.assign({}, comments, { [c.id + "_" + it.id]: e.target.value });
								setComments(nv);
								try { localStorage.setItem("n2v-cf-draft:" + sessionId + ":" + c.id + "_" + it.id, e.target.value); } catch (err) { /* ignore */ }
							}, onBlur: () => saveComment(c.id, it.id), style: { fontSize: 12, width: 110, padding: "2px 6px", border: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.4))", borderRadius: 6, background: "transparent", color: C.text1, fontFamily: "inherit" } }));
							return React.createElement("div", { key: it.id, style: { display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap", maxWidth: 380 } }, row);
						})
					)
				));
			};

			pending.forEach((c) => renderConfirm(c, false));

			// 🕰 逾期未决（T40）：只降噪，不替用户决定；条目内容与主列表完全一致，可正常 ✅/❌
			if (overdue.length) {
				rows.push(React.createElement("div", { key: "ov-head", onClick: () => setShowOverdue(!showOverdue), style: { padding: "4px 10px", borderTop: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.25))", fontSize: 12, color: C.warn, cursor: "pointer", userSelect: "none" } },
					"🕰 逾期未决 (" + overdue.length + "，超 " + OD + " 天) " + (showOverdue ? "▾" : "▸")));
				if (showOverdue) {
					rows.push(React.createElement("div", { key: "ov-note", style: { padding: "0 10px 2px 18px", fontSize: 11, color: C.text2 } }, "只移到这里降噪，不替你决定；想处理仍可正常 ✅/❌。改阈值：localStorage 的 n2v-cf-overdue-days"));
					overdue.forEach((c) => renderConfirm(c, true));
				}
			}

			if (done.length) {
				rows.push(React.createElement("div", { key: "done-head", onClick: () => setShowDone(!showDone), style: { padding: "4px 10px", borderTop: "1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.25))", fontSize: 12, color: C.text2, cursor: "pointer", userSelect: "none" } },
					"📚 历史记录 (" + done.length + ") " + (showDone ? "▾" : "▸")));
				if (showDone) {
					done.slice().reverse().forEach((c) => {
						rows.push(React.createElement("div", { key: "d" + c.id, style: { padding: "2px 10px 2px 18px", fontSize: 11, color: C.text2 } },
							(c.status === "approve" ? "✅ " : "❌ ") + c.title));
					});
				}
			}

			return React.createElement("div", { key: "box", style: Object.assign({}, boxStyle, { maxHeight: 320, overflowY: "auto" }) }, rows);
		}

		const inject = ["slots"];
		function apply(ctx) {
			ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
				name: "conversation.input.dock",
				id: "confirm-panel-v18",
				order: 6,
			}, (props) => React.createElement(ConfirmPanel, { sessionId: props.sessionId })));
		}

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	},
});
