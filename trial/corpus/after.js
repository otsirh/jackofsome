(function tellLanguages({ prototype }) {
	const COLLECTIONS = [
		[/Japan|JIS|RKSJ/, "ja"],
		[/GB/, "zh-CN"],
		[/CNS|B5/, "zh-TW"],
		[/Korea|KR|KS/, "ko"]
	];
	let ofSite = "";
	self.addEventListener("message", ({ data }) => {
		ofSite = data.lang ?? ofSite;
	});
	/** What is damaged or not there says nothing. The letters are drawn all the same. */
	const read = (value) => {
		try {
			return String(value());
		} catch {
			return "";
		}
	};
	const { translateFont } = prototype;
	prototype.translateFont = async function(given) {
		const font = await translateFont.call(this, given);
		if (!font.missingFile) return font;
		const { cidEncoding } = font;
		const encoding = typeof cidEncoding === "string" ? cidEncoding : cidEncoding.name;
		const isFor = `${read(() => given.dict.get("CIDSystemInfo").get("Ordering"))} ${encoding}`;
		let language = COLLECTIONS.find(([sign]) => sign.test(isFor))?.[1];
		// Letters that are all as wide as each other pdf.js takes for those of a typewriter. In such a font they always are, and a
		// contract in Mincho would come out in Gothic.
		const kind = !language ? "monospace" : font.isSerifFont ? "serif" : "sans-serif";
		if (!language) {
			// It can have two bytes for each letter, with a mark in front. And some programs write `ja_JP`.
			const ofFile = read(() => this.xref.root.get("Lang")).replace(/[^\w-]/g, "").replace("_", "-");
			const guess = [ofFile, ofSite].find((one) => /^(ja|ko|zh)\b/i.test(one));
			if (!guess) return font;
			language = `${guess}?`;
		};
		const mend = (names) => `${names.replace(/monospace$/, kind)},"${language}"`;
		const info = font.systemFontInfo;
		// Another font of the file with the same name shares it.
		if (info) font.systemFontInfo = {
			...info,
			css: mend(info.css)
		};
		else font.fallbackName = mend(font.fallbackName);
		return font;
	};
})(PartialEvaluator);
(function markUnnamed({ prototype }, ByNumber, shapesOf, doCount, isRoom) {
	/** `g12`, `G1F`, `a65` and `cid34` only count the shapes. In `uni0416` and `afii10024` the number is that of a letter. */
	const isWord = (name) => !/\d|^G[\dA-F]{2}$/.test(name) || /^(uni|u|afii)[\dA-F]{4}/.test(name);
	/** What pdf.js leaves out of the text. */
	const isBlank = (letter) => /^[\s\p{Cf}]*$/u.test(letter);
	/** What a file can have in place of a letter without saying anything of it. */
	const isNothing = (letter) => /^[\0-\x08\x0e-\x1f\x7f-\x9f\p{Co}\p{NChar}\ufffd]*$/u.test(letter);
	const factsOf = new WeakMap();
	const { extractDataStructures, translateFont } = prototype;
	prototype.extractDataStructures = async function(...given) {
		const facts = await extractDataStructures.apply(this, given);
		// The font gets this very list of names, and nothing else of it.
		factsOf.set(facts.differences, facts);
		return facts;
	};
	prototype.translateFont = async function(given) {
		const font = await translateFont.call(this, given);
		const { differences, defaultEncoding, toUnicode, toFontChar, widths, _charToGlyph } = font;
		const facts = factsOf.get(differences);
		if (!facts) return font;
		const { baseEncodingName, builtInEncoding = [], cidToGidMap, hasIncludedToUnicodeMap: hasTable, isInternalFont } = facts;
		let isKnown;
		const variants = new Map();
		if (font.missingFile || isInternalFont) {
			// Another font is drawn in the place of one that is not in the file, and what is seen is what is read.
			isKnown = () => true;
		} else if (font.composite) {
			// A program that looks up the shape of each code can take the letters themselves for codes. Shapes that are counted have
			// the first numbers too, which are no letters.
			const areLetters = !(toUnicode instanceof ByNumber) || hasTable || cidToGidMap !== undefined && !Array.from({ length: 31 }, (_, index) => index + 1).some((code) => ![
				9,
				10,
				13
			].includes(code) && cidToGidMap.get(code));
			isKnown = (code) => areLetters && toUnicode.has(code);
		} else {
			const names = new Map();
			const add = (name, code) => name === "" || name === ".notdef" ? names.delete(code) : names.set(code, name);
			builtInEncoding.forEach(add);
			if (baseEncodingName) defaultEncoding.forEach(add);
			differences.forEach(add);
			for (const [code, name] of names) {
				const parts = name.split(".")[0].split("_");
				if (toUnicode.has(code) || parts[0] === name || !parts.every(isWord)) continue;
				const letters = this._simpleFontToUnicode({
					composite: false,
					defaultEncoding: [],
					baseEncodingName: null,
					differences: new Map(parts.entries())
				});
				if (parts.every((_, index) => letters.has(index))) variants.set(code, parts.map((_, index) => letters.get(index)).join(""));
			};
			// In a TrueType font the shapes tell which codes there are, in any other one the names of the shapes.
			const isHere = (code) => font.isType3Font || builtInEncoding.length > 0 ? names.has(code) : toFontChar.has(code) && Number(widths[code]) > 0;
			// Six letters in front of its name mark a part of a font.
			const isCounted = doCount(isHere, (code) => widths[code], /^[A-Z]{6}\+/.test(font.name));
			// A name that pdf.js does not know says nothing either, and the number would be taken for the letter.
			const isNamed = (code) => names.has(code) && isWord(names.get(code)) && (toUnicode.has(code) || variants.has(code));
			isKnown = (code) => !isCounted || code === 32 && !isHere(code) || hasTable && toUnicode.has(code) || isNamed(code);
		};
		let shapes;
		const looks = new Map();
		/** Whether there is anything to see of a letter. Undefined where that cannot be told. */
		const look = ({ fontChar, isInFont, accent, operatorListId = "" }) => {
			// Another font is drawn, by the letter that it has there.
			if (font.missingFile) return !isBlank(fontChar);
			try {
				if (font.isType3Font) {
					const drawing = given.dict.get("CharProcs").get(`${operatorListId}`);
					return drawing && !isRoom(drawing.getString(100)) ? undefined : false;
				};
				if (!isInFont || accent) return isInFont;
				// Not by means of those that the font has for pdf.js, which would miss then what was given to us.
				shapes ??= shapesOf.create(font, true);
				const path = shapes.getPath(fontChar);
				// The end of a shape is one number, or four with the place where it starts. They take up to 4 bytes each.
				return path ? path.byteLength > 16 : undefined;
			} catch {
				return undefined;
				// pdf.js cannot draw it either.
			}
		};
		const isSeen = (glyph) => {
			const shape = glyph.operatorListId ?? glyph.fontChar;
			if (!looks.has(shape)) looks.set(shape, look(glyph));
			return looks.get(shape);
		};
		/** What a letter is read as. */
		const readingOf = (code, glyph) => {
			const letter = variants.get(code) ?? glyph.unicode;
			const isSaid = isKnown(code) && (variants.has(code) || Boolean(toUnicode.get(code))) && !isNothing(letter);
			if (!isSaid && isSeen(glyph) === false) return " ";
			if (!isKnown(code) || isBlank(letter) && letter !== "­" && (isSeen(glyph) ?? !isSaid)) return "�";
			return letter === "­" ? "-" : letter.replace(/[\0-\x08\x0e-\x1f\x7f-\x9f]/g, "�");
		};
		const done = new WeakSet();
		font._charToGlyph = function(code, isSpace) {
			const glyph = _charToGlyph.call(this, code, isSpace);
			// pdf.js gives the same one whenever it comes up again.
			if (!done.has(glyph)) glyph.unicode = readingOf(code, glyph);
			done.add(glyph);
			return glyph;
		};
		return font;
	};
})(PartialEvaluator, IdentityToUnicodeMap, FontRendererFactory, function areCounted(isHere, widthOf, isPart) {
	/** Programs pass over these, because many a reader takes them for a space or for the end of a line. */
	const PASSED_OVER = [
		9,
		10,
		13,
		32,
		127,
		160,
		173
	];
	const here = Array.from({ length: 255 }, (_, index) => index + 1).filter(isHere);
	const [first = 255, last = 255] = [here[0], here.at(-1)];
	const gaps = Array.from({ length: last - first }, (_, index) => first + index).filter((code) => !isHere(code) && !PASSED_OVER.includes(code));
	// Every sign of a keyboard: that is a whole font, or what a long text needs of one.
	const isWhole = last === 126 || last > 126 && !isPart;
	// The space can have a number of its own among the others. It has a width, but nothing to draw.
	return first <= 33 && !isWhole && (gaps.length === 0 || gaps.length === 1 && Number(widthOf(gaps[0])) > 0);
}, function isOnlyRoom(commands) {
	return commands.length < 100 && /^(?:[\s\d.+-]*d[01])?[\sqQ]*$/.test(commands);
});
(function tellUnknown({ prototype }) {
	const { translateFont } = prototype;
	prototype.translateFont = async function(given) {
		const font = await translateFont.call(this, given);
		const { toUnicode } = font;
		if (!this.options.fontExtraProperties || !toUnicode) return font;
		// Without any table every code stands for itself. But a file can also say by a name that it is so.
		const isGuess = "firstChar" in toUnicode && given.toUnicode?.name === undefined;
		const get = toUnicode.get.bind(toUnicode);
		toUnicode.get = (code) => (isGuess ? undefined : get(code)) || "�";
		return font;
	};
})(PartialEvaluator);
(function lookUpFonts({ prototype }) {
	const { getTextContent } = prototype;
	prototype.getTextContent = function(given) {
		// Only the name is forgotten. A drawing that asks for no font is written in the one of the page.
		if (given.stateManager) given.stateManager.state.fontName = null;
		return getTextContent.call(this, given);
	};
})(PartialEvaluator);
(function refuseEndless(pictures, { prototype: mesh }, values, { prototype: evaluator }, { prototype: rows }, Loaded, NoFont) {
	/** It counts in 32 bits. Of a longer value it keeps only the end, and that says nothing. */
	const MOST_BITS = 32;
	/** Half as many are enough for a page of 200 inches in the finest print, and most programs take no larger one. */
	const LONGEST_SIDE = 1e6;
	const refuse = (what) => {
		throw new Error(`No file can mean ${what}`);
	};
	const measure = (width, height) => {
		if (Number(width) > LONGEST_SIDE || Number(height) > LONGEST_SIDE) refuse(`a picture of ${width} by ${height} dots`);
	};
	const { createMask, prototype: picture } = pictures;
	pictures.createMask = function(given) {
		const { dict } = given.image;
		measure(dict.get("W", "Width"), dict.get("H", "Height"));
		return createMask.call(this, given);
	};
	const { createImageData, getComponents } = picture;
	picture.createImageData = function(...how) {
		measure(this.drawWidth, this.drawHeight);
		return createImageData.apply(this, how);
	};
	picture.getComponents = function(bytes) {
		if (this.bpc > MOST_BITS) refuse(`${this.bpc} bits for a value`);
		return getComponents.call(this, bytes);
	};
	// With something else than a number it reads nothing, and never sees that it has gone through all there is.
	const { readBits, readCoordinate } = mesh;
	mesh.readBits = function(count) {
		if (!(count >= 0 && count <= MOST_BITS)) refuse(`${count} bits for a value`);
		return readBits.call(this, count);
	};
	mesh.readCoordinate = function() {
		if (!(this.context.bitsPerCoordinate > 0)) refuse("a place of no bits");
		return readCoordinate.call(this);
	};
	const { getSampleArray } = values;
	values.getSampleArray = function(sizes, outputs, bits, stream) {
		const bytes = stream.getBytes();
		const count = sizes.reduce((product, size) => product * size, outputs);
		// It takes those for nothing that are not in the file. Some programs forget the last ones, but not a million.
		if (bits > MOST_BITS || count > bytes.length * 8 + 1e6) refuse(`${count} values of ${bits} bits in ${bytes.length} bytes`);
		return getSampleArray.call(this, sizes, outputs, bits, { getBytes: () => bytes });
	};
	// A drawing can have others in it, and is read anew each time that it is drawn. If each of them has the next one twice, a few
	// lines have millions of them. So those are counted that are in a drawing which was there before. The same little sign in a
	// million places is none of them: a chart can have that, and all the places are in the file.
	const MOST_REPEATED = 1e5;
	const tasks = new WeakMap();
	for (const kind of ["getOperatorList", "getTextContent"]) {
		const readAll = evaluator[kind];
		evaluator[kind] = async function(given) {
			const { task, stream, prevRefs } = given;
			if (!tasks.has(task)) tasks.set(task, {
				seen: new Set(),
				again: new Set(),
				repeated: 0
			});
			const known = tasks.get(task);
			const around = Array.from(prevRefs ?? []);
			if (around.some((id) => known.again.has(id))) known.repeated++;
			// From here on none is read any more, or each of a million would still be looked into. Whoever asks for one gets it with
			// nothing in it: pdf.js does not find back to where it was after an error in there.
			if (around.length > 0 && known.repeated > MOST_REPEATED) {
				if (!known.isTold) console.warn(`Warning: ${kind} - ignoring XObject: No file can mean drawings in drawings without an end`);
				known.isTold = true;
				return undefined;
			};
			const id = stream.dict?.objId;
			if (id) (known.seen.has(id) ? known.again : known.seen).add(id);
			return readAll.call(this, given);
		};
	};
	// The letters of a font can be drawings, and these can have letters of other fonts in them. pdf.js waits for those fonts first. It
	// sees if that goes round in a circle from one font, but not if it has begun with two of them at the same time, as with two notes
	// on a page, or if the font has no number of its own. Then each waits for the other. So whatever would close a circle gets a
	// font without letters. That is what pdf.js gives as well where it sees it.
	/** The font whose letters an evaluator reads. */
	const inLetters = new WeakMap();
	/** The fonts that have letters of these others in theirs. There is no circle among them. */
	const needed = new WeakMap();
	const needs = (one, other) => {
		const all = new Set([one]);
		// It goes on with those that come in meanwhile.
		for (const font of all) for (const next of needed.get(font) ?? []) all.add(next);
		return all.has(other);
	};
	const { loadType3Data } = Loaded.prototype;
	Loaded.prototype.loadType3Data = function(around, ...more) {
		const clone = (options) => {
			const own = around.clone(options);
			inLetters.set(own, this.dict);
			return own;
		};
		return loadType3Data.call(this, Object.create(around, { clone: { value: clone } }), ...more);
	};
	const { loadFont } = evaluator;
	evaluator.loadFont = async function(name, given, resources, ...more) {
		const font = inLetters.get(this);
		let wanted;
		try {
			wanted = font && this.xref.fetchIfRef(given ?? resources.get("Font")?.getRaw(name));
		} catch {
			// Of what it cannot find, pdf.js says so itself.
		};
		if (font && wanted instanceof Object) {
			if (!needed.has(font)) needed.set(font, new Set());
			const known = needed.get(font);
			if (!known.has(wanted) && needs(wanted, font)) {
				console.warn(`Warning: loadFont - ignoring font "${name}": No file can mean a font that is written in itself`);
				return new Loaded({
					loadedName: "g_font_error",
					font: new NoFont(`Font "${name}" is not available.`),
					dict: wanted
				});
			};
			known.add(wanted);
		};
		return loadFont.call(this, name, given, resources, ...more);
	};
	const { extractWidths } = evaluator;
	evaluator.extractWidths = function(dict, ...more) {
		/** No character of a font has a higher number (ISO 32000-2, Annex C), and no width is as large. */
		const LAST = 65535;
		for (const key of ["W", "W2"]) {
			const said = dict.getArray(key);
			if (Array.isArray(said)) dict.set(key, said.map((one) => typeof one === "number" ? Math.min(Math.max(one, -LAST), LAST) : one));
		};
		return extractWidths.call(this, dict, ...more);
	};
	for (const kind of ["readBlockTiff", "readBlockPng"]) {
		const readBlock = rows[kind];
		rows[kind] = function() {
			const length = this.columns * this.colors * this.bits;
			// It would take this for some other length, or for none.
			if (!(length > 0 && length < 2 ** 31)) refuse(`${length} bits in a row`);
			readBlock.call(this);
		};
	}
})(PDFImage, MeshStreamReader, PDFFunction, PartialEvaluator, PredictorStream, TranslatedFont, ErrorFont);
