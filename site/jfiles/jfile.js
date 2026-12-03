// Read a jBASE hashed file (J3, JP, J4 or JR) into a description of every
// frame and field, for visual.js to draw. The formats are described in
// J3-JP-FORMAT.md, J4-FORMAT.md and JR-FORMAT.md, and the Python models
// next to this folder are the reference. Nothing here writes a file.
//
// Plain JavaScript with no dependencies: it loads as a script in a page
// (as the global JFile) and as a module in Node (for check.js).

(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.JFile = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const MAGICS = { JBC__HS3: "J3", JBC__HSP: "JP", JBC__HS4: "J4", JBC__HSR: "JR" };

    // What a frame is called in each format, by the kind this reader gives it.
    const KINDS = {
        J3: {
            header: "header",
            group: "first frame of a group (type 1)",
            overflow: "overflow frame of a group (type 2)",
            body: "record body out of its group (type 3)",
            free: "free frame (type 4)",
            unused: "not referenced",
        },
        J4: {
            header: "header",
            group: "first frame of a group",
            overflow: "later frame of a group",
            body: "record body out of its group",
            free: "free frame",
            unused: "not referenced",
        },
        JR: {
            header: "header with the pointer table",
            group: "data frame: one group (0xdada)",
            pointer: "pointer frame (0xcafe)",
            body: "body frame (0xbeef)",
            free: "free frame (0xdead)",
            unused: "not referenced",
        },
    };
    KINDS.JP = KINDS.J3;

    const ABOUT = {
        J3: "A header frame, a fixed number of group frames and, after them, frames allocated on demand. A key is hashed to a group, and a group that outgrows its frame continues in a chain of overflow frames. File offsets are 4 bytes long.",
        JP: "The J3 structure with 8-byte file offsets and a 4096-byte block. A header frame, a fixed number of group frames, then frames allocated on demand.",
        J4: "A header frame, a fixed number of group frames and, after them, frames allocated on demand. A group or a large record body is a chain of frames that stores one byte string. Frames carry no type: what a frame is follows from what points to it.",
        JR: "A header frame that holds a table of pointers to groups, and frames added one at a time. A group is one data frame. A group that outgrows its frame splits: first into more slots of the table, then into pointer frames.",
    };

    const HASHES = {
        0: "start 0, then h = h * 16 + c for each byte, low 31 bits",
        2: "start 0, then h = h * 16 + c and a fold of the top 4 bits for each byte, low 31 bits",
        3: "start 0, then h = h * 10 + c for each byte, low 32 bits",
        4: "start 0, then h = (h * 10 + c) and 0x7fffffff for each byte",
        5: "start 0x14a24a5, then h = (h xor c) * 0x1000193 for each byte, low 31 bits",
        6: "start 0x811c9dc5, then h = (h xor c) * 0x1000193 for each byte, low 31 bits",
    };

    class Corrupt extends Error {}

    function hex(n, width) {
        return "0x" + n.toString(16).padStart(width || 0, "0");
    }

    function plural(n, word) {
        return n + " " + word + (n === 1 ? "" : "s");
    }

    class Reader {
        constructor(bytes) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        }

        check(at, size) {
            if (at < 0 || at + size > this.bytes.length) {
                throw new Corrupt("a read of " + size + " bytes at " + hex(at) + " is past the end");
            }
        }

        u16(at) {
            this.check(at, 2);
            return this.view.getUint16(at);
        }

        u32(at) {
            this.check(at, 4);
            return this.view.getUint32(at);
        }

        u64(at) {
            this.check(at, 8);
            const high = this.view.getUint32(at);
            if (high > 0x1fffff) throw new Corrupt("the 8-byte number at " + hex(at) + " is too large");
            return high * 0x100000000 + this.view.getUint32(at + 4);
        }

        uint(at, size) {
            return size === 8 ? this.u64(at) : size === 4 ? this.u32(at) : this.u16(at);
        }
    }

    // JediBaseHashUINT. The running value is 64 bits wide, hence BigInt.
    function baseHash(key, method) {
        const wide = (1n << 64n) - 1n;
        let h = 0n;
        if (method === 2) {
            for (const c of key) {
                h = ((h << 4n) + BigInt(c)) & wide;
                const top = h & 0xf0000000n;
                if (top) h = h ^ top ^ (top >> 24n);
            }
            return Number(h & 0x7fffffffn);
        }
        if (method === 3) {
            for (const c of key) h = (h * 10n + BigInt(c)) & wide;
            return Number(h & 0xffffffffn);
        }
        if (method === 4) {
            for (const c of key) h = (h * 10n + BigInt(c)) & 0x7fffffffn;
            return Number(h);
        }
        if (method === 5 || method === 6) {
            if (!key.length) return method === 5 ? 0x14a24a5 : 0x11c9dc5;
            h = method === 5 ? 0x14a24a5n : 0x811c9dc5n;
            for (const c of key) h = ((BigInt(c) ^ h) * 0x1000193n) & wide;
            return Number(h & 0x7fffffffn);
        }
        for (const c of key) h = ((h << 4n) + BigInt(c)) & wide;
        return Number(h & 0x7fffffffn);
    }

    // HASHRRehash: the child index in a JR pointer frame of a given level.
    function rehash(h, level, moduli) {
        let mask = 0xf0cc55aa;
        if (level) mask = ((mask << level) | (mask >>> (32 - level))) >>> 0;
        return (((mask ^ h) & 0x7fffffff) >>> 0) % moduli[Math.min(level, moduli.length - 1)];
    }

    function hashRule(method) {
        return HASHES[method in HASHES ? method : 0];
    }

    // Bytes as printable text: UTF-8 if valid, else Latin-1, with escapes.
    function text(bytes, limit) {
        const cut = limit && bytes.length > limit;
        const part = cut ? bytes.subarray(0, limit) : bytes;
        let decoded;
        try {
            decoded = new TextDecoder("utf-8", { fatal: true }).decode(part);
        } catch (error) {
            decoded = Array.from(part, (c) => String.fromCharCode(c)).join("");
        }
        const shown = decoded.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"));
        return cut ? shown + "…" : shown;
    }

    function time(seconds) {
        const date = new Date(seconds * 1000);
        if (!seconds || isNaN(date)) return String(seconds);
        return seconds + " (" + date.toISOString().replace("T", " ").replace(".000Z", " UTC") + ")";
    }

    function same(a, b) {
        if (a.length !== b.length) return false;
        for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return false;
        return true;
    }

    // The file as a list of frames, each with the fields found in it.

    function makeFile(bytes, type, frameSize) {
        const count = Math.ceil(bytes.length / frameSize);
        const frames = [];
        for (let index = 0; index < count; index++) {
            frames.push({ index, offset: index * frameSize, kind: "unused", title: "not referenced", fields: [], chain: null, order: 0, fill: null });
        }
        return {
            type,
            bytes,
            reader: new Reader(bytes),
            frameSize,
            frames,
            chains: [],
            groups: [],
            records: [],
            free: [],
            problems: [],
            facts: [],
            tree: [],
            kinds: KINDS[type],
            about: ABOUT[type],
        };
    }

    function frameAt(file, offset) {
        return file.frames[Math.floor(offset / file.frameSize)];
    }

    // Record one field. `value` is a number for every class but these:
    // magic and text (taken from the bytes), key, body and mark (given).
    function note(file, at, size, cls, name, value, more) {
        const frame = frameAt(file, at);
        if (!frame || !size) return;
        const field = Object.assign({ at, size, cls, name, value }, more);
        if (cls === "link" && field.target === undefined && value > 0 && value < file.bytes.length) field.target = value;
        if (field.text === undefined) {
            if (cls === "link") field.text = value ? hex(value) : "0";
            else if (cls === "time") field.text = time(value);
            else if (cls === "flag") field.text = hex(value);
            else if (cls === "magic") field.text = text(file.bytes.subarray(at, at + size));
            else if (cls === "text") field.text = text(file.bytes.subarray(at, at + size)).replace(/(\\x00)+$/, "");
            else field.text = String(value);
        }
        frame.fields.push(field);
    }

    // A table of [offset, size, class, name] rows read from one place.
    function noteAll(file, base, rows) {
        const values = {};
        for (const [at, size, cls, name, more] of rows) {
            const value = cls === "magic" || cls === "text" ? null : file.reader.uint(base + at, size);
            note(file, base + at, size, cls, name, value, more);
            values[name] = value;
        }
        return values;
    }

    // Give a frame its role. A frame can have one role only.
    function claim(file, offset, kind, title, chain) {
        if (offset <= 0 || offset % file.frameSize || offset + file.frameSize > file.bytes.length) {
            throw new Corrupt(hex(offset) + " is not the offset of a frame");
        }
        const frame = frameAt(file, offset);
        if (frame.kind !== "unused") throw new Corrupt("the frame at " + hex(offset) + " is used twice: " + frame.title + ", and " + title);
        frame.kind = kind;
        frame.title = title;
        if (chain) {
            frame.chain = chain.id;
            frame.order = chain.frames.length;
            chain.frames.push(offset);
        }
        return frame;
    }

    function newChain(file, kind, title) {
        const chain = { id: file.chains.length, kind, title, frames: [] };
        file.chains.push(chain);
        return chain;
    }

    function retitle(file, chain, title) {
        chain.frames.forEach((offset, n) => {
            const frame = frameAt(file, offset);
            frame.title = chain.frames.length > 1 ? title + ", frame " + (n + 1) + " of " + chain.frames.length : title;
        });
    }

    // A byte string kept in pieces: the used parts of the frames of a chain.
    function addSegment(segments, at, length) {
        const last = segments[segments.length - 1];
        segments.push({ start: last ? last.start + last.length : 0, file: at, length: Math.max(0, length) });
    }

    function join(file, segments, limit) {
        let total = segments.reduce((sum, segment) => sum + segment.length, 0);
        if (limit !== undefined) total = Math.min(total, limit);
        const out = new Uint8Array(total);
        for (const segment of segments) {
            if (segment.start >= total) break;
            const length = Math.min(segment.length, total - segment.start);
            out.set(file.bytes.subarray(segment.file, segment.file + length), segment.start);
        }
        return out;
    }

    // The pieces of a part of such a byte string, as places in the file.
    function pieces(segments, at, size) {
        const out = [];
        for (const segment of segments) {
            const low = Math.max(at, segment.start);
            const high = Math.min(at + size, segment.start + segment.length);
            if (low < high) out.push({ file: segment.file + low - segment.start, length: high - low });
        }
        return out;
    }

    function noteData(file, segments, at, size, cls, name, value, more) {
        for (const piece of pieces(segments, at, size)) note(file, piece.file, piece.length, cls, name, value, more);
    }

    // Records of a group. `shape` says how the format lays a record out.
    function parseRecords(file, group, shape) {
        const data = join(file, group.segments);
        const reader = new Reader(data);
        const segments = group.segments;
        group.bytes = data.length;
        let at = 0;
        while (data.length - at > shape.header) {
            const word = reader.u32(at);
            const keyLength = word & shape.keyMask;
            const length = reader.u32(at + 4);
            const stamp = reader.uint(at + 8, shape.header - 8);
            const keyEnd = at + shape.header + keyLength;
            if (keyEnd >= data.length || data[keyEnd] !== 0xff) {
                throw new Corrupt("no 0xff after the key of the record at byte " + at + " of the group");
            }
            const key = data.slice(at + shape.header, keyEnd);
            const outside = shape.outside(word, length);
            const size = outside ? shape.header + keyLength + 1 + shape.pointer : shape.header + keyLength + length + 2;
            if (at + size > data.length || (!outside && data[at + size - 1] !== 0xff)) {
                throw new Corrupt("no 0xff after the body of the record at byte " + at + " of the group");
            }
            const start = pieces(segments, at, 1)[0].file;
            const record = {
                index: file.records.length,
                key,
                keyText: text(key),
                length,
                stamp,
                group,
                at: start,
                frame: frameAt(file, start).offset,
                outside,
                pointer: outside ? reader.uint(keyEnd + 1, shape.pointer) : 0,
                bodyFrames: [],
                bodyPieces: [],
            };
            const more = { record: record.index };
            const flagged = shape.keyMask === 0xffff && word & 0x10000;
            noteData(file, segments, at, 4, "size", "key length", keyLength, flagged ? Object.assign({ text: keyLength + ", and the flag 0x10000: body out of the group" }, more) : more);
            noteData(file, segments, at + 4, 4, "size", "body length", length, more);
            noteData(file, segments, at + 8, shape.header - 8, "time", "time of the write", stamp, more);
            noteData(file, segments, at + shape.header, keyLength, "key", "key", null, Object.assign({ text: record.keyText }, more));
            noteData(file, segments, keyEnd, 1, "mark", "end of the key", null, Object.assign({ text: "0xff" }, more));
            if (outside) {
                noteData(file, segments, keyEnd + 1, shape.pointer, "link", "first frame of the body", record.pointer, more);
            } else {
                record.bodyPieces = pieces(segments, keyEnd + 1, length);
                const preview = text(data.subarray(keyEnd + 1, keyEnd + 1 + length), 60);
                noteData(file, segments, keyEnd + 1, length, "body", "body", null, Object.assign({ text: preview }, more));
                noteData(file, segments, keyEnd + 1 + length, 1, "mark", "end of the body", null, Object.assign({ text: "0xff" }, more));
            }
            group.records.push(record);
            file.records.push(record);
            at += size;
        }
        group.left = data.length - at;
    }

    function body(file, record) {
        const out = new Uint8Array(record.length);
        let at = 0;
        for (const piece of record.bodyPieces) {
            const length = Math.min(piece.length, record.length - at);
            out.set(file.bytes.subarray(piece.file, piece.file + length), at);
            at += length;
        }
        return out;
    }

    function noteBody(file, record, segments) {
        record.bodyPieces = pieces(segments, 0, record.length);
        const preview = record.bodyPieces.length ? text(file.bytes.subarray(record.bodyPieces[0].file, record.bodyPieces[0].file + Math.min(60, record.bodyPieces[0].length)), 60) : "";
        for (const piece of record.bodyPieces) {
            note(file, piece.file, piece.length, "body", "body of " + record.keyText, null, { text: preview, record: record.index });
        }
        if (record.bodyPieces.reduce((sum, piece) => sum + piece.length, 0) < record.length) {
            throw new Corrupt("the body of " + record.keyText + " is shorter than its length");
        }
    }

    function attempt(file, where, action) {
        try {
            return action();
        } catch (error) {
            if (!(error instanceof Corrupt)) throw error;
            file.problems.push(where + ": " + error.message);
            return null;
        }
    }

    // J4: frames have one header and no type.

    const J4_HEADER = [
        [0x00, 8, "magic", "file type"],
        [0x08, 4, "size", "frame size"],
        [0x0c, 4, "size", "secondary record size"],
        [0x10, 4, "count", "number of groups"],
        [0x14, 4, "count", "always 1"],
        [0x18, 8, "time", "creation time"],
        [0x20, 4, "count", "hash method"],
        [0x24, 4, "flag", "flags"],
        [0x28, 8, "link", "offset of group 0"],
        [0x30, 8, "link", "first free frame"],
        [0x38, 4, "count", "number of free frames"],
        [0x3c, 8, "link", "end of the file", { target: null }],
        [0x54, 0x40, "text", "resize parameters for jrestore"],
    ];

    const J4_FRAME = [
        [0x00, 8, "link", "next frame"],
        [0x08, 4, "count", "frames after this one"],
        [0x0c, 8, "link", "previous frame"],
        [0x14, 4, "count", "frames before this one"],
        [0x18, 8, "link", "first frame of the chain"],
        [0x20, 4, "count", "sequence number"],
        [0x24, 8, "time", "time of the last write"],
        [0x2c, 4, "flag", "flags"],
        [0x30, 4, "size", "payload bytes used"],
    ];

    // JRunFileIOLinkRead: a first frame and the frames linked from it.
    function chain4(file, base, kinds, title) {
        const payload = file.frameSize - 0x34;
        const chain = newChain(file, kinds[0], title);
        const segments = [];
        claim(file, base, kinds[0], title, chain);
        const first = noteAll(file, base, J4_FRAME);
        const following = first["frames after this one"];
        if (following > file.frames.length) throw new Corrupt("the frame at " + hex(base) + " counts " + following + " more frames");
        addSegment(segments, base + 0x34, Math.min(following ? payload : first["payload bytes used"], payload));
        frameAt(file, base).fill = (0x34 + segments[0].length) / file.frameSize;
        let previous = base;
        let at = first["next frame"];
        for (let n = 0; n < following; n++) {
            claim(file, at, kinds[1], title, chain);
            const head = noteAll(file, at, J4_FRAME);
            if (head["sequence number"] !== first["sequence number"] || head["previous frame"] !== previous) {
                throw new Corrupt("broken chain at " + hex(at));
            }
            const used = Math.min(head["payload bytes used"], payload);
            addSegment(segments, at + 0x34, used);
            frameAt(file, at).fill = (0x34 + used) / file.frameSize;
            previous = at;
            at = head["next frame"];
        }
        retitle(file, chain, title);
        return { chain, segments, seq: first["sequence number"] };
    }

    function parseJ4(file) {
        const head = noteAll(file, 0, J4_HEADER);
        const count = head["number of groups"];
        const secondary = head["secondary record size"];
        const shape = { header: 0x10, keyMask: 0x0fffffff, pointer: 8, outside: (word, length) => length >= secondary };
        file.method = head["hash method"];
        file.facts = [
            ["frame size", head["frame size"]],
            ["groups", count],
            ["secondary record size", secondary],
            ["hash method", file.method],
        ];
        for (let number = 0; number < count; number++) {
            const base = head["offset of group 0"] + number * file.frameSize;
            const group = { number, label: "group " + number, base, frames: [], segments: [], records: [], bytes: 0 };
            file.groups.push(group);
            attempt(file, group.label, () => {
                const read = chain4(file, base, ["group", "overflow"], group.label);
                group.frames = read.chain.frames;
                group.segments = read.segments;
                parseRecords(file, group, shape);
            });
            for (const record of group.records) {
                if (!record.outside) continue;
                attempt(file, "record " + record.keyText, () => {
                    const read = chain4(file, record.pointer, ["body", "body"], "body of record " + record.keyText);
                    record.bodyFrames = read.chain.frames;
                    noteBody(file, record, read.segments);
                });
            }
        }
        walkFree(file, head["first free frame"], head["number of free frames"], (at) => {
            return noteAll(file, at, [[0, 8, "link", "next free frame"]])["next free frame"];
        });
        chainedExtras(file, head["offset of group 0"]);
    }

    // J3 and JP: one structure, with file offsets of 4 or 8 bytes.

    function layout3(pointer) {
        const P = pointer;
        return {
            P,
            header: [
                [0x00, 8, "magic", "file type"],
                [0x08, 4, "size", "frame size"],
                [0x0c, 4, "size", "secondary record size"],
                [0x10, 4, "count", "number of groups"],
                [0x14, 4, "count", P === 4 ? "always 1" : "always 3"],
                [0x18, 4, "time", "creation time"],
                [0x1c, 4, "count", "hash method"],
                [0x20, 4, "flag", "flags"],
                [0x24, P, "link", "offset of group 0"],
                [0x24 + P, P, "link", "first free frame"],
                [0x24 + 2 * P, 4, "count", "number of free frames"],
                [0x28 + 2 * P, P, "link", "end of the file", { target: null }],
            ],
            links: [
                [0, P, "link", "next frame"],
                [P, P, "link", "previous frame"],
                [2 * P, 4, "count", "frame type"],
            ],
            used:
                P === 4
                    ? [[2 * P + 4, 4, "size", "bytes used"]]
                    : [
                          [2 * P + 4, 2, "count", "frames to set aside (a hint)"],
                          [2 * P + 6, 2, "size", "bytes used"],
                      ],
            group: [
                [2 * P + 8, 4, "count", "sequence number"],
                [2 * P + 12, 4, "time", "time"],
                [2 * P + 16, 4, "count", "records with the body out of the group"],
            ],
            overflow: [
                [2 * P + 4, 4, "size", "bytes used"],
                [2 * P + 8, 4, "count", "sequence number"],
            ],
            groupHeader: 2 * P + 20,
            overflowHeader: 2 * P + 12,
            bodyHeader: 2 * P + 4,
        };
    }

    // JediHASH3ReadGroup, JediHASHPReadGroup.
    function group3(file, L, group) {
        const size = file.frameSize;
        const chain = newChain(file, "group", group.label);
        claim(file, group.base, "group", group.label, chain);
        const first = Object.assign(noteAll(file, group.base, L.links), noteAll(file, group.base, L.used), noteAll(file, group.base, L.group));
        const used = first["bytes used"] & 0xffff;
        if (first["previous frame"] || first["frame type"] !== 1 || used < L.groupHeader || used > size || (first["next frame"] && used !== size)) {
            throw new Corrupt("bad group frame at " + hex(group.base));
        }
        addSegment(group.segments, group.base + L.groupHeader, used - L.groupHeader);
        frameAt(file, group.base).fill = used / size;
        let previous = group.base;
        let at = first["next frame"];
        while (at) {
            claim(file, at, "overflow", group.label, chain);
            const head = Object.assign(noteAll(file, at, L.links), noteAll(file, at, L.overflow));
            const part = head["bytes used"];
            if (head["previous frame"] !== previous || head["frame type"] !== 2 || head["sequence number"] !== first["sequence number"] || part < L.overflowHeader || part > size) {
                throw new Corrupt("broken chain at " + hex(at));
            }
            addSegment(group.segments, at + L.overflowHeader, part - L.overflowHeader);
            frameAt(file, at).fill = part / size;
            previous = at;
            at = head["next frame"];
        }
        retitle(file, chain, group.label);
        group.frames = chain.frames;
    }

    function body3(file, L, record) {
        const title = "body of record " + record.keyText;
        const chain = newChain(file, "body", title);
        const segments = [];
        let previous = 0;
        let at = record.pointer;
        let got = 0;
        while (at && got < record.length) {
            claim(file, at, "body", title, chain);
            const head = noteAll(file, at, L.links);
            if (head["frame type"] !== 3 || head["previous frame"] !== previous) throw new Corrupt("bad body frame at " + hex(at));
            addSegment(segments, at + L.bodyHeader, file.frameSize - L.bodyHeader);
            got += file.frameSize - L.bodyHeader;
            previous = at;
            at = head["next frame"];
        }
        retitle(file, chain, title);
        record.bodyFrames = chain.frames;
        noteBody(file, record, segments);
    }

    function parse3(file, pointer) {
        const L = layout3(pointer);
        const head = noteAll(file, 0, L.header);
        const count = head["number of groups"];
        const shape = { header: 0x0c, keyMask: 0xffff, pointer, outside: (word) => Boolean(word & 0x10000) };
        file.method = head["hash method"];
        file.facts = [
            ["frame size", head["frame size"]],
            ["groups", count],
            ["secondary record size", head["secondary record size"]],
            ["hash method", file.method],
        ];
        for (let number = 0; number < count; number++) {
            const base = head["offset of group 0"] + number * file.frameSize;
            const group = { number, label: "group " + number, base, frames: [], segments: [], records: [], bytes: 0 };
            file.groups.push(group);
            attempt(file, group.label, () => {
                group3(file, L, group);
                parseRecords(file, group, shape);
            });
            for (const record of group.records) {
                if (record.outside) attempt(file, "record " + record.keyText, () => body3(file, L, record));
            }
        }
        walkFree(file, head["first free frame"], head["number of free frames"], (at) => {
            const read = noteAll(file, at, [
                [0, pointer, "link", "next free frame"],
                [2 * pointer, 4, "count", "frame type"],
            ]);
            if (read["frame type"] !== 4) throw new Corrupt("bad free frame at " + hex(at));
            return read["next free frame"];
        });
        chainedExtras(file, head["offset of group 0"]);
    }

    function walkFree(file, head, count, next) {
        const chain = newChain(file, "free", "free frame");
        attempt(file, "free list", () => {
            let at = head;
            while (at) {
                claim(file, at, "free", "free frame", chain);
                at = next(at);
            }
        });
        retitle(file, chain, "free frame");
        file.free = chain.frames;
        if (count !== undefined && chain.frames.length !== count) {
            file.problems.push("free list: the header counts " + count + " free frames and the list has " + chain.frames.length);
        }
    }

    // What the three chained formats share: the tree and the key lookup.
    function chainedExtras(file, groupOffset) {
        const count = file.groups.length;
        file.tree = [
            {
                label: "Groups",
                note: plural(count, "group") + ", " + plural(file.records.length, "record"),
                children: file.groups.map((group) => ({
                    label: group.label,
                    frames: group.frames.length ? group.frames : [group.base],
                    note: plural(group.records.length, "record") + ", " + plural(group.bytes, "byte"),
                    children: group.records.filter((record) => record.outside).map(bodyNode),
                })),
            },
            freeNode(file),
        ];
        file.locate = (key) => {
            const h = baseHash(key, file.method);
            const number = h % count;
            const group = file.groups[number];
            const steps = [
                { text: "Hash method " + file.method + " (" + hashRule(file.method) + ") gives h = " + hex(h, 8) + "." },
                {
                    text: "h mod " + count + " = " + number + ". The key belongs to group " + number + ", whose first frame is at " + hex(groupOffset) + " + " + number + " × " + file.frameSize + " = " + hex(group.base) + ".",
                    frames: [group.base],
                    at: group.base,
                },
            ];
            return search(file, group, key, steps);
        };
    }

    function bodyNode(record) {
        return { label: record.keyText, note: plural(record.length, "byte") + " out of the group", frames: record.bodyFrames, record: record.index };
    }

    function freeNode(file) {
        return { label: "Free frames", note: file.free.length ? "in the order of the list" : "none", frames: file.free };
    }

    // The last steps of a lookup: the records of the group, in stored order.
    function search(file, group, key, steps) {
        const position = group.records.findIndex((record) => same(record.key, key));
        const record = position < 0 ? null : group.records[position];
        steps.push({
            text: "The " + plural(group.records.length, "record") + " of the group (" + plural(group.frames.length, "frame") + ") are compared with the key in stored order.",
            frames: group.frames,
            at: group.frames[0],
        });
        if (!record) {
            steps.push({ text: "No record has this key." });
        } else if (record.outside) {
            steps.push({ text: "Record " + (position + 1) + " matches. It holds no body, only the offset " + hex(record.pointer) + ".", frames: [record.frame], at: record.at, record: record.index });
            steps.push({
                text: "The body of " + plural(record.length, "byte") + " is read from " + plural(record.bodyFrames.length, "frame") + " starting there.",
                frames: record.bodyFrames,
                at: record.pointer,
                record: record.index,
            });
        } else {
            steps.push({ text: "Record " + (position + 1) + " matches. Its body of " + plural(record.length, "byte") + " follows the key.", frames: [record.frame], at: record.at, record: record.index });
        }
        return { steps, record };
    }

    // JR: a pointer table in the header, and typed frames.

    const TABLE = 0xd8;
    const SLOTS = 485;

    const JR_HEADER = [
        [0x00, 8, "magic", "file type"],
        [0x08, 4, "size", "frame size"],
        [0x0c, 4, "size", "out-of-group threshold"],
        [0x10, 4, "count", "first internal modulo"],
        [0x14, 4, "count", "revision level"],
        [0x18, 4, "time", "creation time"],
        [0x1c, 4, "count", "hash method"],
        [0x20, 4, "flag", "flags"],
        [0x24, 8, "size", "frame size again"],
        [0x2c, 8, "link", "first free frame"],
        [0x34, 4, "count", "number of free frames"],
        [0x38, 8, "link", "end of the file", { target: null }],
        [0x40, 4, "count", "second internal modulo"],
        [0xc4, 4, "count", "third internal modulo"],
        [0xc8, 4, "count", "minimum split level"],
        [0xcc, 4, "count", "deallocation mode"],
    ];

    const JR_FRAME = [
        [0x00, 2, "magic", "frame type"],
        [0x02, 2, "size", "bytes used"],
        [0x04, 2, "count", "index in the parent"],
        [0x06, 2, "count", "level"],
        [0x08, 8, "link", "offset of the pointer to this frame"],
        [0x10, 8, "link", "next frame (not used)"],
    ];

    const JR_POINTERS = JR_FRAME.map((row) => (row[0] === 2 ? [2, 2, "count", "number of children"] : row));

    const JR_BODY = [
        [0x00, 2, "magic", "frame type"],
        [0x02, 2, "stale", "left over from the frame buffer"],
        [0x04, 2, "count", "frames after this one"],
        [0x06, 2, "count", "number in the chain"],
        [0x08, 8, "link", "previous frame"],
        [0x10, 8, "link", "next frame"],
    ];

    const JR_FREE = [
        [0x00, 2, "magic", "frame type"],
        [0x10, 8, "link", "next free frame"],
    ];

    function typed(file, at, rows) {
        const values = noteAll(file, at, rows);
        const type = file.reader.u16(at);
        const field = frameAt(file, at).fields.find((entry) => entry.at === at);
        field.text = hex(type, 4);
        values["frame type"] = type;
        return values;
    }

    function parseJR(file) {
        const reader = file.reader;
        const head = noteAll(file, 0, JR_HEADER);
        let internal = [head["first internal modulo"] & 0xffff, head["second internal modulo"] & 0xffff, head["third internal modulo"] & 0xffff];
        if (!internal[0]) throw new Corrupt("no internal modulo");
        internal = internal.slice(0, !internal[1] ? 1 : !internal[2] ? 2 : 3);
        const external = [];
        for (let n = 0; n < 32; n++) {
            const modulo = reader.u16(0x84 + 2 * n);
            if (!modulo) break;
            note(file, 0x84 + 2 * n, 2, "count", "external modulo " + (n + 1), modulo);
            external.push(modulo);
        }
        if (!external.length) throw new Corrupt("no external modulo");
        const levels = internal.length;
        const revision = head["revision level"];
        file.method = head["hash method"];
        file.facts = [
            ["frame size", head["frame size"]],
            ["internal modulos", internal.join("/")],
            ["external modulos", external.join("/")],
            ["out-of-group threshold", head["out-of-group threshold"]],
            ["hash method", file.method],
        ];

        // The table: where each level starts, and a field for every slot.
        const starts = [];
        let width = 1;
        let total = 0;
        for (const modulo of internal) {
            starts.push(total);
            width *= modulo;
            total += width;
        }
        total = Math.min(total, SLOTS);
        const slotValue = (slot) => reader.u64(TABLE + 8 * slot);
        for (let slot = 0; slot < total; slot++) {
            const level = starts.filter((start) => start <= slot).length - 1;
            const value = slotValue(slot);
            const kind = !value ? "no group yet" : value < 0x1000 ? "split: its first child slot is at " + hex(value) : "frame at " + hex(value);
            note(file, TABLE + 8 * slot, 8, "link", "slot " + slot + " (level " + level + ")", value, { text: kind, quiet: !value });
        }

        const groupByFrame = new Map();
        const shape = { header: 0x0c, keyMask: 0xffff, pointer: 8, outside: (word) => Boolean(word & 0x10000) };

        function frameNode(pointer, parent, index, level, path) {
            const type = reader.u16(pointer);
            if (type === 0xdada) {
                const group = { number: file.groups.length, label: "group " + path, base: pointer, frames: [pointer], segments: [], records: [], bytes: 0 };
                file.groups.push(group);
                groupByFrame.set(pointer, group);
                claim(file, pointer, "group", group.label);
                const header = typed(file, pointer, JR_FRAME);
                checkPlace(header, pointer, parent, index, level);
                const used = Math.min(header["bytes used"], file.frameSize - 0x18);
                addSegment(group.segments, pointer + 0x18, used);
                frameAt(file, pointer).fill = (0x18 + used) / file.frameSize;
                attempt(file, group.label, () => parseRecords(file, group, shape));
                const children = [];
                for (const record of group.records) {
                    if (!record.outside) continue;
                    attempt(file, "record " + record.keyText, () => bodyR(record));
                    children.push(bodyNode(record));
                }
                return { label: "data frame", frames: [pointer], note: plural(group.records.length, "record") + ", " + plural(used, "byte"), children };
            }
            if (type !== 0xcafe) throw new Corrupt("the frame at " + hex(pointer) + " has type " + hex(type, 4) + ", not a data or pointer frame");
            claim(file, pointer, "pointer", "pointer frame " + path);
            const header = typed(file, pointer, JR_POINTERS);
            checkPlace(header, pointer, parent, index, level);
            const modulo = external[Math.min(level, external.length - 1)];
            const children = [];
            for (let n = 0; n < modulo; n++) {
                const at = pointer + 0x18 + 8 * n;
                const child = reader.u64(at);
                note(file, at, 8, "link", "child " + n, child, { quiet: !child });
                if (!child) continue;
                const node = attempt(file, "child " + n + " of the frame at " + hex(pointer), () => frameNode(child, at, n, level + 1, path + "." + n));
                if (node) children.push(Object.assign(node, { label: "child " + n + ": " + node.label }));
            }
            return { label: "pointer frame", frames: [pointer], note: "level " + level + ", " + children.length + (children.length === 1 ? " child" : " children") + " of " + modulo, children };
        }

        function checkPlace(header, pointer, parent, index, level) {
            if (header["offset of the pointer to this frame"] !== parent || header["index in the parent"] !== index || header["level"] !== level) {
                file.problems.push("the frame at " + hex(pointer) + " does not name its place: expected parent " + hex(parent) + ", index " + index + ", level " + level);
            }
        }

        // HASHRReadLinkChain.
        function bodyR(record) {
            const title = "body of record " + record.keyText;
            const chain = newChain(file, "body", title);
            const segments = [];
            let previous = 0;
            let at = record.pointer;
            let got = 0;
            while (at && got < record.length) {
                claim(file, at, "body", title, chain);
                const header = typed(file, at, JR_BODY);
                if (header["frame type"] !== 0xbeef || header["previous frame"] !== previous || header["number in the chain"] !== chain.frames.length - 1) {
                    throw new Corrupt("bad body frame at " + hex(at));
                }
                addSegment(segments, at + 0x18, file.frameSize - 0x18);
                got += file.frameSize - 0x18;
                previous = at;
                at = header["next frame"];
            }
            retitle(file, chain, title);
            record.bodyFrames = chain.frames;
            noteBody(file, record, segments);
        }

        function slotNodes(start, level, prefix) {
            const nodes = [];
            for (let index = 0; index < internal[level]; index++) {
                const slot = start + index;
                const at = TABLE + 8 * slot;
                const pointer = slotValue(slot);
                const path = prefix + index;
                const node = { label: "slot " + slot, at, children: [] };
                if (!pointer) {
                    node.note = "no group yet";
                } else if (pointer < 0x1000) {
                    const first = (pointer - TABLE) / 8;
                    if (level >= levels - 1 || !Number.isInteger(first) || first < 0) {
                        file.problems.push("slot " + slot + " holds " + hex(pointer) + ", which is not a child slot");
                    } else {
                        node.note = "split into slots " + first + " to " + (first + internal[level + 1] - 1);
                        node.children = slotNodes(first, level + 1, path + ".");
                    }
                } else {
                    const child = attempt(file, "slot " + slot, () => frameNode(pointer, at, index, level >= levels - 1 ? 0 : level, path));
                    if (child) Object.assign(node, { frames: child.frames, note: child.label + ": " + child.note, children: child.children });
                }
                nodes.push(node);
            }
            return nodes;
        }

        const table = attempt(file, "pointer table", () => slotNodes(0, 0, "")) || [];
        walkFree(file, head["first free frame"], head["number of free frames"], (at) => {
            const read = typed(file, at, JR_FREE);
            if (read["frame type"] !== 0xdead) throw new Corrupt("bad free frame at " + hex(at));
            return read["next free frame"];
        });
        file.tree = [{ label: "Pointer table", note: "level 0 has " + plural(internal[0], "slot") + "; " + plural(file.groups.length, "group") + ", " + plural(file.records.length, "record"), children: table }, freeNode(file)];

        // HASHRFindRecord.
        file.locate = (key) => {
            const h1 = baseHash(key, file.method);
            const h2 = revision > 1 ? baseHash(key, 6) : h1;
            const hashes = [h1, h2];
            const steps = [
                {
                    text:
                        "A key has two hashes: h1 = " + hex(h1, 8) + " by the header's method " + file.method + " (" + hashRule(file.method) + ") and h2 = " + hex(h2, 8) + " by method 6. Even levels use h1 and odd levels use h2.",
                },
            ];
            let base = 0;
            let path = 0;
            let span = 1;
            let level = 0;
            let index, slot, pointer;
            for (;;) {
                index = hashes[level & 1] % internal[level];
                path = path * internal[level] + index;
                slot = base + path;
                pointer = slotValue(slot);
                const step = { text: "Table level " + level + ": h" + ((level & 1) + 1) + " mod " + internal[level] + " = " + index + ", which is slot " + slot + " at " + hex(TABLE + 8 * slot) + ".", frames: [0], at: TABLE + 8 * slot };
                steps.push(step);
                if (!(pointer > 0 && pointer < 0x1000)) break;
                step.text += " The slot was split, so the search goes to its child slots.";
                if (level >= levels - 1) return { steps, record: null };
                span *= internal[level];
                base += span;
                level += 1;
            }
            let frameLevel = level >= levels - 1 ? 0 : level;
            while (pointer) {
                const frame = frameAt(file, pointer);
                if (!frame || (frame.kind !== "group" && frame.kind !== "pointer")) break;
                if (frame.kind === "group") {
                    steps[steps.length - 1].text += " It points to the data frame at " + hex(pointer) + ".";
                    return search(file, groupByFrame.get(pointer), key, steps);
                }
                const modulo = external[Math.min(frameLevel, external.length - 1)];
                index = rehash(hashes[frameLevel & 1], frameLevel, external);
                const at = pointer + 0x18 + 8 * index;
                steps.push({
                    text: "Pointer frame at " + hex(pointer) + ", level " + frameLevel + ": ((h" + ((frameLevel & 1) + 1) + " xor rotate_left(0xf0cc55aa, " + frameLevel + ")) and 0x7fffffff) mod " + modulo + " = " + index + ", which is child " + index + ".",
                    frames: [pointer],
                    at,
                });
                pointer = reader.u64(at);
                frameLevel += 1;
            }
            steps.push({ text: "The pointer is 0: there is no group here yet, so no record has this key." });
            return { steps, record: null };
        };
    }

    // The type of a file from its first 8 bytes, or null.
    function kind(bytes) {
        return MAGICS[text(bytes.subarray(0, 8))] || null;
    }

    function open(bytes) {
        const type = kind(bytes);
        if (!type) throw new Corrupt("not a jBASE hashed file: it does not start with JBC__HS3, JBC__HS4, JBC__HSP or JBC__HSR");
        const frameSize = new Reader(bytes).u32(8);
        if (frameSize < 0x100 || frameSize > bytes.length) throw new Corrupt("the header gives a frame size of " + frameSize);
        const file = makeFile(bytes, type, frameSize);
        file.frames[0].kind = "header";
        file.frames[0].title = "header";
        attempt(file, "file", () => {
            if (type === "J4") parseJ4(file);
            else if (type === "JR") parseJR(file);
            else parse3(file, type === "J3" ? 4 : 8);
        });
        for (const frame of file.frames) frame.fields.sort((a, b) => a.at - b.at);
        file.facts.push(["frames", file.frames.length], ["records", file.records.length], ["free frames", file.free.length]);
        file.body = (record) => body(file, record);
        if (!file.locate) file.locate = () => ({ steps: [], record: null });
        return file;
    }

    return { open, kind, text, hex, baseHash, rehash, Corrupt };
});
