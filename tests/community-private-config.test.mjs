import { describe, expect, it } from 'vitest';
import { buildAdminSyncScript, buildFeatureSyncScript, parsePrivateAdminIds, parsePrivateFeatureSettings } from '../scripts/community-private-config.mjs';

describe('private community administrator configuration', () => {
  it('accepts exactly two immutable main-site IDs', () => {
    expect(parsePrivateAdminIds('COMMUNITY_ADMIN_MAIN_IDS=first-id,second_id\n')).toEqual(['first-id', 'second_id']);
  });

  it.each([
    '',
    'COMMUNITY_ADMIN_MAIN_IDS=\n',
    'COMMUNITY_ADMIN_MAIN_IDS=one\nCOMMUNITY_ADMIN_MAIN_IDS=two\n',
    'COMMUNITY_ADMIN_MAIN_IDS=one,two,one\n',
    'COMMUNITY_ADMIN_MAIN_IDS=bad id\n'
  ])('rejects an empty, duplicated or malformed private list', text => {
    expect(() => parsePrivateAdminIds(text)).toThrow();
  });

  it('builds a remote sync step without placing IDs in the SSH command line', () => {
    const script = buildAdminSyncScript(['allowed-one', 'allowed-two'], 'abcdef1');
    expect(script).toContain('admin-bindings-before-abcdef1');
    expect(script).toContain('os.chmod(snapshot, 0o600)');
    expect(script).toContain('Community administrator bindings synchronized');
    expect(script).toContain('ids = json.loads(');
    expect(script).toContain('allowed-one');
    expect(script).toContain('allowed-two');
  });

  it('reads only feature settings allowed to sync from the private environment', () => {
    const settings = parsePrivateFeatureSettings([
      'COMMUNITY_MODERATION_ENABLED=true',
      'COMMUNITY_MODERATION_AUTO_PUBLISH=false',
      'COMMUNITY_MODERATION_ACCESS_KEY_ID=fake-id',
      'COMMUNITY_MODERATION_ACCESS_KEY_SECRET=fake-secret',
      'IP_LOCATION_ENABLED=true',
      'DB_PASSWORD=must-not-sync'
    ].join('\n'));
    expect(settings).toEqual({
      COMMUNITY_MODERATION_ENABLED: 'true',
      COMMUNITY_MODERATION_AUTO_PUBLISH: 'false',
      COMMUNITY_MODERATION_ACCESS_KEY_ID: 'fake-id',
      COMMUNITY_MODERATION_ACCESS_KEY_SECRET: 'fake-secret',
      IP_LOCATION_ENABLED: 'true'
    });
    expect(settings).not.toHaveProperty('DB_PASSWORD');
  });

  it('rejects enabled moderation without credentials', () => {
    expect(() => parsePrivateFeatureSettings('COMMUNITY_MODERATION_ENABLED=true\n')).toThrow('credentials');
  });

  it('builds a private feature sync script without infrastructure secrets', () => {
    const script = buildFeatureSyncScript({ COMMUNITY_MODERATION_ENABLED: 'true' }, 'abcdef1');
    expect(script).toContain('feature-settings-before-abcdef1');
    expect(script).toContain('COMMUNITY_MODERATION_ENABLED');
    expect(script).not.toContain('DB_PASSWORD');
  });
});
