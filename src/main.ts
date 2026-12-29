import {
	App,
	Plugin,
	ItemView,
	PluginSettingTab,
	Setting,
	Notice,
	TFile,
	WorkspaceLeaf,
	debounce,
} from 'obsidian';
import { CrystalView } from './viewer';
import type { Edge, GraphNote, Vec3 } from './viewer';

type Toggle = 'spin' | 'labels' | 'light';
interface Conf {
	spin: boolean;
	labels: boolean;
	light: boolean;
	hide: string;
	same: string;
	pos: Record<string, Vec3>;
}
interface GraphFile {
	colorGroups?: { query: string; color: { rgb: number } }[];
}
type Rule = [kind: string, text: string];
interface Group {
	r: Rule[];
	color: string;
}
const TYPE = 'crystal-brain-view';
const DEF: Conf = { spin: true, labels: false, light: false, hide: 'Templates', same: '', pos: {} };
const PAL = ['#ec7063', '#e8b730', '#b07cc6', '#f0883e', '#2ecc71', '#5dade2', '#aab4b6', '#1abc9c'];

// Read the colors from the regular graph's groups. The first match wins, as it does there.
function parse(q: string): Rule[] {
	return q
		.split(/\s+OR\s+/)
		.map((s): Rule | null => {
			const m = s.trim().match(/^\(?(-?)(path|file):\s*(?:"([^"]*)"|(\S+?))\)?$/);
			return m && !m[1] ? [m[2], (m[3] ?? m[4]).toLowerCase()] : null;
		})
		.filter(Boolean);
}
async function graphGroups(app: App): Promise<Group[]> {
	try {
		const g = JSON.parse(await app.vault.adapter.read(app.vault.configDir + '/graph.json')) as GraphFile;
		return (g.colorGroups || [])
			.map((c) => ({ r: parse(c.query), color: '#' + (c.color.rgb >>> 0).toString(16).padStart(6, '0') }))
			.filter((c) => c.r.length);
	} catch {
		return [];
	}
}
export async function buildGraph(app: App, set: Conf): Promise<{ notes: GraphNote[]; edges: Edge[] }> {
	const G = await graphGroups(app),
		hide = set.hide
			.split('\n')
			.map((s) => s.trim().toLowerCase())
			.filter(Boolean);
	const files = app.vault
		.getMarkdownFiles()
		.filter((f) => !hide.some((h) => f.path.toLowerCase().startsWith(h.replace(/\/?$/, '/'))))
		.sort((a, b) => (a.path < b.path ? -1 : 1));
	const ix = new Map(files.map((f, i) => [f.path, i])),
		seen = new Set<string>(),
		edges: Edge[] = [];
	for (const [s, t] of Object.entries(app.metadataCache.resolvedLinks)) {
		const a = ix.get(s);
		if (a === undefined) continue;
		for (const d in t) {
			const b = ix.get(d);
			if (b === undefined || a === b) continue;
			const k = a < b ? a + '-' + b : b + '-' + a;
			if (!seen.has(k)) {
				seen.add(k);
				edges.push(a < b ? [a, b] : [b, a]);
			}
		}
	}
	const folders = [...new Set(files.map((f) => (f.path.includes('/') ? f.path.split('/')[0] : '')))];
	const grp = (f: TFile): [number, string] => {
		const p = f.path.toLowerCase(),
			n = f.name.toLowerCase();
		const i = G.findIndex((g) => g.r.some(([k, v]) => (k === 'path' ? p : n).includes(v)));
		if (i >= 0) return [i, G[i].color];
		if (G.length) return [G.length, '#9fb4cc'];
		const j = folders.indexOf(f.path.includes('/') ? f.path.split('/')[0] : '');
		return [j, PAL[j % PAL.length]];
	};
	const notes = files.map((f): GraphNote => {
		const [g, c] = grp(f);
		return { id: f.path, name: f.basename, group: g, color: c, deg: 0, r: 0 };
	});
	const by = new Map(notes.map((n) => [n.name.toLowerCase(), n]));
	for (const l of set.same.split('\n')) {
		const [a, b] = l.split('=').map((s) => s && s.trim().toLowerCase());
		const x = by.get(a),
			y = by.get(b);
		if (x && y) {
			x.group = y.group;
			x.color = y.color;
		}
	}
	for (const [a, b] of edges) {
		notes[a].deg++;
		notes[b].deg++;
	}
	return { notes, edges };
}
class BrainView extends ItemView {
	plugin: CrystalBrain;
	v: CrystalView | null;
	sig: string;
	empty: HTMLElement | null;
	constructor(leaf: WorkspaceLeaf, plugin: CrystalBrain) {
		super(leaf);
		this.plugin = plugin;
		this.navigation = false;
	}
	getViewType() {
		return TYPE;
	}
	getDisplayText() {
		return 'Crystal Brain';
	}
	getIcon() {
		return 'gem';
	}
	async onOpen() {
		const el = this.contentEl,
			s = this.plugin.conf;
		el.empty();
		el.addClass('crystal-brain-view');
		try {
			this.v = new CrystalView(el, {
				spin: s.spin,
				labels: s.labels,
				light: s.light,
				open: (p) => void this.app.workspace.openLinkText(p, '', 'tab'),
			});
		} catch (e) {
			console.error('Crystal Brain', e);
			el.empty();
			el.createDiv({
				cls: 'crystal-brain-note',
				text: "The crystal brain couldn't start its 3D graphics. Check that hardware acceleration is on in Obsidian's settings, under Appearance or General, then restart Obsidian.",
			});
			return;
		}
		const bar = el.createDiv({ cls: 'crystal-brain-bar' }),
			inp = bar.createEl('input', {
				type: 'search',
				placeholder: 'Find a note',
				attr: { 'aria-label': 'Find a note' },
			});
		inp.addEventListener('input', () => this.v.search(inp.value));
		inp.addEventListener('keydown', (e) => {
			if (e.key === 'Enter' && this.v.found?.size) this.v.goto([...this.v.found][0]);
			if (e.key === 'Escape') {
				inp.value = '';
				this.v.search('');
			}
		});
		const tog = (name: string, k: Toggle, tip: string) => {
			const b = bar.createEl('button', {
				text: name,
				attr: { 'aria-label': tip, 'aria-pressed': String(s[k]) },
			});
			b.toggleClass('is-on', s[k]);
			b.addEventListener('click', () => {
				s[k] = !s[k];
				b.toggleClass('is-on', s[k]);
				b.setAttribute('aria-pressed', String(s[k]));
				this.v.setOption(k, s[k]);
				void this.plugin.saveSettings();
			});
		};
		tog('Spin', 'spin', 'Turn slowly by itself');
		tog('Names', 'labels', 'Show names on the biggest notes');
		tog('Lighter graphics', 'light', 'Turn on if it feels slow');
		bar.createEl('button', { text: 'Reset view' }).addEventListener('click', () => {
			inp.value = '';
			this.v.reset();
		});
		await this.refresh();
		const again = debounce(
			(): void => {
				void this.refresh();
			},
			1500,
			true,
		);
		this.registerEvent(this.app.metadataCache.on('resolved', again));
		this.registerEvent(
			this.app.vault.on('rename', (f, old) => {
				const p = this.plugin.conf.pos;
				if (p[old]) {
					p[f.path] = p[old];
					delete p[old];
				}
				again();
			}),
		);
		this.registerEvent(this.app.vault.on('delete', again));
	}
	async refresh(force = false) {
		if (!this.v) return;
		const g = await buildGraph(this.app, this.plugin.conf);
		if (!this.v) return;
		const sig = JSON.stringify([g.notes.map((n) => [n.id, n.color, n.group]), g.edges]);
		if (sig === this.sig && !force) return;
		this.sig = sig;
		this.empty?.remove();
		this.empty = null;
		if (!g.notes.length)
			this.empty = this.contentEl.createDiv({
				cls: 'crystal-brain-note is-hint',
				text: 'Your notes will show up here as crystals once you add some.',
			});
		this.v.setGraph(g.notes, g.edges, this.plugin.conf.pos);
		const pos: Record<string, Vec3> = {};
		g.notes.forEach((n, i) => (pos[n.id] = this.v.pos[i].map((x) => +x.toFixed(4)) as Vec3));
		if (JSON.stringify(pos) !== JSON.stringify(this.plugin.conf.pos)) {
			this.plugin.conf.pos = pos;
			await this.plugin.saveSettings();
		}
	}
	onResize() {
		this.v?.size();
	}
	onClose() {
		this.v?.destroy();
		this.v = null;
		this.contentEl.empty();
		return Promise.resolve();
	}
}
class Tab extends PluginSettingTab {
	p: CrystalBrain;
	constructor(app: App, p: CrystalBrain) {
		super(app, p);
		this.p = p;
	}
	display() {
		const el = this.containerEl,
			s = this.p.conf;
		el.empty();
		const redo = async () => {
			await this.p.saveSettings();
			this.p.each((v) => v.refresh());
		};
		new Setting(el).setName('Open the brain').addButton((b) =>
			b
				.setButtonText('Open')
				.setCta()
				.onClick(() => void this.p.show()),
		);
		new Setting(el)
			.setName('Folders to leave out')
			.setDesc('One folder per line.')
			.addTextArea((t) =>
				t.setValue(s.hide).onChange(async (v) => {
					s.hide = v;
					await redo();
				}),
			);
		new Setting(el)
			.setName('Match another note')
			.setDesc('Give a note the same color and area as another one. One per line, like: Trybe UGC = Tercet')
			.addTextArea((t) => {
				t.setValue(s.same).onChange(async (v) => {
					s.same = v;
					await redo();
				});
				t.inputEl.rows = 6;
				t.inputEl.cols = 34;
			});
		new Setting(el)
			.setName('Rearrange the crystals')
			.setDesc('Place every note again from scratch.')
			.addButton((b) =>
				b.setButtonText('Rearrange').onClick(async () => {
					s.pos = {};
					await this.p.saveSettings();
					this.p.each((v) => v.refresh(true));
					new Notice('Crystals rearranged');
				}),
			);
		el.createEl('p', {
			text: "Colors come from the groups in Obsidian's regular graph view.",
			cls: 'setting-item-description',
		});
	}
}
export default class CrystalBrain extends Plugin {
	conf: Conf;
	async onload() {
		this.conf = Object.assign({}, DEF, (await this.loadData()) as Partial<Conf> | null);
		this.registerView(TYPE, (l) => new BrainView(l, this));
		this.addRibbonIcon('gem', 'Open Crystal Brain', () => void this.show());
		this.addCommand({ id: 'open', name: 'Open', callback: () => void this.show() });
		this.registerObsidianProtocolHandler('crystal-brain', () => void this.show());
		this.addSettingTab(new Tab(this.app, this));
	}
	each(f: (v: BrainView) => unknown) {
		for (const l of this.app.workspace.getLeavesOfType(TYPE)) if (l.view instanceof BrainView) f(l.view);
	}
	async show() {
		const w = this.app.workspace;
		let l = w.getLeavesOfType(TYPE)[0];
		if (!l) {
			l = w.getLeaf('tab');
			await l.setViewState({ type: TYPE, active: true });
		}
		await w.revealLeaf(l);
	}
	saveSettings() {
		return this.saveData(this.conf);
	}
}
