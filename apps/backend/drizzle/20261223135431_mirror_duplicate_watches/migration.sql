-- The same topic used to be watched twice when its link came from two addresses
-- (kinozal.me and kinozal.guru): once with its Title, once as a nameless copy
-- nobody could see or stop. The copies are switched off; the named watch decides.
UPDATE "title_watches" AS "copy"
SET "watch" = 'off', "updated_at" = now()
WHERE "copy"."title_id" IS NULL
	AND "copy"."watch" <> 'off'
	AND EXISTS (
		SELECT 1
		FROM "title_watches" AS "named"
		WHERE "named"."title_id" IS NOT NULL
			AND substring("named"."topic_url" from '(?:kinozal\.[a-z]+/details\.php\?id=|rutor\.[a-z]+/torrent/)[0-9]+') IS NOT NULL
			AND regexp_replace("named"."topic_url", '^https?://(kinozal|rutor)\.[a-z]+/(?:details\.php\?id=|torrent/)([0-9]+).*$', '\1:\2')
				= regexp_replace("copy"."topic_url", '^https?://(kinozal|rutor)\.[a-z]+/(?:details\.php\?id=|torrent/)([0-9]+).*$', '\1:\2')
	);
