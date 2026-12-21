import { describe, expect, test } from "bun:test";

import {
	extractTopicIdFromTags,
	TOPIC_TAG_PREFIX,
	topicTag,
} from "./topic-tag";

describe("topicTag", () => {
	test("builds stable brotracker topic tag for namespaced id", () => {
		expect(topicTag("rutracker:12345")).toBe(
			`${TOPIC_TAG_PREFIX}rutracker:12345`,
		);
	});

	test("builds tag for kinozal id", () => {
		expect(topicTag("kinozal:99")).toBe(`${TOPIC_TAG_PREFIX}kinozal:99`);
	});
});

describe("extractTopicIdFromTags", () => {
	test("reads namespaced rutracker tag", () => {
		expect(
			extractTopicIdFromTags("foo, brotracker:topic:rutracker:123, bar"),
		).toBe("rutracker:123");
	});

	test("reads legacy bare-digit tag as rutracker", () => {
		expect(extractTopicIdFromTags("brotracker:topic:456")).toBe(
			"rutracker:456",
		);
	});

	test("reads kinozal tag", () => {
		expect(extractTopicIdFromTags("brotracker:topic:kinozal:77")).toBe(
			"kinozal:77",
		);
	});
});
