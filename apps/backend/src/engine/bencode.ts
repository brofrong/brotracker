/** A decoded bencode value; strings stay raw bytes because `.torrent` files hold binary data. */
type BencodeValue =
	number | Uint8Array | BencodeValue[] | Map<string, BencodeValue>;

const utf8 = new TextDecoder();

function decode(bytes: Uint8Array): BencodeValue {
	let pos = 0;

	/** Returns the ASCII text up to `terminator` and moves past it. */
	function readUntil(terminator: string): string {
		const end = bytes.indexOf(terminator.charCodeAt(0), pos);
		if (end === -1) {
			throw new Error("unterminated bencode token");
		}
		const text = utf8.decode(bytes.subarray(pos, end));
		pos = end + 1;
		return text;
	}

	function readInteger(terminator: string): number {
		const text = readUntil(terminator);
		if (!/^-?\d+$/.test(text)) {
			throw new Error("invalid bencode integer");
		}
		return Number(text);
	}

	function readString(): Uint8Array {
		const length = readInteger(":");
		if (length < 0 || pos + length > bytes.length) {
			throw new Error("invalid bencode string length");
		}
		const value = bytes.subarray(pos, pos + length);
		pos += length;
		return value;
	}

	/** Consumes the `e` that closes a list or dictionary, if it is next. */
	function atEnd(): boolean {
		if (bytes[pos] !== "e".charCodeAt(0)) {
			return false;
		}
		pos += 1;
		return true;
	}

	function readValue(): BencodeValue {
		const marker = String.fromCharCode(bytes[pos] ?? 0);
		if (marker === "i") {
			pos += 1;
			return readInteger("e");
		}
		if (marker === "l") {
			pos += 1;
			const list: BencodeValue[] = [];
			while (!atEnd()) {
				list.push(readValue());
			}
			return list;
		}
		if (marker === "d") {
			pos += 1;
			const dict = new Map<string, BencodeValue>();
			while (!atEnd()) {
				const key = utf8.decode(readString());
				dict.set(key, readValue());
			}
			return dict;
		}
		return readString();
	}

	return readValue();
}

/** `announce` plus the flattened `announce-list`, deduped; `[]` if the bytes cannot be decoded. */
export function trackersFromTorrent(bytes: Uint8Array): string[] {
	let torrent: BencodeValue;
	try {
		torrent = decode(bytes);
	} catch {
		return [];
	}
	if (!(torrent instanceof Map)) {
		return [];
	}
	const tiers = torrent.get("announce-list");
	const urls = [
		torrent.get("announce"),
		...(Array.isArray(tiers) ? tiers.flat() : []),
	]
		.filter((value) => value instanceof Uint8Array)
		.map((value) => utf8.decode(value));
	return [...new Set(urls)];
}
