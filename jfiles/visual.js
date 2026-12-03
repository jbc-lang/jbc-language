// Draw a jBASE hashed file read by jfile.js: a map of its frames, the
// structure that links them, its records, the path of a key lookup, and
// every field of the chosen frame over a hex dump.
//
// JFileVisual.mount(element, { samples, hash, diagrams }) builds the page
// inside `element`. `samples` is the list in samples.js. With `hash` set,
// the view is kept in the address after `#`, so a link can point at a
// frame. `diagrams` is the address of the folder diagrams.py writes, to
// offer the structure diagram of the file type.
// Plain JavaScript with no dependencies.

(function () {
    "use strict";

    const TYPES = ["J3", "JP", "J4", "JR"];
    const KIND_ORDER = ["header", "group", "overflow", "pointer", "body", "free", "unused"];
    const CLASSES = [
        ["link", "file offset"],
        ["size", "length"],
        ["count", "number"],
        ["time", "time"],
        ["flag", "flags"],
        ["magic", "type"],
        ["key", "key"],
        ["body", "body"],
        ["mark", "0xff"],
    ];
    const CHIPS = 48; // frames shown for one chain before the rest is counted
    const ROWS = 1000; // records listed at once
    const LINES = 400; // lines of a record body shown

    function escape(value) {
        return String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    }

    async function unpack(sample) {
        const packed = Uint8Array.from(atob(sample.gzip), (c) => c.charCodeAt(0));
        const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("gzip"));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // A record body as lines, split at the jBASE marks: 0xfe between
    // attributes, 0xfd between values and 0xfc between subvalues.
    function bodyLines(body) {
        const split = (bytes, mark) => {
            const parts = [];
            let from = 0;
            for (let n = 0; n <= bytes.length; n++) {
                if (n === bytes.length || bytes[n] === mark) {
                    parts.push(bytes.subarray(from, n));
                    from = n + 1;
                }
            }
            return parts;
        };
        const lines = [];
        if (!body.length) return lines;
        split(body, 0xfe).forEach((attribute, a) => {
            const values = split(attribute, 0xfd);
            if (values.length === 1 && !attribute.includes(0xfc)) {
                lines.push([0, a + 1, attribute]);
                return;
            }
            lines.push([0, a + 1, null]);
            values.forEach((value, v) => {
                const subvalues = split(value, 0xfc);
                if (subvalues.length === 1) {
                    lines.push([1, a + 1 + "." + (v + 1), value]);
                    return;
                }
                lines.push([1, a + 1 + "." + (v + 1), null]);
                subvalues.forEach((subvalue, s) => lines.push([2, a + 1 + "." + (v + 1) + "." + (s + 1), subvalue]));
            });
        });
        return lines;
    }

    let mounted = 0;

    function mount(rootElement, options) {
        options = options || {};
        const samples = options.samples || [];
        const id = "jfile-" + ++mounted;
        const state = { file: null, name: "", sample: null, frame: 0, focus: null, record: null, tab: "structure", key: "", found: null, filter: "" };

        rootElement.classList.add("jfile");
        rootElement.id = rootElement.id || id;
        rootElement.innerHTML =
            '<div class="jf-top">' +
            '<div class="jf-types" role="group" aria-label="File type">' +
            TYPES.map((type) => '<button type="button" data-type="' + type + '">' + type + "</button>").join("") +
            "</div>" +
            '<label class="jf-pick">Sample <select></select></label>' +
            '<button type="button" class="jf-open">Open a file…</button><input type="file" hidden>' +
            '<span class="jf-hint">or drop a file here. It is read in the browser and sent nowhere.</span>' +
            "</div>" +
            '<p class="jf-about"></p>' +
            '<details class="jf-picture" hidden><summary></summary><img alt=""></details>' +
            '<dl class="jf-facts"></dl>' +
            '<ul class="jf-problems"></ul>' +
            '<section class="jf-box">' +
            "<h3>Frames</h3>" +
            '<div class="jf-legend"></div>' +
            '<div class="jf-map"></div>' +
            '<p class="jf-readout">&nbsp;</p>' +
            "</section>" +
            '<div class="jf-columns">' +
            '<section class="jf-box jf-side">' +
            '<div class="jf-tabs" role="tablist">' +
            '<button type="button" role="tab" data-tab="structure">Structure</button>' +
            '<button type="button" role="tab" data-tab="records">Records</button>' +
            '<button type="button" role="tab" data-tab="find">Find a key</button>' +
            "</div>" +
            '<div class="jf-pane" data-pane="structure"></div>' +
            '<div class="jf-pane" data-pane="records"><input type="search" class="jf-filter" placeholder="Filter by key" aria-label="Filter by key"><div class="jf-list"></div></div>' +
            '<div class="jf-pane" data-pane="find"><form class="jf-find"><input type="text" placeholder="Record key" aria-label="Record key" autocomplete="off" spellcheck="false"><button type="submit">Find</button></form><p class="jf-try"></p><ol class="jf-steps"></ol></div>' +
            '<div class="jf-record"></div>' +
            "</section>" +
            '<section class="jf-box jf-detail">' +
            '<h3 class="jf-title"></h3>' +
            '<p class="jf-role"></p>' +
            '<div class="jf-chain"></div>' +
            '<div class="jf-fields"></div>' +
            '<div class="jf-swatches"></div>' +
            '<div class="jf-hex"></div>' +
            "</section>" +
            "</div>" +
            "<style></style>";

        const find = (selector) => rootElement.querySelector(selector);
        const selectElement = find(".jf-pick select");
        const inputElement = find('input[type="file"]');
        const aboutElement = find(".jf-about");
        const pictureElement = find(".jf-picture");
        const factsElement = find(".jf-facts");
        const problemsElement = find(".jf-problems");
        const legendElement = find(".jf-legend");
        const mapElement = find(".jf-map");
        const readoutElement = find(".jf-readout");
        const structureElement = find('[data-pane="structure"]');
        const listElement = find(".jf-list");
        const filterElement = find(".jf-filter");
        const keyElement = find(".jf-find input");
        const tryElement = find(".jf-try");
        const stepsElement = find(".jf-steps");
        const recordElement = find(".jf-record");
        const titleElement = find(".jf-title");
        const roleElement = find(".jf-role");
        const chainElement = find(".jf-chain");
        const fieldsElement = find(".jf-fields");
        const swatchesElement = find(".jf-swatches");
        const hexElement = find(".jf-hex");
        const styleElement = find("style");

        swatchesElement.innerHTML = CLASSES.map(([cls, label]) => '<span class="jf-c-' + cls + '">' + label + "</span>").join("") + '<span class="jf-c-none">not a field</span>';

        // Loading.

        function show(bytes, name, sample) {
            let file;
            try {
                file = JFile.open(bytes);
            } catch (error) {
                problemsElement.innerHTML = "<li>" + escape(name + ": " + error.message) + "</li>";
                return false;
            }
            Object.assign(state, { file, name, sample, frame: 0, focus: null, record: null, key: "", found: null, filter: "" });
            filterElement.value = "";
            keyElement.value = "";
            renderFile();
            return true;
        }

        async function showSample(sample, view) {
            if (!sample) return;
            show(await unpack(sample), sample.name, sample);
            if (view) restore(view);
            remember();
        }

        function showSamples(type, name) {
            const list = samples.filter((sample) => sample.type === type);
            selectElement.innerHTML = list.map((sample) => '<option value="' + escape(sample.name) + '">' + escape(sample.name) + "</option>").join("");
            if (name !== undefined) selectElement.value = name;
            return list.find((sample) => sample.name === selectElement.value) || list[0];
        }

        function chip(file, offset, label) {
            const frame = file.frames[offset / file.frameSize];
            if (!frame) return "";
            return '<button type="button" class="jf-chip jf-k-' + frame.kind + '" data-frame="' + frame.index + '">' + (label === undefined ? frame.index : escape(label)) + "</button>";
        }

        function chips(file, offsets) {
            const shown = offsets.slice(0, CHIPS).map((offset) => chip(file, offset));
            const more = offsets.length > CHIPS ? '<span class="jf-more">and ' + (offsets.length - CHIPS) + " more</span>" : "";
            return shown.join("") + more;
        }

        function renderFile() {
            const file = state.file;
            for (const buttonElement of rootElement.querySelectorAll("[data-type]")) {
                buttonElement.setAttribute("aria-pressed", String(buttonElement.dataset.type === file.type));
            }
            if (state.sample) {
                showSamples(file.type, state.sample.name);
            } else {
                showSamples(file.type);
                selectElement.insertAdjacentHTML("afterbegin", '<option value="" selected>' + escape(state.name) + " (your file)</option>");
            }
            aboutElement.innerHTML = "<strong>" + file.type + ".</strong> " + escape(file.about) + (state.sample ? ' <span class="jf-sample">This sample: ' + escape(state.sample.about) + "</span>" : "");
            if (options.diagrams) {
                pictureElement.hidden = false;
                pictureElement.querySelector("summary").textContent = "How a " + file.type + " file is structured";
                pictureElement.querySelector("img").src = options.diagrams + file.type.toLowerCase() + ".svg";
                pictureElement.querySelector("img").alt = "Block diagram of the structure of a " + file.type + " file";
            }
            factsElement.innerHTML = file.facts.map(([name, value]) => "<div><dt>" + escape(name) + "</dt><dd>" + escape(value) + "</dd></div>").join("");
            problemsElement.innerHTML = file.problems.map((problem) => "<li>" + escape(problem) + "</li>").join("");

            const present = new Set(file.frames.map((frame) => frame.kind));
            legendElement.innerHTML = KIND_ORDER.filter((kind) => present.has(kind) && file.kinds[kind])
                .map((kind) => '<span><i class="jf-cell jf-k-' + kind + '"></i>' + escape(file.kinds[kind]) + "</span>")
                .join("");
            mapElement.innerHTML = file.frames
                .map((frame) => {
                    const fill = frame.fill === null ? "" : ' style="--fill:' + Math.round(frame.fill * 100) + '%"';
                    return '<button type="button" class="jf-cell jf-k-' + frame.kind + '" data-frame="' + frame.index + '" aria-label="Frame ' + frame.index + ": " + escape(frame.title) + '"' + fill + "></button>";
                })
                .join("");
            mapElement.classList.toggle("jf-dense", file.frames.length > 400);

            structureElement.innerHTML = file.tree.map((node) => '<h4>' + escape(node.label) + ' <span class="jf-note">' + escape(node.note || "") + "</span></h4>" + (node.frames && node.frames.length ? '<p class="jf-run">' + chips(file, node.frames) + "</p>" : "") + branch(file, node.children || [])).join("");
            find('[data-tab="records"]').textContent = "Records (" + file.records.length + ")";
            tryElement.innerHTML = file.records.length
                ? "For example: " +
                  [file.records[0], file.records[Math.floor(file.records.length / 2)], file.records.find((record) => record.outside)]
                      .filter((record, n, all) => record && all.indexOf(record) === n)
                      .map((record) => '<button type="button" data-key="' + record.index + '">' + escape(record.keyText.length > 24 ? record.keyText.slice(0, 24) + "…" : record.keyText) + "</button>")
                      .join(" ")
                : "The file holds no records, so every lookup ends without one.";
            renderRecords();
            renderSteps();
            renderTab();
            renderFrame();
            renderRecord();
        }

        function branch(file, nodes) {
            if (!nodes.length) return "";
            return (
                "<ul>" +
                nodes
                    .map((node) => {
                        const target = node.record !== undefined ? ' data-record="' + node.record + '"' : node.at !== undefined ? ' data-at="' + node.at + '"' : node.frames && node.frames.length ? ' data-frame="' + node.frames[0] / file.frameSize + '"' : "";
                        const label = target ? '<button type="button" class="jf-node"' + target + ">" + escape(node.label) + "</button>" : '<span class="jf-node">' + escape(node.label) + "</span>";
                        const empty = !(node.frames && node.frames.length) && !(node.children && node.children.length);
                        return '<li' + (empty ? ' class="jf-empty"' : "") + ">" + label + " " + chips(file, node.frames || []) + ' <span class="jf-note">' + escape(node.note || "") + "</span>" + branch(file, node.children || []) + "</li>";
                    })
                    .join("") +
                "</ul>"
            );
        }

        function renderRecords() {
            const file = state.file;
            const wanted = state.filter.toLowerCase();
            const matching = wanted ? file.records.filter((record) => record.keyText.toLowerCase().includes(wanted)) : file.records;
            if (!file.records.length) {
                listElement.innerHTML = '<p class="jf-note">The file holds no records.</p>';
                return;
            }
            listElement.innerHTML =
                "<table><thead><tr><th>Key</th><th>Bytes</th><th>Stored in</th></tr></thead><tbody>" +
                matching
                    .slice(0, ROWS)
                    .map((record) => {
                        const where = record.outside ? record.group.label + ", body in " + record.bodyFrames.length + (record.bodyFrames.length === 1 ? " frame" : " frames") : record.group.label;
                        return '<tr data-record="' + record.index + '"><td><button type="button" data-record="' + record.index + '">' + (escape(record.keyText) || "<em>empty</em>") + '</button></td><td class="jf-number">' + record.length + "</td><td>" + escape(where) + "</td></tr>";
                    })
                    .join("") +
                "</tbody></table>" +
                (matching.length > ROWS ? '<p class="jf-note">The first ' + ROWS + " of " + matching.length + " records. Filter by key to see others.</p>" : "") +
                (matching.length ? "" : '<p class="jf-note">No key contains this text.</p>');
            markRecord();
        }

        function renderSteps() {
            const found = state.found;
            stepsElement.innerHTML = found ? found.steps.map((step, n) => (step.frames ? '<li class="jf-go" data-step="' + n + '" tabindex="0">' : "<li>") + escape(step.text) + "</li>").join("") : "";
            const path = new Set();
            if (found) for (const step of found.steps) for (const offset of step.frames || []) path.add(offset / state.file.frameSize);
            for (const cellElement of mapElement.children) cellElement.classList.toggle("jf-path", path.has(Number(cellElement.dataset.frame)));
        }

        function renderTab() {
            for (const tabElement of rootElement.querySelectorAll("[data-tab]")) tabElement.setAttribute("aria-selected", String(tabElement.dataset.tab === state.tab));
            for (const paneElement of rootElement.querySelectorAll("[data-pane]")) paneElement.hidden = paneElement.dataset.pane !== state.tab;
        }

        // The chosen frame: its fields, then its bytes.

        function renderFrame() {
            const file = state.file;
            const frame = file.frames[state.frame] || file.frames[0];
            const fields = frame.fields;
            const size = Math.min(file.frameSize, file.bytes.length - frame.offset);
            const chain = frame.chain === null ? null : file.chains[frame.chain];

            for (const cellElement of mapElement.children) {
                const other = file.frames[cellElement.dataset.frame];
                cellElement.classList.toggle("jf-selected", other === frame);
                cellElement.classList.toggle("jf-linked", chain !== null && other.chain === frame.chain && other !== frame);
            }
            titleElement.textContent = "Frame " + frame.index + " at " + JFile.hex(frame.offset);
            roleElement.innerHTML = '<i class="jf-cell jf-k-' + frame.kind + '"></i>' + escape(frame.title.charAt(0).toUpperCase() + frame.title.slice(1)) + '. <span class="jf-note">' + escape(file.kinds[frame.kind] || "") + "</span>";
            chainElement.innerHTML = chain && chain.frames.length > 1 ? '<span class="jf-note">Chain:</span> ' + chips(file, chain.frames) : "";
            for (const chipElement of chainElement.querySelectorAll(".jf-chip")) chipElement.classList.toggle("jf-selected", Number(chipElement.dataset.frame) === frame.index);

            // The table of fields, with a heading before each record.
            const rows = [];
            let quiet = 0;
            let heading = null;
            fields.forEach((field, n) => {
                if (field.quiet) {
                    quiet += 1;
                    return;
                }
                const part = field.record === undefined ? (frame.index ? "Frame header" : "File header") : "Record " + file.records[field.record].keyText;
                if (part !== heading) {
                    heading = part;
                    const link = field.record === undefined ? escape(part) : '<button type="button" data-record="' + field.record + '">' + escape(part) + "</button>";
                    rows.push('<tr class="jf-part"' + (field.record === undefined ? "" : ' data-r="' + field.record + '"') + '><th colspan="4">' + link + "</th></tr>");
                }
                const value = field.target ? '<button type="button" data-at="' + field.target + '">' + escape(field.text) + "</button>" : escape(field.text);
                rows.push(
                    '<tr data-f="' + n + '"' + (field.record === undefined ? "" : ' data-r="' + field.record + '"') + '><td class="jf-number">' + JFile.hex(field.at - frame.offset, 3) + '</td><td class="jf-number">' + field.size + '</td><td><i class="jf-c-' + field.cls + '"></i>' + escape(field.name) + "</td><td>" + value + "</td></tr>",
                );
            });
            fieldsElement.innerHTML = fields.length
                ? "<table><thead><tr><th>Offset</th><th>Size</th><th>Field</th><th>Value</th></tr></thead><tbody>" + rows.join("") + "</tbody></table>" + (quiet ? '<p class="jf-note">' + quiet + " empty pointers are not listed.</p>" : "")
                : '<p class="jf-note">' + (frame.kind === "unused" ? "Nothing in the file points to this frame." : "This frame has no fields.") + "</p>";

            // The hex dump. Runs of equal rows outside any field are folded.
            const owner = new Int32Array(size).fill(-1);
            fields.forEach((field, n) => owner.fill(n, field.at - frame.offset, Math.min(size, field.at - frame.offset + field.size)));
            const bytes = file.bytes.subarray(frame.offset, frame.offset + size);
            const plain = (row) => {
                for (let n = row; n < Math.min(size, row + 16); n++) if (owner[n] !== -1) return false;
                return true;
            };
            const equal = (a, b) => {
                if (b + 16 > size) return false;
                for (let n = 0; n < 16; n++) if (bytes[a + n] !== bytes[b + n]) return false;
                return true;
            };
            const out = [];
            for (let row = 0; row < size; row += 16) {
                if (row && plain(row) && plain(row - 16) && equal(row - 16, row)) {
                    let last = row;
                    while (last + 16 < size && plain(last + 16) && equal(row, last + 16)) last += 16;
                    if (last > row) {
                        out.push('<div class="jf-fold">' + ((last - row) / 16 + 1) + " more rows of the same, up to " + JFile.hex(last + 15, 4) + "</div>");
                        row = last;
                        continue;
                    }
                }
                let hexes = "";
                let chars = "";
                for (let n = row; n < Math.min(size, row + 16); n++) {
                    const field = owner[n] === -1 ? null : fields[owner[n]];
                    const open = field ? '<b class="jf-c-' + field.cls + (n === field.at - frame.offset ? " jf-first" : "") + '" data-f="' + owner[n] + '"' + (field.record === undefined ? "" : ' data-r="' + field.record + '"') + ">" : '<b class="jf-c-none">';
                    const c = bytes[n];
                    hexes += open + c.toString(16).padStart(2, "0") + " </b>";
                    chars += open + (c >= 0x20 && c < 0x7f ? escape(String.fromCharCode(c)) : ".") + "</b>";
                }
                out.push('<div class="jf-row"><span class="jf-at">' + JFile.hex(row, 4) + '</span><span class="jf-bytes">' + hexes + '</span><span class="jf-chars">' + chars + "</span></div>");
            }
            hexElement.innerHTML = out.join("");
            hexElement.scrollTop = 0;
            fieldsElement.scrollTop = 0;
            markRecord();
            markFocus();
            readout(frame.index);
        }

        // Bring `element` into view inside its scrolling box, not the page.
        function reveal(boxElement, element) {
            if (!element) return;
            const box = boxElement.getBoundingClientRect();
            const at = element.getBoundingClientRect();
            if (at.top < box.top + 30 || at.bottom > box.bottom) boxElement.scrollTop += at.top - box.top - box.height / 3;
        }

        function markFocus() {
            const file = state.file;
            const frame = file.frames[state.frame];
            for (const element of rootElement.querySelectorAll(".jf-focus")) element.classList.remove("jf-focus");
            if (state.focus === null || !frame) return;
            const n = frame.fields.findIndex((field) => state.focus >= field.at && state.focus < field.at + field.size);
            if (n < 0) return;
            for (const element of rootElement.querySelectorAll('.jf-detail [data-f="' + n + '"]')) element.classList.add("jf-focus");
            reveal(fieldsElement, fieldsElement.querySelector('[data-f="' + n + '"]'));
            reveal(hexElement, hexElement.querySelector('[data-f="' + n + '"]'));
        }

        function markRecord() {
            const scope = "#" + rootElement.id + " ";
            styleElement.textContent = state.record === null ? "" : scope + '.jf-hex [data-r="' + state.record + '"] { box-shadow: inset 0 -2px var(--jf-accent); } ' + scope + '.jf-fields .jf-part[data-r="' + state.record + '"] th, ' + scope + '.jf-list tr[data-record="' + state.record + '"] { background: var(--jf-pick); }';
        }

        function renderRecord() {
            const file = state.file;
            const record = state.record === null ? null : file.records[state.record];
            if (!record) {
                recordElement.innerHTML = "";
                return;
            }
            const body = file.body(record);
            const lines = bodyLines(body);
            const stored = record.outside ? "out of the group, in " + chips(file, record.bodyFrames) : "in the group, after the key";
            recordElement.innerHTML =
                "<h4>Record " +
                (escape(record.keyText) || "<em>with an empty key</em>") +
                "</h4>" +
                '<p class="jf-note">' +
                body.length +
                " bytes, " +
                stored +
                ". In " +
                escape(record.group.label) +
                ", " +
                chip(file, record.frame) +
                ". Written at " +
                escape(new Date(record.stamp * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC")) +
                ".</p>" +
                (lines.length
                    ? '<div class="jf-body">' +
                      lines
                          .slice(0, LINES)
                          .map(([depth, number, bytes]) => '<div style="padding-left:' + depth * 1.5 + 'em"><span class="jf-number">' + number + "</span> " + (bytes === null ? "" : escape(JFile.text(bytes, 240))) + "</div>")
                          .join("") +
                      (lines.length > LINES ? '<div class="jf-note">and ' + (lines.length - LINES) + " more lines</div>" : "") +
                      "</div>"
                    : '<p class="jf-note">The body is empty.</p>');
        }

        // Choosing things.

        function select(index, focus) {
            if (!state.file.frames[index]) return;
            state.frame = index;
            state.focus = focus === undefined ? null : focus;
            renderFrame();
            remember();
        }

        function selectOffset(at) {
            select(Math.floor(at / state.file.frameSize), at);
        }

        function selectRecord(index, stay) {
            const record = state.file.records[index];
            if (!record) return;
            state.record = index;
            renderRecord();
            if (stay) markRecord();
            else selectOffset(record.at);
        }

        function lookup(key) {
            state.key = key;
            keyElement.value = key;
            state.found = state.file.locate(new TextEncoder().encode(key));
            state.tab = "find";
            renderTab();
            renderSteps();
            const steps = state.found.steps;
            const last = steps.filter((step) => step.frames).pop();
            if (state.found.record) selectRecord(state.found.record.index, true);
            if (last) select(last.frames[0] / state.file.frameSize, last.at);
            remember();
        }

        function readout(index) {
            const frame = state.file.frames[index];
            readoutElement.textContent = frame ? "Frame " + frame.index + " at " + JFile.hex(frame.offset) + ": " + frame.title + (frame.fill === null ? "" : ", " + Math.round(frame.fill * 100) + "% used") : " ";
            for (const cellElement of mapElement.children) {
                const other = state.file.frames[cellElement.dataset.frame];
                cellElement.classList.toggle("jf-chained", Boolean(frame) && frame.chain !== null && other.chain === frame.chain);
            }
        }

        // The view in the address, for links to a frame or a lookup.

        function remember() {
            if (!options.hash || !state.sample) return;
            const view = new URLSearchParams({ type: state.file.type, sample: state.sample.name, frame: state.frame });
            if (state.focus !== null) view.set("at", state.focus);
            if (state.key) view.set("key", state.key);
            else if (state.tab !== "structure") view.set("tab", state.tab);
            history.replaceState(null, "", "#" + view);
        }

        function restore(view) {
            if (view.get("key") !== null) lookup(view.get("key"));
            else if (view.get("tab")) {
                state.tab = view.get("tab");
                renderTab();
            }
            if (view.get("frame") !== null) select(Number(view.get("frame")), view.get("at") === null ? undefined : Number(view.get("at")));
        }

        // Events.

        rootElement.addEventListener("click", (event) => {
            const element = event.target.closest("[data-type], [data-tab], [data-frame], [data-at], [data-record], [data-step], [data-key], [data-f], .jf-open");
            if (!element || !rootElement.contains(element)) return;
            const data = element.dataset;
            if (element.classList.contains("jf-open")) inputElement.click();
            else if (data.type) showSample(showSamples(data.type));
            else if (data.tab) {
                state.tab = data.tab;
                renderTab();
                remember();
            } else if (data.frame !== undefined) select(Number(data.frame));
            else if (data.at !== undefined) selectOffset(Number(data.at));
            else if (data.record !== undefined) selectRecord(Number(data.record));
            else if (data.step !== undefined) {
                const step = state.found.steps[data.step];
                if (step.record !== undefined) selectRecord(step.record, true);
                select(step.frames[0] / state.file.frameSize, step.at);
            } else if (data.key !== undefined) lookup(state.file.records[data.key].keyText);
            else if (data.f !== undefined && state.file) {
                const field = state.file.frames[state.frame].fields[data.f];
                state.focus = field.at;
                markFocus();
            }
        });

        // Pointing at a field lights its row and its bytes together.
        find(".jf-detail").addEventListener("mouseover", (event) => {
            const element = event.target.closest("[data-f]");
            const hot = element ? element.dataset.f : null;
            for (const other of rootElement.querySelectorAll(".jf-hot")) other.classList.remove("jf-hot");
            if (hot !== null) for (const other of rootElement.querySelectorAll('.jf-detail [data-f="' + hot + '"]')) other.classList.add("jf-hot");
        });

        mapElement.addEventListener("mouseover", (event) => {
            const cellElement = event.target.closest("[data-frame]");
            if (cellElement) readout(Number(cellElement.dataset.frame));
        });
        mapElement.addEventListener("focusin", (event) => readout(Number(event.target.dataset.frame)));
        mapElement.addEventListener("mouseleave", () => readout(state.frame));

        stepsElement.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && event.target.dataset.step !== undefined) event.target.click();
        });
        selectElement.addEventListener("change", () => {
            const sample = samples.find((entry) => entry.type === state.file.type && entry.name === selectElement.value);
            if (sample) showSample(sample);
        });
        filterElement.addEventListener("input", () => {
            state.filter = filterElement.value;
            renderRecords();
        });
        find(".jf-find").addEventListener("submit", (event) => {
            event.preventDefault();
            lookup(keyElement.value);
        });

        async function showUpload(upload) {
            if (!upload) return;
            if (show(new Uint8Array(await upload.arrayBuffer()), upload.name, null) && options.hash) history.replaceState(null, "", location.pathname + location.search);
        }
        inputElement.addEventListener("change", () => showUpload(inputElement.files[0]));
        rootElement.addEventListener("dragover", (event) => event.preventDefault());
        rootElement.addEventListener("drop", (event) => {
            event.preventDefault();
            showUpload(event.dataTransfer.files[0]);
        });

        // The first view: the one in the address, or the first sample.
        const view = new URLSearchParams(options.hash ? location.hash.slice(1) : "");
        const type = TYPES.includes(view.get("type")) ? view.get("type") : options.type || "J4";
        const first = samples.find((sample) => sample.type === type && sample.name === view.get("sample")) || samples.find((sample) => sample.type === type) || samples[0];
        return showSample(first, view);
    }

    globalThis.JFileVisual = { mount };
})();
