import { z } from "zod";

import { protectedProcedure, router } from "../trpc";
import { stats } from "./index";
import { isTimezone } from "./periods";

const timezone = z.string().refine(isTimezone, "Expected an IANA time zone");

const day = z.iso
	.date()
	.refine((value) => value >= "2000-01-01", "Too far in the past");

export const statsRouter = router({
	traffic: protectedProcedure
		.input(
			z
				.object({
					/** Null = since the first record. */
					from: day.nullable(),
					/** Null = until today. */
					to: day.nullable(),
					timezone,
				})
				.refine(({ from, to }) => !from || !to || from <= to, {
					message: "`from` must be on or before `to`",
				}),
		)
		.query(({ input }) => stats.traffic(input)),

	library: protectedProcedure.query(() => stats.library()),

	disk: protectedProcedure
		.input(z.object({ timezone }))
		.query(({ input }) => stats.disk(input)),

	automation: protectedProcedure.query(() => stats.automation()),

	records: protectedProcedure
		.input(z.object({ timezone }))
		.query(({ input }) => stats.records(input)),
});
