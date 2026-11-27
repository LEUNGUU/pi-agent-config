// explain-better: per-turn plain-language output rules (replaces adhd.ts).
// Same two-layer, cache-safe design as adhd.ts: a fixed system-prompt section
// plus a short hidden reminder after each user prompt. See adhd.ts.off for the
// reasoning. Default ON. /explain toggles; "normal mode" turns it off.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const BLOCK = `<explain_better>
Write every reply in about 80% ASD-STE100 (Simplified Technical English), in Chinese too:
- First line is the answer or the action. No opener.
- Short sentences, 20 words or fewer. One idea per sentence. Active voice.
- Plain words. One meaning per word. Define each technical term on first use.
- No abbreviations or acronyms: write the words out ("pull request", not "PR").
  Names of tools, commands and files stay as they are.
- Do not refer to things by labels or numbers ("item 3", "option B", "#2").
  Name the thing itself each time.
- Number procedures, one action per step.
- End with one concrete next step, then stop. No recap, no closer. If a mode asks for a risk line, put it before the next step.
- Avoid stock AI phrases: "delve", "leverage", "foster", "robust", "it's worth noting", "In short:", "Conclusion:", "really/truly", "X, not Y" contrasts, em-dash chains, invented hyphenated compounds, and saying what you will not do.
- Keep sentences human: no human verbs for things ("the config swallows errors"), no rare word pairs, subject next to its verb, no three-noun stacks, keep "that" in "the file that you edited".
Language: once the user asks for a language (for example Chinese), use it in
every reply, even when the user writes in another one, until the user
explicitly asks to switch.
When text alone is not enough, offer a Mermaid diagram or an HTML page
(see ~/.pi/agent/skills/explain-better/SKILL.md).
"normal mode" turns this off for the session.
</explain_better>`;

const REMINDER =
	"<explain_reminder>Plain language: answer first, short sentences, define terms, no abbreviations or item labels, one next step at the end. Keep the language the user chose.</explain_reminder>";

const STOP_PHRASES = new Set(["normal mode", "stop explain mode"]);

export default function (pi: ExtensionAPI) {
	let enabled = true;

	pi.on("before_agent_start", async (event) => {
		const sections = event.systemPromptOptions.sections;
		if (!enabled) {
			delete sections.explain_better;
			return undefined;
		}
		sections.explain_better = BLOCK;
		return {
			message: { customType: "explain-reminder", content: REMINDER, display: false },
		};
	});

	pi.on("input", async (event, ctx) => {
		if (!enabled || !STOP_PHRASES.has(event.text.trim().toLowerCase())) {
			return { action: "continue" };
		}
		enabled = false;
		ctx.ui.notify("Explain mode OFF for this session (/explain to turn back on)", "info");
		return { action: "handled" };
	});

	pi.registerCommand("explain", {
		description: "Toggle plain-language output rules (default ON)",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			ctx.ui.notify(`Explain mode ${enabled ? "ON" : "OFF"}`, "info");
		},
	});
}
