import { describe, expect, test } from "bun:test";

import { type CoverDownloadDeps, createCoverDownload } from "./cover-download";

const PROXY = "http://proxy.test:8080";

function setup(overrides: Partial<CoverDownloadDeps> = {}) {
	const requests: { proxyUrl: string | null; referer: string | undefined }[] =
		[];
	const image = () =>
		new Response(new Uint8Array([1, 2]), {
			headers: { "content-type": "image/jpeg" },
		});
	const fetchImage = overrides.fetchImage ?? (async () => image());
	const download = createCoverDownload({
		loadProxyUrl: async () => null,
		onWarn: () => {},
		...overrides,
		fetchImage: async (url, options) => {
			requests.push({
				proxyUrl: options.proxyUrl,
				referer: options.headers.Referer,
			});
			return fetchImage(url, options);
		},
	});
	return { download, requests, image };
}

describe("cover download", () => {
	test("goes through the proxy of the release's own tracker", async () => {
		const { download, requests } = setup({
			loadProxyUrl: async (source) => (source === "kinozal" ? PROXY : null),
		});

		expect(
			await download("kinozal:1", "https://kinozal.me/i/poster/1.jpg"),
		).toEqual(new Uint8Array([1, 2]));
		await download("rutracker:1", "https://i.fastpic.org/1.jpg");

		expect(requests).toEqual([
			{ proxyUrl: PROXY, referer: "https://kinozal.me/" },
			{ proxyUrl: null, referer: "https://rutracker.org/" },
		]);
	});

	test("tries directly when the image host turns the proxy away", async () => {
		const { download, requests, image } = setup({
			loadProxyUrl: async () => PROXY,
			fetchImage: async (_url, { proxyUrl }) =>
				proxyUrl ? new Response("no", { status: 403 }) : image(),
		});

		expect(
			await download("rutracker:1", "https://i.test/1.jpg"),
		).not.toBeNull();
		expect(requests.map((r) => r.proxyUrl)).toEqual([PROXY, null]);
	});

	test("takes an image served without an image type", async () => {
		const { download } = setup({
			fetchImage: async () =>
				new Response(new Uint8Array([1, 2]), {
					headers: { "content-type": "application/octet-stream" },
				}),
		});

		expect(await download("rutor:1", "https://i.test/1.webp")).not.toBeNull();
	});

	test("gives up on pages, errors and empty files", async () => {
		const answers = [
			async () =>
				new Response("<html>", { headers: { "content-type": "text/html" } }),
			async () =>
				new Response("", { headers: { "content-type": "image/png" } }),
			async () => {
				throw new Error("The operation timed out.");
			},
		];
		for (const fetchImage of answers) {
			const { download } = setup({ fetchImage });
			expect(await download("rutor:1", "https://i.test/1.jpg")).toBeNull();
		}
	});
});
