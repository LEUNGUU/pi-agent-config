/**
 * Custom Footer Extension
 *
 * Shows pi's own default footer. When a line does not fit the terminal (for example on an iPhone in
 * Rex), the items wrap onto more lines instead of being cut, so the context % and the model stay visible.
 * /footer toggles back to the plain built-in footer.
 */

import { type ExtensionAPI, type ExtensionContext, FooterComponent } from "@earendil-works/pi-coding-agent";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

const WIDE = 1000; // render width at which the default footer cuts nothing

/** The default footer lines, wrapped to `width` only when some item would otherwise be cut. */
export function fitFooter(render: (width: number) => string[], width: number): string[] {
	// At WIDE, the gap that right-aligns the model is huge; shrink it to two spaces.
	const flat = render(WIDE).map((line) => line.replace(/ {2,}/g, "  "));
	if (flat.every((line) => visibleWidth(line) <= width)) return render(width);
	return flat.flatMap((line) => wrapTextWithAnsi(line, width));
}

export default function (pi: ExtensionAPI) {
	let enabled = true;

	function install(ctx: ExtensionContext) {
		ctx.ui.setFooter((tui, _theme, footerData) => {
			// FooterComponent wants an AgentSession; it only reads these fields, all live views from ctx.
			const session = {
				get state() {
					return { model: ctx.model, thinkingLevel: pi.getThinkingLevel() };
				},
				get model() {
					return ctx.model;
				},
				routedModel: undefined, // shortcut: no "→ routed model" part, add it if you use virtual models
				sessionManager: ctx.sessionManager,
				getContextUsage: () => ctx.getContextUsage(),
				modelRuntime: { isUsingSubscription: () => false }, // shortcut: no " (sub)" mark, fine for Bedrock keys
			};
			const footer = new FooterComponent(session as never, footerData);
			const unsubscribe = footerData.onBranchChange(() => tui.requestRender());
			return {
				render: (width: number) => fitFooter((w) => footer.render(w), width),
				invalidate: () => footer.invalidate(),
				dispose: () => {
					unsubscribe();
					footer.dispose();
				},
			};
		});
	}

	pi.on("session_start", async (_event, ctx) => {
		if (enabled) install(ctx);
	});

	pi.registerCommand("footer", {
		description: "Toggle the wrapping footer (off = plain built-in footer)",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			if (enabled) install(ctx);
			else ctx.ui.setFooter(undefined);
			ctx.ui.notify(enabled ? "Wrapping footer enabled" : "Built-in footer restored", "info");
		},
	});
}
