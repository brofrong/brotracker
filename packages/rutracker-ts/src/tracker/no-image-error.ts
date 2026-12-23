/** The topic was read fine and has no picture; asking again won't help. */
export class NoImageError extends Error {
	constructor() {
		super("No image found");
		this.name = "NoImageError";
	}
}
