-- qBittorrent support is gone: drop its stored URL and API key.
DELETE FROM "provider_settings" WHERE "provider" = 'qbittorrent';
