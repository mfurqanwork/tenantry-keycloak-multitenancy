import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const caddy = readFileSync(new URL('../../infra/Caddyfile', import.meta.url), 'utf8');
const site = (name) => {
  const start = caddy.indexOf(`http://${name}:`);
  assert.ok(start >= 0, `no site ${name}`);
  const end = caddy.indexOf('\nhttp://', start + 1);
  return caddy.slice(start, end < 0 ? undefined : end);
};

// The SCIM gateway is the tenant's own address (ADR-0024): <slug>.<base>/scim/v2 reaches the API.
test('tenant web hosts send /scim/* to the API', () => {
  assert.match(site('*.tenantry.localhost'), /handle \/scim\/\* \{\s+reverse_proxy \{\$API_UPSTREAM\}/);
});

test('the portal and the apex do not serve SCIM', () => {
  assert.doesNotMatch(site('*.portal.tenantry.localhost'), /\/scim/);
  assert.doesNotMatch(site('tenantry.localhost'), /\/scim/);
});

// After an update the browser must fetch the new index.html, or it keeps running the old app (Phase 6a);
// the hashed files under /assets/ may be cached for good.
for (const app of ['web', 'portal']) {
  test(`${app}'s index.html is checked again on every load; its assets are cached`, () => {
    const spa = readFileSync(new URL(`../../apps/${app}/Caddyfile.spa`, import.meta.url), 'utf8');
    assert.match(spa, /@page not path \/assets\/\*\s+header @page Cache-Control "no-cache"/);
    assert.match(spa, /header \/assets\/\* Cache-Control "public, max-age=31536000, immutable"/);
  });
}

// Search (live site): only the welcome page on the base domain may be indexed. Workspaces, the admin portal and
// Keycloak share pages that must never show up in search results.
const prod = readFileSync(new URL('../../infra/prod/Caddyfile', import.meta.url), 'utf8');
const prodSite = (address) => {
  const start = prod.indexOf(`\n${address} {`);
  assert.ok(start >= 0, `no site ${address}`);
  return prod.slice(start, prod.indexOf('\n}\n', start));
};

test('the welcome page is the only page open to search, with a canonical link and a sitemap', () => {
  const apex = prodSite('{$TENANTRY_BASE_DOMAIN}');
  assert.match(
    apex,
    /@noindex not path \/ \/robots\.txt \/sitemap\.xml\s+header @noindex X-Robots-Tag noindex/,
  );
  assert.match(apex, /header \/ Link `<https:\/\/\{\$TENANTRY_BASE_DOMAIN\}\/>; rel="canonical"`/);
  assert.match(apex, /handle \/sitemap\.xml \{[\s\S]*<loc>https:\/\/\{\$TENANTRY_BASE_DOMAIN\}\/<\/loc>/);
  assert.match(
    apex,
    /handle \/robots\.txt \{[\s\S]*Sitemap: https:\/\/\{\$TENANTRY_BASE_DOMAIN\}\/sitemap\.xml/,
  );
});

test('workspaces, the admin portal and Keycloak are never indexed', () => {
  for (const address of [
    'auth.{$TENANTRY_BASE_DOMAIN}',
    '*.portal.{$TENANTRY_BASE_DOMAIN}',
    '*.{$TENANTRY_BASE_DOMAIN}',
  ]) {
    assert.match(prodSite(address), /\n\theader X-Robots-Tag noindex\n/, address);
  }
});
