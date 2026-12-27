import type { Frame, PlanIndex, Position } from "@lonely-chart/visual-runtime";
import { signalReader, stateAt } from "@lonely-chart/visual-runtime";

type Override = { studyValue?: number; hindsight?: boolean };

/** A local inspection pauses the presentation and leaves its authored clock untouched. */
export class StudyControls {
    private readonly root = document.createElement("section");
    private readonly label = document.createElement("label");
    private readonly title = document.createElement("strong");
    private readonly input = document.createElement("input");
    private readonly output = document.createElement("output");
    private readonly history = document.createElement("button");
    private override: Override = {};

    constructor(side: HTMLElement, inspect: () => void) {
        this.root.className = "lc-study";
        this.input.type = "range";
        this.input.oninput = () => {
            this.override = { studyValue: this.input.valueAsNumber };
            inspect();
        };
        this.history.type = "button";
        this.history.textContent = "Hindsight";
        this.history.onclick = () => {
            this.override = { ...this.override, hindsight: !this.override.hindsight };
            inspect();
        };
        this.label.append(this.title, this.input);
        this.root.append(this.label, this.history, this.output);
        side.insertBefore(this.root, side.querySelector(".lc-explore, .lc-outline, .lc-chapters"));
    }

    get options(): Override {
        return this.override;
    }
    reset(): void {
        this.override = {};
    }

    update(index: PlanIndex, frame: Frame, position: Position, reducedMotion: boolean): void {
        const view = index.view(frame.view);
        const d = view?.derivative;
        const math = view?.math;
        const market = view?.market;
        this.root.hidden = !market && !d && !math;
        if (!market && !d && !math) return;
        const read = signalReader(index.plan.model.signals ?? [], stateAt(index, position, { reducedMotion }).signals);
        const h = this.override.hindsight === true;
        this.title.textContent = d || math ? "Horizontal step h" : "Completed candles";
        this.input.min = d || math ? "0" : "1";
        this.input.step = d || math ? "0.01" : "1";
        const mathRange = math ? index.plan.model.signals.find((signal) => signal.id === math.secant.run)?.range : undefined;
        this.input.max = String(market?.candles.length ?? mathRange?.[1] ?? 2);
        this.input.value = String(h ? this.input.max : (this.override.studyValue ?? (d || math ? read(d?.run ?? math!.secant.run) : Math.floor(read(market!.clock)))));
        this.input.disabled = h;
        this.history.hidden = !market;
        this.history.setAttribute("aria-pressed", String(h));
        const keys = d || math
            ? ["input", "slope-label", "slope", "proof", "domain"]
            : ["mode", "close", "resistance", "support", "outcome", "entry", "orders", "net"];
        const words = frame.marks.flatMap((m) => (m.kind === "text" && keys.includes(m.key) ? [m.text] : [])).join(" · ");
        this.input.setAttribute("aria-valuetext", d || math ? "h = " + this.input.value : this.input.value + " completed");
        if (this.output.textContent !== words) this.output.textContent = words;
    }
}
