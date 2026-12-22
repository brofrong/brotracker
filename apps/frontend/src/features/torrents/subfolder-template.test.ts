import { describe, expect, it } from "vitest";

import { renderSubfolder } from "./subfolder-template";

const dune = { title: "Дюна", year: 2021 };
const template = "{title} ({year})";

describe("renderSubfolder", () => {
	it.each([
		["fills title and year", template, dune, "Дюна (2021)"],
		["drops a missing year", template, { ...dune, year: null }, "Дюна"],
		[
			"falls back to the torrent name without a title",
			template,
			{ title: null, year: null },
			"Torrent.Name",
		],
		[
			"removes forbidden characters",
			"{title}",
			{ title: 'AC/DC: Live <>"\\|?*\u0007', year: null },
			"ACDC Live",
		],
		["strips trailing dots and spaces", "{title} . ", dune, "Дюна"],
		["keeps an empty template empty", "", dune, ""],
		[
			"cannot produce a parent segment",
			"{title}",
			{ title: "..", year: null },
			"",
		],
		[
			"cannot escape with a path title",
			"{title}",
			{ title: "../../etc", year: null },
			"....etc",
		],
		[
			"returns nothing for punctuation only",
			"{title} - ({year})",
			{ title: "?", year: null },
			"",
		],
		[
			"does not expand placeholders inside the title",
			"{title}",
			{ title: "{year}", year: 2000 },
			"{year}",
		],
	])("%s", (_case, input, title, expected) => {
		expect(renderSubfolder(input, title, "Torrent.Name")).toBe(expected);
	});
});
