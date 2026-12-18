DROP TABLE IF EXISTS ssoProvider_new;
CREATE TABLE ssoProvider_new (id TEXT PRIMARY KEY NOT NULL, issuer TEXT NOT NULL, oidcConfig TEXT, samlConfig TEXT, userId TEXT REFERENCES user(id), providerId TEXT NOT NULL UNIQUE, organizationId TEXT, domain TEXT NOT NULL, createdAt DATE, updatedAt DATE);
INSERT INTO ssoProvider_new (id, issuer, oidcConfig, samlConfig, userId, providerId, organizationId, domain) SELECT id, issuer, oidcConfig, samlConfig, userId, providerId, organizationId, domain FROM ssoProvider;
DROP TABLE ssoProvider;
ALTER TABLE ssoProvider_new RENAME TO ssoProvider;
