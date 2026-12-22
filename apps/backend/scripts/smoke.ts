/**
 * Checks a running server with an empty database, over HTTP and WebSocket only:
 *   bun apps/backend/scripts/smoke.ts http://localhost:8080
 *
 * CI runs it against the Docker image: unit tests run from source and can't see what `--trim`
 * removed from the executable.
 */
const base = process.argv[2] ?? "http://localhost:8080";
const origin = process.env.CORS_ORIGIN ?? "http://localhost:3100";

async function get(path: string, headers: Record<string, string> = {}) {
	const response = await fetch(base + path, { headers });
	const body = await response.text();
	if (!response.ok) {
		throw new Error(`GET ${path}: ${response.status} ${body.slice(0, 500)}`);
	}
	return body;
}

function check(ok: boolean, what: string) {
	if (!ok) {
		throw new Error(`Failed: ${what}`);
	}
	console.log(`ok  ${what}`);
}

const page = await get("/");
check(page.includes("<html"), "the SPA page");

const script = /(?:src|href)="(\/assets\/[^"]+\.js)"/.exec(page)?.[1];
check(
	script !== undefined && (await get(script)).length > 0,
	"a script of the SPA",
);

const signUp = await fetch(`${base}/api/auth/sign-up/email`, {
	method: "POST",
	headers: { "Content-Type": "application/json", Origin: origin },
	body: JSON.stringify({
		name: "Smoke",
		email: "smoke@example.com",
		password: crypto.randomUUID(),
	}),
});
check(
	signUp.ok,
	`sign-up (${signUp.status} ${(await signUp.text()).slice(0, 200)})`,
);
const cookie = signUp.headers
	.getSetCookie()
	.map((value) => value.split(";")[0])
	.join("; ");

check(
	(await get("/trpc/hello", { cookie })).includes("Hello, World!"),
	"a tRPC query with the session",
);
check(
	(await get("/trpc/workers.list", { cookie })).includes("result"),
	"a tRPC query to the database",
);

// The backend starts rqbit as a child process and waits until it answers.
let engine = "";
for (let i = 0; i < 20 && !engine.includes('"ready"'); i++) {
	await Bun.sleep(500);
	engine = await get("/trpc/engine.status", { cookie });
}
check(engine.includes('"ready"'), `the torrent engine (${engine})`);

const reply = await new Promise<string>((resolve, reject) => {
	const socket = new WebSocket(`${base.replace(/^http/, "ws")}/trpc`, {
		headers: { cookie },
	});
	setTimeout(
		() => reject(new Error("no WebSocket reply in 10 s")),
		10_000,
	).unref();
	socket.onerror = () => reject(new Error("WebSocket error"));
	socket.onmessage = (event) => {
		resolve(String(event.data));
		socket.close();
	};
	socket.onopen = () =>
		socket.send(
			JSON.stringify({ id: 1, method: "query", params: { path: "hello" } }),
		);
});
check(reply.includes("Hello, World!"), "a tRPC query over WebSocket");
